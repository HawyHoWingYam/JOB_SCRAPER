"""Request builder, page fetch + classification, and Prefect page-fetch task."""

from __future__ import annotations

import hashlib
import json
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Any

from prefect import task

from app.sources.offertoday.constants import (
    OFFERTODAY_LISTING_BROWSE_URL,
    OFFERTODAY_LISTING_SEARCH_URL,
    build_offertoday_listing_payload,
)
from app.sources.offertoday.listing.models import (
    ListingRetryPolicy,
    OfferTodayListingCondition,
    OfferTodayListingTransport,
)
from app.sources.offertoday.listing_contract import (
    OfferTodayBrowserContextLostError,
    OfferTodayListingCursor,
    OfferTodayListingRequestPolicy,
    OfferTodayListingTransportResult,
    validate_offertoday_endpoint_request,
)
from app.sources.offertoday.response_policy import (
    OfferTodayResponseClassification,
    OfferTodayTransportError,
    classify_offertoday_response,
)


def offertoday_listing_request_fingerprint(
    listing_url: str,
    payload: dict[str, Any],
    *,
    cursor_hash: str | None = None,
) -> str:
    fingerprint_payload = dict(payload)
    for field_name in (
        "sessionId",
        "supplePage",
        "suppleAmount",
        "suppleType",
    ):
        fingerprint_payload.pop(field_name, None)
    if cursor_hash is not None:
        fingerprint_payload["cursorHash"] = cursor_hash
    canonical_json = json.dumps(
        {"payload": fingerprint_payload, "url": listing_url},
        ensure_ascii=True,
        separators=(",", ":"),
        sort_keys=True,
    )
    return hashlib.sha256(canonical_json.encode()).hexdigest()


def _listing_url(condition: OfferTodayListingCondition) -> str:
    if condition.endpoint == "browse":
        return OFFERTODAY_LISTING_BROWSE_URL
    return OFFERTODAY_LISTING_SEARCH_URL


def _retry_delay(policy: ListingRetryPolicy, attempt: int) -> float:
    if not policy.retry_delays_seconds:
        return 0.0
    index = min(attempt - 1, len(policy.retry_delays_seconds) - 1)
    return policy.retry_delays_seconds[index]


def _browser_context_hash(transport: Any) -> str | None:
    value = getattr(transport, "browser_context_hash", None)
    return value if isinstance(value, str) and value else None


@dataclass(frozen=True, slots=True)
class ListingPageRequestSpec:
    listing_url: str
    payload: dict[str, Any]
    fingerprint: str


@dataclass(frozen=True, slots=True)
class PageFetchOutcome:
    response: dict[str, Any] | None
    current_url: str
    http_status: int | None
    browser_context_hash: str | None
    transport_error: BaseException | None
    classification: OfferTodayResponseClassification
    latency_ms: int
    browser_context_lost: bool


def build_listing_page_request(
    *,
    condition: OfferTodayListingCondition,
    page: int,
    active_request_policy: OfferTodayListingRequestPolicy | None,
    active_endpoint_contract: Any,
    cursor: OfferTodayListingCursor | None,
) -> ListingPageRequestSpec:
    """Build and contract-validate one OfferToday listing page payload."""
    payload = build_offertoday_listing_payload(
        category_id=condition.category_id,
        keyword=condition.keyword,
        page=page,
        rcd_type=condition.rcd_type,
        page_size=(
            active_request_policy.requested_page_size
            if active_request_policy is not None
            else 50
        ),
        cursor=(
            cursor
            if active_request_policy is not None
            and active_request_policy.requires_cursor
            and page > 1
            else None
        ),
    )
    listing_url = _listing_url(condition)
    if active_endpoint_contract is not None:
        if active_endpoint_contract.url != listing_url:
            raise ValueError(
                "endpoint contract URL does not match listing condition URL"
            )
        validate_offertoday_endpoint_request(active_endpoint_contract, payload)
    fingerprint = offertoday_listing_request_fingerprint(
        listing_url,
        payload,
        cursor_hash=(cursor.cursor_hash if cursor is not None else None),
    )
    return ListingPageRequestSpec(
        listing_url=listing_url,
        payload=payload,
        fingerprint=fingerprint,
    )


async def fetch_listing_page_attempt(
    *,
    transport: OfferTodayListingTransport,
    payload: dict[str, Any],
    listing_url: str,
    use_typed_fetch: bool,
    clock: Callable[[], float] = time.perf_counter,
) -> PageFetchOutcome:
    """Execute one OfferToday listing transport attempt and classify the response."""
    started_at = clock()
    response: dict[str, Any] | None = None
    browser_context_hash = _browser_context_hash(transport)
    transport_error: BaseException | None = None
    current_url = listing_url
    http_status: int | None = None

    try:
        typed_fetch = getattr(transport, "fetch_listing_page", None)
        if use_typed_fetch and callable(typed_fetch):
            transport_result = await typed_fetch(payload, listing_url=listing_url)
        else:
            transport_result = await transport.fetch_listing_json(
                payload,
                listing_url=listing_url,
            )
        if isinstance(transport_result, OfferTodayListingTransportResult):
            response = transport_result.payload
            current_url = transport_result.response_url or current_url
            http_status = transport_result.http_status
            browser_context_hash = (
                transport_result.browser_context_hash or browser_context_hash
            )
        else:
            response = transport_result
    except (OfferTodayTransportError, TimeoutError, ConnectionError) as exc:
        transport_error = exc
        error_payload = getattr(exc, "payload", None)
        if isinstance(error_payload, Mapping):
            response = dict(error_payload)
        current_url = str(getattr(exc, "response_url", None) or listing_url)
        raw_http_status = getattr(exc, "http_status", None)
        if isinstance(raw_http_status, int) and not isinstance(raw_http_status, bool):
            http_status = raw_http_status

    browser_context_hash = _browser_context_hash(transport) or browser_context_hash
    classification = classify_offertoday_response(
        response,
        operation="listing",
        current_url=current_url,
        transport_error=transport_error,
        http_status=http_status,
    )
    latency_ms = round(max(0.0, clock() - started_at) * 1000)
    return PageFetchOutcome(
        response=response,
        current_url=current_url,
        http_status=http_status,
        browser_context_hash=browser_context_hash,
        transport_error=transport_error,
        classification=classification,
        latency_ms=latency_ms,
        browser_context_lost=isinstance(
            transport_error,
            OfferTodayBrowserContextLostError,
        ),
    )


@task(name="fetch-offertoday-listing-page-task", retries=0)
async def fetch_offertoday_listing_page_task(
    *,
    transport: OfferTodayListingTransport,
    payload: dict[str, Any],
    listing_url: str,
    use_typed_fetch: bool = False,
    clock: Callable[[], float] = time.perf_counter,
) -> PageFetchOutcome:
    """Prefect task wrapper around one OfferToday listing page fetch attempt."""
    return await fetch_listing_page_attempt(
        transport=transport,
        payload=payload,
        listing_url=listing_url,
        use_typed_fetch=use_typed_fetch,
        clock=clock,
    )
