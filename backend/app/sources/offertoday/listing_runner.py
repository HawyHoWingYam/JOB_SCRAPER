"""Slim OfferToday listing orchestrator and backward-compatible facade."""

from __future__ import annotations

import asyncio
import random
import time
from collections.abc import Awaitable, Callable, Sequence

from app.sources.offertoday.listing import (
    _MAX_BROWSER_CONTEXT_RESTARTS_PER_CONDITION,
    ENVELOPE_TERMINAL_POLICY_ID,
    OFFERTODAY_SOURCE_COLLECTION_WINDOW_PAGE,
    RESULT_TERMINAL_CONFIRMATION_PAGE_COUNT,
    RESULT_TERMINAL_POLICY_ID,
    ListingConditionOutcome,
    ListingGap,
    ListingIdentityConflict,
    ListingIdentityIssue,
    ListingObservationSink,
    ListingPageCapBehavior,
    ListingPageObservation,
    ListingRetryPolicy,
    ListingRowEvidence,
    ListingRunResult,
    ListingRunState,
    ListingStagingSink,
    ListingStopPolicy,
    ListingTerminalPolicy,
    OfferTodayIdentityPair,
    OfferTodayListingCondition,
    OfferTodayListingTransport,
    _analyze_listing_row,
    _analyze_raw_identity_value,
    _browser_context_hash,
    _classify_title_language,
    _is_offertoday_empty_state_card,
    _is_offertoday_recommendation_separator,
    _job_function_codes,
    _listing_url,
    _ListingRowIdentityAnalysis,
    _retry_delay,
    _v2_page_evidence,
    build_empty_observation,
    build_listing_run_result,
    execute_listing_condition,
    fetch_offertoday_listing_page_task,
    is_offertoday_non_job_listing_card,
    listing_observation_to_payload,
    offertoday_listing_request_fingerprint,
    run_offertoday_listing_condition_task,
)
from app.sources.offertoday.listing_contract import (
    OfferTodayListingPageEvidenceV2,
    OfferTodayListingRequestPolicy,
)
from app.sources.offertoday.response_policy import OfferTodayResponseClassification


class OfferTodayListingRunner:
    """Orchestrate OfferToday listing conditions via modular listing tasks."""

    def __init__(
        self,
        transport: OfferTodayListingTransport,
        *,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
        clock: Callable[[], float] = time.perf_counter,
        uniform: Callable[[float, float], float] = random.uniform,
    ) -> None:
        self._transport = transport
        self._sleep = sleep
        self._clock = clock
        self._uniform = uniform

    async def run(
        self,
        *,
        conditions: Sequence[OfferTodayListingCondition],
        stop_policy: ListingStopPolicy,
        retry_policy: ListingRetryPolicy,
        observation_sink: ListingObservationSink,
        staging_sink: ListingStagingSink,
        session_mode: str,
        request_policy: OfferTodayListingRequestPolicy | None = None,
        terminal_policy: ListingTerminalPolicy = ENVELOPE_TERMINAL_POLICY_ID,
    ) -> ListingRunResult:
        if terminal_policy not in {
            ENVELOPE_TERMINAL_POLICY_ID,
            RESULT_TERMINAL_POLICY_ID,
        }:
            raise ValueError("unsupported listing terminal policy")
        if terminal_policy == RESULT_TERMINAL_POLICY_ID and (
            request_policy is None or not request_policy.requires_cursor
        ):
            raise ValueError("result terminal policy requires response-cursor mode")

        state = ListingRunState()
        run_stop_reason: str | None = None
        for condition in conditions:
            outcome = await execute_listing_condition(
                condition=condition,
                transport=self._transport,
                stop_policy=stop_policy,
                retry_policy=retry_policy,
                observation_sink=observation_sink,
                staging_sink=staging_sink,
                session_mode=session_mode,
                run_state=state,
                request_policy=request_policy,
                terminal_policy=terminal_policy,
                sleep=self._sleep,
                clock=self._clock,
                uniform=self._uniform,
            )
            if outcome.is_partial:
                if outcome.stop_reason == "page_cap":
                    state.capped_condition_ids.append(condition.condition_id)
                continue
            if not outcome.is_complete:
                run_stop_reason = outcome.stop_reason
                break

        return build_listing_run_result(
            conditions_count=len(conditions),
            state=state,
            run_stop_reason=run_stop_reason,
        )

    @staticmethod
    def _empty_observation(
        *,
        condition: OfferTodayListingCondition,
        page: int,
        attempt: int,
        request_fingerprint: str,
        classification: OfferTodayResponseClassification,
        latency_ms: int,
        session_mode: str,
        retry_reason: str | None,
        stop_reason: str | None,
        response_url: str | None = None,
        cursor_evidence: OfferTodayListingPageEvidenceV2 | None = None,
    ) -> ListingPageObservation:
        return build_empty_observation(
            condition=condition,
            page=page,
            attempt=attempt,
            request_fingerprint=request_fingerprint,
            classification=classification,
            latency_ms=latency_ms,
            session_mode=session_mode,
            retry_reason=retry_reason,
            stop_reason=stop_reason,
            response_url=response_url,
            cursor_evidence=cursor_evidence,
        )


__all__ = [
    "ENVELOPE_TERMINAL_POLICY_ID",
    "OFFERTODAY_SOURCE_COLLECTION_WINDOW_PAGE",
    "RESULT_TERMINAL_CONFIRMATION_PAGE_COUNT",
    "RESULT_TERMINAL_POLICY_ID",
    "_MAX_BROWSER_CONTEXT_RESTARTS_PER_CONDITION",
    "ListingConditionOutcome",
    "ListingGap",
    "ListingIdentityConflict",
    "ListingIdentityIssue",
    "ListingObservationSink",
    "ListingPageCapBehavior",
    "ListingPageObservation",
    "ListingRetryPolicy",
    "ListingRowEvidence",
    "ListingRunResult",
    "ListingStagingSink",
    "ListingStopPolicy",
    "ListingTerminalPolicy",
    "OfferTodayIdentityPair",
    "OfferTodayListingCondition",
    "OfferTodayListingRunner",
    "OfferTodayListingTransport",
    "_ListingRowIdentityAnalysis",
    "_analyze_listing_row",
    "_analyze_raw_identity_value",
    "_browser_context_hash",
    "_classify_title_language",
    "_is_offertoday_empty_state_card",
    "_is_offertoday_recommendation_separator",
    "_job_function_codes",
    "_listing_url",
    "_retry_delay",
    "_v2_page_evidence",
    "fetch_offertoday_listing_page_task",
    "is_offertoday_non_job_listing_card",
    "listing_observation_to_payload",
    "offertoday_listing_request_fingerprint",
    "run_offertoday_listing_condition_task",
]
