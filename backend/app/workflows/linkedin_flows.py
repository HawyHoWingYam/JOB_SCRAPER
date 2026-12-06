"""Prefect 3 crawl flow and tasks for cookieless LinkedIn Jobs ingestion (Stage 5 Surface A)."""

from __future__ import annotations

import asyncio
import inspect
import logging
import random
from collections.abc import Callable, Mapping, Sequence
from typing import Any, Literal
from uuid import UUID

import httpx
from prefect import flow, task
from prefect.cache_policies import NO_CACHE
from prefect.context import FlowRunContext
from sqlalchemy import inspect as sa_inspect
from sqlalchemy.exc import SQLAlchemyError

from app.config import settings
from app.database import SessionLocal
from app.models.canonical_employer import CompanyIndustry
from app.models.crawl_job import CrawlJob
from app.models.crawl_job_listing import CrawlJobListing
from app.models.linkedin_coverage import LinkedInKeywordEntry
from app.repositories.company_repository import CompanyRepository
from app.repositories.crawl_job_listing_repository import CrawlJobListingRepository
from app.repositories.crawl_job_repository import CrawlJobRepository
from app.repositories.job_repository import JobRepository
from app.scraper.isolated_worker_pool import (
    IsolatedWorkerPoolCoordinator,
    clamp_worker_count,
    discover_reusable_worker_profiles,
    strip_worker_profile_suffix,
)
from app.scraper.manual_action import (
    RESUMABLE_SESSION_CLASSIFICATIONS,
    RESUME_STRATEGY_REUSE_OPEN_BROWSER,
    ManualActionRequiredError,
    build_session_recovery_manual_action,
)
from app.scraper.proxy_rotation import SourceProxyRuntime
from app.search.meilisearch_service import (
    BatchedMeilisearchSyncBuffer,
    DEFAULT_BULK_MEILISEARCH_BATCH_SIZE,
    suppress_post_commit_meilisearch_sync,
    sync_job_id_best_effort,
)
from app.services.canonical_employer_service import (
    CanonicalEmployerService,
    map_source_industry_label_to_code,
)
from app.services.linkedin_keyword_catalog import (
    LinkedInKeywordCatalog,
    normalize_linkedin_keyword,
)
from app.services.scraper_pacing_settings_service import (
    ResolvedDetailPacing,
    ScraperPacingSettingsService,
    get_polite_listing_pacing,
    get_polite_pacing,
)
from app.sources.contracts import (
    build_linkedin_canonical_job,
    build_linkedin_company_data,
)
from app.sources.linkedin.constants import (
    GUEST_SEARCH_URL,
    LINKEDIN_JOB_VIEW_BASE_URL,
    LINKEDIN_STALLED_CONSECUTIVE_PAGES,
)
from app.sources.linkedin.parsers import (
    parse_linkedin_detail_html,
    parse_linkedin_search_cards,
)
from app.sources.linkedin.request import (
    LinkedInAccessBlockedError,
    StalledQueryTargetTracker,
    build_linkedin_detail_url,
    build_linkedin_public_search_url,
    build_linkedin_search_params,
    fetch_linkedin_html_via_live_browser,
    fetch_linkedin_job_detail,
    fetch_linkedin_search_page,
    iter_linkedin_start_offsets,
    resolve_linkedin_browser_profile_path,
    resolve_linkedin_geo_id,
)
from app.utils.source_identity import strip_source_prefix
from app.workflows.crawl_flows import sync_meilisearch_task
from app.workflows.ingest_service import InvalidIngestPayloadError, JobIngestService

logger = logging.getLogger(__name__)


def _invoke_callable(task_obj: Any, *args: Any, **kwargs: Any) -> Any:
    """Call a Prefect task inside an active flow run, or its raw `.fn` outside Prefect."""
    if FlowRunContext.get() is not None:
        return task_obj(*args, **kwargs)
    raw_fn = getattr(task_obj, "fn", task_obj)
    return raw_fn(*args, **kwargs)


def _build_linkedin_meilisearch_sync_buffer(
    *,
    sync_meilisearch: bool,
    resolved_factory: Any,
) -> tuple[BatchedMeilisearchSyncBuffer | None, dict[str, Any]]:
    """Build a 25-item batching Meilisearch sync buffer routed through sync_meilisearch_task."""
    summary: dict[str, Any] = {"synced_count": 0, "job_ids": []}
    if not sync_meilisearch:
        return None, summary

    def _flush_batch(_db: Any, batch: Sequence[UUID]) -> None:
        batch_ids = [str(item) for item in batch]
        outcome = _invoke_callable(
            sync_meilisearch_task,
            batch_ids,
            session_factory=resolved_factory,
        )
        if isinstance(outcome, dict):
            summary["synced_count"] += int(outcome.get("synced_count") or 0)
            summary["job_ids"].extend(list(outcome.get("job_ids") or ()))
        else:
            summary["synced_count"] += len(batch_ids)
            summary["job_ids"].extend(batch_ids)

    return (
        BatchedMeilisearchSyncBuffer(
            batch_size=DEFAULT_BULK_MEILISEARCH_BATCH_SIZE,
            session_factory=resolved_factory,
            sync_fn=_flush_batch,
            manages_own_session=True,
        ),
        summary,
    )


async def _invoke_async_task(task_obj: Any, *args: Any, **kwargs: Any) -> Any:
    result = _invoke_callable(task_obj, *args, **kwargs)
    if inspect.isawaitable(result):
        return await result
    return result


def _merge_listing_and_detail(
    listing_card: dict[str, Any] | None,
    detail: dict[str, Any],
) -> dict[str, Any]:
    if not listing_card:
        return dict(detail)
    merged = dict(listing_card)
    for key, value in detail.items():
        if (value is not None and value != "" and value != []) or key not in merged:
            merged[key] = value
    return merged


def _table_exists(db: Any, table_name: str) -> bool:
    try:
        return bool(sa_inspect(db.connection()).has_table(table_name))
    except (SQLAlchemyError, AttributeError, TypeError):
        return False


def _parse_optional_uuid(value: str | UUID | None) -> UUID | None:
    if value is None:
        return None
    if isinstance(value, UUID):
        return value
    raw = str(value).strip()
    if not raw:
        return None
    try:
        return UUID(raw)
    except ValueError:
        return None


def _is_cancelled(cancel_check: Callable[[], bool] | None) -> bool:
    if cancel_check is None:
        return False
    try:
        return bool(cancel_check())
    except Exception:  # noqa: BLE001
        return False


def _extract_resume_state(resume_context: Any) -> dict[str, Any]:
    if resume_context is None:
        return {}
    if isinstance(resume_context, Mapping):
        return dict(resume_context)
    if hasattr(resume_context, "model_dump"):
        return dict(resume_context.model_dump())
    return {
        key: getattr(resume_context, key)
        for key in (
            "resume_strategy",
            "strategy",
            "target_index",
            "start_offset",
            "source_job_id",
            "browser_profile_path",
            "listing_id",
        )
        if hasattr(resume_context, key)
    }


def _load_checkpoint_from_manual_action_event(
    session_factory: Any,
    *,
    crawl_job_uuid: UUID | None,
    resume_state: dict[str, Any],
) -> dict[str, Any]:
    if crawl_job_uuid is None:
        return resume_state
    if (
        resume_state.get("target_index") is not None
        or resume_state.get("start_offset") is not None
        or resume_state.get("source_job_id") is not None
    ):
        return resume_state
    event_seq = resume_state.get("manual_action_event_sequence")
    if not event_seq:
        return resume_state
    try:
        from app.models.crawl_job_event import CrawlJobEvent
    except ImportError:
        return resume_state
    db = session_factory()
    try:
        if not _table_exists(db, CrawlJobEvent.__tablename__):
            return resume_state
        event_row = (
            db.query(CrawlJobEvent)
            .filter(
                CrawlJobEvent.crawl_job_id == crawl_job_uuid,
                CrawlJobEvent.sequence == int(event_seq),
            )
            .one_or_none()
        )
        if event_row is None or not isinstance(event_row.payload, dict):
            return resume_state
        event_resume = event_row.payload.get("resume_context")
        if isinstance(event_resume, dict):
            merged = dict(event_resume)
            merged.update(
                {k: v for k, v in resume_state.items() if v is not None}
            )
            return merged
    except Exception:  # noqa: BLE001
        return resume_state
    finally:
        db.close()
    return resume_state


def _resolve_linkedin_pacing(
    session_factory: Any,
    pacing_override: Mapping[str, float | int] | None,
    *,
    phase: Literal["detail", "listing"] = "detail",
) -> ResolvedDetailPacing:
    if pacing_override is not None:
        return ResolvedDetailPacing.from_payload(dict(pacing_override), phase=phase)
    db = session_factory()
    try:
        if _table_exists(db, "scraper_pacing_settings"):
            return ScraperPacingSettingsService(db).resolve("linkedin", phase=phase)
    except Exception:  # noqa: BLE001
        pass
    finally:
        db.close()
    default_cfg = (
        get_polite_listing_pacing("linkedin")
        if phase == "listing"
        else get_polite_pacing("linkedin")
    )
    return ResolvedDetailPacing.from_payload(default_cfg.model_dump(), phase=phase)


class _LinkedInPolitePacer:
    """Enforce polite interval + burst pacing between LinkedIn guest HTTP requests."""

    def __init__(
        self,
        *,
        config: ResolvedDetailPacing,
        enabled: bool,
        sleep_fn: Callable[[float], Any] | None = None,
        uniform_fn: Callable[[float, float], float] = random.uniform,
        stop_event: asyncio.Event | None = None,
    ) -> None:
        self.config = config
        self.enabled = enabled
        self.sleep_fn = sleep_fn or asyncio.sleep
        self._custom_sleep = sleep_fn is not None
        self.uniform_fn = uniform_fn
        self.stop_event = stop_event
        self.request_count = 0

    async def before_request(
        self,
        *,
        cancel_check: Callable[[], bool] | None = None,
    ) -> bool:
        """Sleep politely before request N>0. Returns False if cancelled or stopped."""
        if _is_cancelled(cancel_check) or (
            self.stop_event is not None and self.stop_event.is_set()
        ):
            return False
        if self.enabled and self.request_count > 0:
            if (
                self.config.burst_size > 0
                and self.request_count % self.config.burst_size == 0
            ):
                delay = float(self.config.burst_pause_seconds)
            else:
                delay = float(
                    self.uniform_fn(
                        self.config.interval_min_seconds,
                        self.config.interval_max_seconds,
                    )
                )
            if delay > 0:
                if self.stop_event is not None and not self._custom_sleep:
                    remaining = delay
                    while remaining > 0:
                        if _is_cancelled(cancel_check) or self.stop_event.is_set():
                            return False
                        step = min(remaining, 0.25)
                        try:
                            await asyncio.wait_for(
                                self.stop_event.wait(),
                                timeout=step,
                            )
                            return False
                        except asyncio.TimeoutError:
                            remaining -= step
                else:
                    maybe_awaitable = self.sleep_fn(delay)
                    if inspect.isawaitable(maybe_awaitable):
                        await maybe_awaitable
        if _is_cancelled(cancel_check) or (
            self.stop_event is not None and self.stop_event.is_set()
        ):
            return False
        self.request_count += 1
        return True


def _build_linkedin_manual_action(
    *,
    stage: str,
    blocked_url: str,
    classification: str | None,
    resume_context: dict[str, Any],
    message: str | None = None,
    evidence: dict[str, Any] | None = None,
) -> ManualActionRequiredError:
    normalized_classification = str(classification or "waf_challenge").strip().lower()
    if normalized_classification not in RESUMABLE_SESSION_CLASSIFICATIONS:
        normalized_classification = "waf_challenge"
    raw_profile_path = (
        resume_context.get("browser_profile_path")
        or resolve_linkedin_browser_profile_path()
    )
    profile_path = strip_worker_profile_suffix(str(raw_profile_path or "")) or raw_profile_path
    enriched_context = {
        **resume_context,
        "browser_channel": settings.jobsdb_headed_browser_channel,
        "browser_profile_path": profile_path,
        "reuse_open_browser_supported": True,
    }
    return build_session_recovery_manual_action(
        source_site="linkedin",
        stage=stage,
        blocked_url=blocked_url,
        classification=normalized_classification,
        resume_context=enriched_context,
        message=message,
        evidence=evidence,
    )


def _normalize_query_targets(
    *,
    query_targets: Sequence[Any] | None,
    function_codes: Sequence[str],
    country_codes: Sequence[str],
    time_range: str | None,
    keywords: Sequence[str],
) -> list[dict[str, Any]]:
    """Resolve an exact ordered target list without Cartesian expansion when query_targets is given."""
    if query_targets:
        normalized: list[dict[str, Any]] = []
        for raw_target in query_targets:
            if hasattr(raw_target, "parameter_payload"):
                params = dict(raw_target.parameter_payload)
                classification_id = getattr(raw_target, "classification_id", None)
            elif isinstance(raw_target, Mapping):
                nested = raw_target.get("parameters")
                if isinstance(nested, Mapping):
                    params = dict(nested)
                    classification_id = raw_target.get("classification_id")
                else:
                    params = dict(raw_target)
                    classification_id = raw_target.get("classification_id")
            else:
                continue

            func_code = str(params.get("function_code") or "").strip().lower() or None
            if func_code:
                func_code = strip_source_prefix(func_code, "linkedin").lower()
            resolved_country, resolved_geo = resolve_linkedin_geo_id(
                country_code=params.get("country_code") or "HK",
                geo_id=params.get("geo_id"),
            )
            kw_raw = str(params.get("keyword") or "").strip()
            keyword = " ".join(kw_raw.split()) or None
            norm_kw_raw = params.get("normalized_keyword")
            normalized_keyword = (
                normalize_linkedin_keyword(str(norm_kw_raw))
                if norm_kw_raw is not None and str(norm_kw_raw).strip()
                else (normalize_linkedin_keyword(keyword) if keyword else None)
            )
            resolved_classification_id = (
                str(classification_id).strip()
                if classification_id
                else (f"linkedin:{func_code}" if func_code else None)
            )
            target_time_range = params.get("time_range")
            if target_time_range is None:
                target_time_range = time_range
            normalized.append(
                {
                    "function_code": func_code,
                    "country_code": resolved_country,
                    "geo_id": resolved_geo,
                    "time_range": target_time_range,
                    "keyword": keyword,
                    "normalized_keyword": normalized_keyword,
                    "classification_id": resolved_classification_id,
                }
            )
        if normalized:
            return normalized

    normalized_keywords: tuple[str | None, ...] = (
        tuple(
            " ".join(str(term).split())
            for term in keywords
            if str(term or "").strip()
        )
        or (None,)
    )
    fallback_targets: list[dict[str, Any]] = []
    for country_code in country_codes:
        resolved_country, resolved_geo_id = resolve_linkedin_geo_id(
            country_code=country_code
        )
        for function_code in function_codes:
            clean_fn = (
                strip_source_prefix(str(function_code), "linkedin").lower()
                if function_code
                else None
            )
            for keyword in normalized_keywords:
                fallback_targets.append(
                    {
                        "function_code": clean_fn,
                        "country_code": resolved_country,
                        "geo_id": resolved_geo_id,
                        "time_range": time_range,
                        "keyword": keyword,
                        "normalized_keyword": (
                            normalize_linkedin_keyword(keyword) if keyword else None
                        ),
                        "classification_id": f"linkedin:{clean_fn}" if clean_fn else None,
                    }
                )
    return fallback_targets


def _record_keyword_evidence_best_effort(
    session_factory: Any,
    *,
    classification_id: str | None,
    normalized_keyword: str | None,
    newly_contributed_job_ids: int,
    duplicate_rate: float,
) -> bool:
    if not classification_id or not normalized_keyword:
        return False
    db = session_factory()
    try:
        if not _table_exists(db, LinkedInKeywordEntry.__tablename__):
            return False
        updated = LinkedInKeywordCatalog(db).record_completed_execution_evidence(
            classification_id=classification_id,
            normalized_keyword=normalized_keyword,
            newly_contributed_job_ids=newly_contributed_job_ids,
            duplicate_rate=duplicate_rate,
        )
        db.commit()
        return updated
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        logger.warning(
            "Failed to record LinkedIn keyword evidence for %s/%s: %s",
            classification_id,
            normalized_keyword,
            exc,
        )
        return False
    finally:
        db.close()


def _stage_listing_best_effort(
    session_factory: Any,
    *,
    crawl_job_uuid: UUID | None,
    card: dict[str, Any],
    classification_id: str | None,
    listing_page: int,
    listing_rank: int,
) -> UUID | None:
    if crawl_job_uuid is None:
        return None
    db = session_factory()
    try:
        if not _table_exists(db, CrawlJobListing.__tablename__) or not _table_exists(
            db, CrawlJob.__tablename__
        ):
            return None
        if db.get(CrawlJob, crawl_job_uuid) is None:
            return None
        source_job_id = str(card.get("source_job_id") or "").strip()
        if not source_job_id:
            return None
        source_url = (
            str(card.get("source_url") or card.get("canonical_job_url") or "").strip()
            or f"{LINKEDIN_JOB_VIEW_BASE_URL}/{source_job_id}"
        )
        listing, _action = CrawlJobListingRepository().upsert_listing(
            db,
            crawl_job_id=crawl_job_uuid,
            source_site="linkedin",
            source_job_id=source_job_id,
            source_url=source_url,
            source_classification_id=classification_id,
            source_classification_name=None,
            listing_page=listing_page,
            listing_rank=listing_rank,
            listing_payload=dict(card),
            auto_commit=True,
        )
        return listing.id
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        logger.debug("Skipping LinkedIn listing staging for %s: %s", card.get("source_job_id"), exc)
        return None
    finally:
        db.close()


def _load_existing_linkedin_source_job_ids(
    session_factory: Any,
    source_job_ids: Sequence[str],
) -> set[str]:
    """Return source_job_ids already published in the jobs table for LinkedIn."""
    normalized_ids = [
        str(item or "").strip() for item in source_job_ids if str(item or "").strip()
    ]
    if not normalized_ids:
        return set()
    db = session_factory()
    try:
        if not _table_exists(db, "jobs"):
            return set()
        existing = JobRepository().list_existing_jobs_by_source_ids(
            db,
            source_site="linkedin",
            source_job_ids=normalized_ids,
            raise_on_error=False,
        )
        return set(existing.keys())
    except Exception:  # noqa: BLE001
        return set()
    finally:
        db.close()


def _record_linkedin_progress_best_effort(
    session_factory: Any,
    *,
    crawl_job_uuid: UUID | None,
    pages_fetched: int,
    cards_seen: int,
    listings_staged: int,
) -> None:
    if crawl_job_uuid is None:
        return
    db = session_factory()
    try:
        if not _table_exists(db, CrawlJob.__tablename__):
            return
        if db.get(CrawlJob, crawl_job_uuid) is None:
            return
        CrawlJobRepository().merge_metrics(
            db,
            crawl_job_id=crawl_job_uuid,
            metrics_patch={
                "pages_processed": int(pages_fetched),
                "job_ids_collected": int(cards_seen),
                "listings_staged": int(listings_staged),
            },
            auto_commit=True,
        )
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        logger.debug("Skipping LinkedIn progress metrics update: %s", exc)
    finally:
        db.close()


@task(name="fetch-linkedin-search-page-task", retries=1, retry_delay_seconds=10, cache_policy=NO_CACHE)
async def fetch_linkedin_search_page_task(
    *,
    function_code: str | None = None,
    country_code: str = "HK",
    geo_id: str | None = None,
    time_range: str | None = None,
    keyword: str | None = None,
    start: int = 0,
    proxy_runtime: SourceProxyRuntime | None = None,
    client_factory: Any = None,
    max_attempts: int = 3,
    use_live_browser: bool = False,
    cdp_fetcher: Callable[..., Any] | None = None,
    browser_profile_path: str | None = None,
) -> dict[str, Any]:
    """Fetch one cookieless LinkedIn guest search page over standard httpx + rotating proxy or live CDP browser."""

    if use_live_browser:
        resolved_country, resolved_geo = resolve_linkedin_geo_id(
            country_code=country_code,
            geo_id=geo_id,
        )
        params = build_linkedin_search_params(
            function_code=function_code,
            country_code=resolved_country,
            geo_id=resolved_geo,
            time_range=time_range,
            keyword=keyword,
            start=start,
        )
        if cdp_fetcher is not None:
            fetch_result = cdp_fetcher(GUEST_SEARCH_URL, kind="search", params=params)
            if inspect.isawaitable(fetch_result):
                fetch_result = await fetch_result
        else:
            fetch_result = await fetch_linkedin_html_via_live_browser(
                GUEST_SEARCH_URL,
                kind="search",
                params=params,
                profile_path=browser_profile_path,
            )
        cards = parse_linkedin_search_cards(
            fetch_result.html, country_code=resolved_country
        )
        if function_code:
            normalized_fn = strip_source_prefix(function_code, "linkedin").lower()
            for card in cards:
                card["query_function_code"] = normalized_fn
    else:
        cards, fetch_result = await fetch_linkedin_search_page(
            function_code=function_code,
            country_code=country_code,
            geo_id=geo_id,
            time_range=time_range,
            keyword=keyword,
            start=start,
            proxy_runtime=proxy_runtime,
            client_factory=client_factory,
            max_attempts=max_attempts,
        )
    return {
        "cards": cards,
        "start": fetch_result.params.get("start", start),
        "attempts": fetch_result.attempts,
        "quarantined_leases": list(fetch_result.quarantined_leases),
        "url": fetch_result.url,
    }


@task(name="fetch-linkedin-job-detail-task", retries=1, retry_delay_seconds=10, cache_policy=NO_CACHE)
async def fetch_linkedin_job_detail_task(
    source_job_id: str | int,
    *,
    country_code: str = "HK",
    listing_card: dict[str, Any] | None = None,
    proxy_runtime: SourceProxyRuntime | None = None,
    client_factory: Any = None,
    max_attempts: int = 3,
    use_live_browser: bool = False,
    cdp_fetcher: Callable[..., Any] | None = None,
    browser_profile_path: str | None = None,
) -> dict[str, Any]:
    """Fetch one cookieless LinkedIn guest jobPosting detail page and merge listing context."""

    if use_live_browser:
        resolved_country, _ = resolve_linkedin_geo_id(country_code=country_code)
        detail_url = build_linkedin_detail_url(source_job_id)
        if cdp_fetcher is not None:
            fetch_result = cdp_fetcher(detail_url, kind="detail", params=None)
            if inspect.isawaitable(fetch_result):
                fetch_result = await fetch_result
        else:
            fetch_result = await fetch_linkedin_html_via_live_browser(
                detail_url,
                kind="detail",
                profile_path=browser_profile_path,
            )
        detail = parse_linkedin_detail_html(
            fetch_result.html,
            source_job_id=source_job_id,
            country_code=resolved_country,
        )
    else:
        detail, fetch_result = await fetch_linkedin_job_detail(
            source_job_id,
            country_code=country_code,
            proxy_runtime=proxy_runtime,
            client_factory=client_factory,
            max_attempts=max_attempts,
        )
    merged = _merge_listing_and_detail(listing_card, detail)
    return {
        "detail": merged,
        "attempts": fetch_result.attempts,
        "quarantined_leases": list(fetch_result.quarantined_leases),
        "url": fetch_result.url,
    }


@task(name="ingest-linkedin-job-task", retries=2, retry_delay_seconds=5, cache_policy=NO_CACHE)
def ingest_linkedin_job_task(
    parsed_job: dict[str, Any],
    *,
    crawl_job_id: str | None = None,
    listing_id: str | None = None,
    session_factory: Any = None,
    sync_meilisearch: bool = True,
) -> dict[str, Any]:
    """Persist one LinkedIn job via JobIngestService + CanonicalEmployerService + Meilisearch sync."""

    resolved_factory = session_factory or SessionLocal
    canonical_job = build_linkedin_canonical_job(parsed_job)
    company_data = build_linkedin_company_data(canonical_job)
    source_industry_label = company_data.get("industry")

    db = resolved_factory()
    meilisearch_synced = False
    try:
        with suppress_post_commit_meilisearch_sync(db):
            company_repo = CompanyRepository()
            company, _company_action = company_repo.upsert_company(
                db,
                company_data,
                auto_commit=False,
            )
            if source_industry_label and not company.industry:
                company.industry = source_industry_label
                db.flush()

            employer_service = CanonicalEmployerService(db)
            employer = employer_service.resolve_or_create(company, auto_commit=False)
            if employer is not None and source_industry_label:
                detected_kind = employer_service.detect_kind(
                    company.name,
                    source_industry_label,
                )
                mapped_code = map_source_industry_label_to_code(
                    source_industry_label,
                    employer_kind=detected_kind,
                )
                seeded_code = (
                    mapped_code
                    if mapped_code is not None
                    and db.get(CompanyIndustry, mapped_code) is not None
                    else None
                )
                update_kwargs: dict[str, Any] = {}
                if (
                    not employer.employer_kind_override_by_operator
                    and employer.employer_kind != "agency"
                    and detected_kind == "agency"
                ):
                    update_kwargs["employer_kind"] = "agency"
                if (
                    not employer.industry_override_by_operator
                    and employer.primary_industry_code is None
                    and seeded_code is not None
                ):
                    update_kwargs["primary_industry_code"] = seeded_code
                if update_kwargs:
                    employer, _ = employer_service.update_classification(
                        company_id_or_canonical_id=employer.id,
                        operator_override=False,
                        trigger_search_sync=False,
                        auto_commit=False,
                        **update_kwargs,
                    )

            ingest_service = JobIngestService(session_factory=resolved_factory)
            result = ingest_service.ingest_canonical_job(
                db,
                canonical_job.to_dict(),
                crawl_job_id=crawl_job_id,
                listing_id=listing_id,
                sync_meilisearch=False,
                auto_commit=False,
                emitted_by="prefect-linkedin-ingest-task",
            )
            db.commit()

        if sync_meilisearch:
            meilisearch_synced = bool(sync_job_id_best_effort(db, result.job_id))

        return {
            "action": result.action,
            "job_id": result.job_id,
            "compat_job_id": f"linkedin:{result.source_job_id}",
            "company_id": result.company_id,
            "compat_company_id": company.company_id,
            "canonical_employer_id": str(employer.id) if employer is not None else None,
            "primary_industry_code": (
                employer.primary_industry_code if employer is not None else None
            ),
            "employer_kind": employer.employer_kind if employer is not None else None,
            "source_site": result.source_site,
            "source_job_id": result.source_job_id,
            "country_code": canonical_job.raw_data.get("country_code"),
            "meilisearch_synced": meilisearch_synced,
        }
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


async def _run_linkedin_detail_phase(
    *,
    crawl_job_id: str | None,
    crawl_job_uuid: UUID | None,
    resolved_factory: Any,
    proxy_runtime: SourceProxyRuntime | None,
    client_factory: Any,
    max_attempts: int,
    sync_meilisearch: bool,
    pacer: _LinkedInPolitePacer,
    cancel_check: Callable[[], bool] | None,
    should_emit_manual_action: bool,
    use_live_browser: bool,
    cdp_fetcher: Callable[..., Any] | None,
    browser_profile_path: str | None,
    resume_state: dict[str, Any],
    concurrency: int = 1,
    pacing_config: ResolvedDetailPacing | None = None,
    pacing_enabled: bool = True,
    sleep_fn: Callable[[float], Any] | None = None,
) -> dict[str, Any]:
    """Claim and fetch pending LinkedIn CrawlJobListing rows for detail-phase runs."""
    ingested_job_ids: list[str] = []
    sync_buffer, sync_summary = _build_linkedin_meilisearch_sync_buffer(
        sync_meilisearch=sync_meilisearch,
        resolved_factory=resolved_factory,
    )
    quarantined_leases: list[str] = []
    failed_items: list[dict[str, Any]] = []
    jobs_created = 0
    jobs_updated = 0
    jobs_skipped = 0
    cancelled = False
    listings_processed = 0

    listing_repo = CrawlJobListingRepository()
    candidates: list[dict[str, Any]] = []
    db = resolved_factory()
    try:
        if _table_exists(db, CrawlJobListing.__tablename__):
            rows = listing_repo.list_detail_candidates(
                db,
                source_site="linkedin",
                detail_crawl_job_id=crawl_job_uuid,
            )
            resume_job_id = str(resume_state.get("source_job_id") or "").strip()
            if resume_job_id:
                rows.sort(
                    key=lambda row: (0 if row.source_job_id == resume_job_id else 1)
                )
            for row in rows:
                payload = dict(row.listing_payload or {})
                country = str(payload.get("country_code") or "HK").strip().upper() or "HK"
                candidates.append(
                    {
                        "listing_id": row.id,
                        "source_job_id": row.source_job_id,
                        "country_code": country,
                        "listing_card": payload,
                    }
                )
    finally:
        db.close()

    async def _process_one_candidate(
        candidate: dict[str, Any],
        *,
        worker_pacer: _LinkedInPolitePacer,
        worker_profile_path: str | None,
        coordinator: IsolatedWorkerPoolCoordinator | None,
    ) -> bool:
        nonlocal jobs_created, jobs_updated, jobs_skipped, cancelled, listings_processed
        if _is_cancelled(cancel_check):
            cancelled = True
            if coordinator is not None:
                coordinator.signal_cancel()
            return False
        if coordinator is not None and coordinator.should_stop():
            return False

        listing_id = candidate["listing_id"]
        source_job_id = candidate["source_job_id"]
        country_code = candidate["country_code"]

        if not await worker_pacer.before_request(cancel_check=cancel_check):
            if _is_cancelled(cancel_check):
                cancelled = True
                if coordinator is not None:
                    coordinator.signal_cancel()
            return False
        if coordinator is not None and coordinator.should_stop():
            return False

        if crawl_job_uuid is not None:
            mark_db = resolved_factory()
            try:
                listing_repo.mark_detail_running(
                    mark_db,
                    listing_id=listing_id,
                    detail_crawl_job_id=crawl_job_uuid,
                    auto_commit=True,
                )
            finally:
                mark_db.close()

        blocked_url = f"{LINKEDIN_JOB_VIEW_BASE_URL}/{source_job_id}/"
        try:
            detail_outcome = await _invoke_async_task(
                fetch_linkedin_job_detail_task,
                source_job_id,
                country_code=country_code,
                listing_card=candidate["listing_card"],
                proxy_runtime=proxy_runtime,
                client_factory=client_factory,
                max_attempts=max_attempts,
                use_live_browser=use_live_browser,
                cdp_fetcher=cdp_fetcher,
                browser_profile_path=worker_profile_path,
            )
        except LinkedInAccessBlockedError as exc:
            quarantined_leases.extend(exc.quarantined_leases)
            if crawl_job_uuid is not None:
                mark_db = resolved_factory()
                try:
                    listing_repo.mark_detail_manual_action_required(
                        mark_db,
                        listing_id=listing_id,
                        detail_crawl_job_id=crawl_job_uuid,
                        error_message=str(exc),
                        auto_commit=True,
                    )
                finally:
                    mark_db.close()
            if should_emit_manual_action:
                manual_exc = _build_linkedin_manual_action(
                    stage="linkedin_detail",
                    blocked_url=blocked_url,
                    classification=exc.evidence.classification,
                    resume_context={
                        "crawl_phase": "detail",
                        "source_job_id": source_job_id,
                        "listing_id": str(listing_id),
                        "browser_profile_path": browser_profile_path,
                    },
                    evidence={
                        "reason": exc.evidence.reason,
                        "status_code": exc.evidence.status_code,
                        "attempts": exc.attempts,
                    },
                )
                if coordinator is not None:
                    coordinator.signal_manual_action(manual_exc)
                    return False
                raise manual_exc from exc
            failed_items.append(
                {
                    "source_job_id": source_job_id,
                    "error_type": type(exc).__name__,
                    "reason": exc.evidence.reason,
                }
            )
            jobs_skipped += 1
            return True
        except RuntimeError as exc:
            if "reuse_open_browser_unavailable" in str(exc):
                if crawl_job_uuid is not None:
                    mark_db = resolved_factory()
                    try:
                        listing_repo.mark_detail_manual_action_required(
                            mark_db,
                            listing_id=listing_id,
                            detail_crawl_job_id=crawl_job_uuid,
                            error_message=str(exc),
                            auto_commit=True,
                        )
                    finally:
                        mark_db.close()
                manual_exc = _build_linkedin_manual_action(
                    stage="reuse_open_browser_unavailable",
                    blocked_url=blocked_url,
                    classification="waf_challenge",
                    resume_context={
                        "crawl_phase": "detail",
                        "source_job_id": source_job_id,
                        "listing_id": str(listing_id),
                        "browser_profile_path": browser_profile_path,
                    },
                    message=(
                        "No reusable LinkedIn verification browser session is available. "
                        "Open the verification browser again or choose Fresh Profile."
                    ),
                )
                if coordinator is not None:
                    coordinator.signal_manual_action(manual_exc)
                    return False
                raise manual_exc from exc
            raise
        except httpx.HTTPStatusError as exc:
            status_code = exc.response.status_code if exc.response is not None else None
            outcome_status = (
                "terminal_unavailable" if status_code in {404, 410} else "failed"
            )
            if crawl_job_uuid is not None:
                mark_db = resolved_factory()
                try:
                    listing_repo.mark_detail_outcome(
                        mark_db,
                        listing_id=listing_id,
                        detail_crawl_job_id=crawl_job_uuid,
                        status=outcome_status,
                        error_message=str(exc),
                        auto_commit=True,
                    )
                finally:
                    mark_db.close()
            failed_items.append(
                {
                    "source_job_id": source_job_id,
                    "error_type": "HTTPStatusError",
                    "status_code": status_code,
                }
            )
            jobs_skipped += 1
            return True

        # Graceful save: once detail payload was fetched, finish ingest + mark_detail_completed.
        quarantined_leases.extend(detail_outcome.get("quarantined_leases") or ())
        job_payload = detail_outcome["detail"]
        try:
            ingest_outcome = _invoke_callable(
                ingest_linkedin_job_task,
                job_payload,
                crawl_job_id=crawl_job_id,
                listing_id=str(listing_id),
                session_factory=resolved_factory,
                sync_meilisearch=False,
            )
        except InvalidIngestPayloadError as exc:
            if crawl_job_uuid is not None:
                mark_db = resolved_factory()
                try:
                    listing_repo.mark_detail_failed(
                        mark_db,
                        listing_id=listing_id,
                        detail_crawl_job_id=crawl_job_uuid,
                        error_message=str(exc),
                        auto_commit=True,
                    )
                finally:
                    mark_db.close()
            failed_items.append(
                {
                    "source_job_id": source_job_id,
                    "error_type": "InvalidIngestPayloadError",
                    "reason": str(exc),
                }
            )
            jobs_skipped += 1
            return True

        listings_processed += 1
        ingested_job_ids.append(ingest_outcome["job_id"])
        if sync_buffer is not None:
            await asyncio.to_thread(sync_buffer.add, ingest_outcome["job_id"])
        action = ingest_outcome["action"]
        if action == "created":
            jobs_created += 1
        elif action == "updated":
            jobs_updated += 1
        else:
            jobs_skipped += 1

        if crawl_job_uuid is not None:
            mark_db = resolved_factory()
            try:
                listing_repo.mark_detail_completed(
                    mark_db,
                    listing_id=listing_id,
                    detail_crawl_job_id=crawl_job_uuid,
                    detail_payload=job_payload,
                    published_job_id=_parse_optional_uuid(ingest_outcome["job_id"]),
                    auto_commit=True,
                )
            finally:
                mark_db.close()
        return True

    effective_concurrency = (
        min(clamp_worker_count(concurrency, default=1), len(candidates))
        if len(candidates) > 1
        else 1
    )

    try:
        if effective_concurrency <= 1:
            for candidate in candidates:
                keep_going = await _process_one_candidate(
                    candidate,
                    worker_pacer=pacer,
                    worker_profile_path=browser_profile_path,
                    coordinator=None,
                )
                if not keep_going:
                    break
        else:
            if use_live_browser and browser_profile_path:
                live_profiles = discover_reusable_worker_profiles(
                    browser_profile_path,
                    requested_workers=effective_concurrency,
                )
                worker_profiles: list[str | None] = (
                    list(live_profiles) if live_profiles else [browser_profile_path]
                )
            else:
                worker_profiles = [
                    browser_profile_path for _ in range(effective_concurrency)
                ]

            logger.info(
                "Starting isolated LinkedIn detail worker pool crawl_job_id=%s workers=%s candidates=%s",
                crawl_job_id,
                len(worker_profiles),
                len(candidates),
            )
            coordinator = IsolatedWorkerPoolCoordinator()
            cand_queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
            for cand in candidates:
                cand_queue.put_nowait(cand)
            worker_cfg = pacing_config or pacer.config

            async def _li_detail_worker(
                worker_idx: int,
                slot_profile: str | None,
            ) -> None:
                if not await coordinator.wait_stagger(
                    worker_idx,
                    sleep_fn=sleep_fn,
                ):
                    return
                worker_pacer = _LinkedInPolitePacer(
                    config=worker_cfg,
                    enabled=pacing_enabled,
                    sleep_fn=sleep_fn,
                    stop_event=coordinator.stop_event,
                )
                while not coordinator.should_stop():
                    try:
                        cand = cand_queue.get_nowait()
                    except asyncio.QueueEmpty:
                        return
                    try:
                        keep_going = await _process_one_candidate(
                            cand,
                            worker_pacer=worker_pacer,
                            worker_profile_path=slot_profile,
                            coordinator=coordinator,
                        )
                        if not keep_going:
                            return
                    except Exception as exc:
                        coordinator.signal_error(exc)
                        return

            await asyncio.gather(
                *(
                    _li_detail_worker(idx, slot_profile)
                    for idx, slot_profile in enumerate(worker_profiles, start=1)
                )
            )
            if coordinator.first_manual_action is not None:
                raise coordinator.first_manual_action
            if coordinator.first_unexpected_error is not None:
                raise coordinator.first_unexpected_error
    finally:
        if sync_buffer is not None:
            await asyncio.to_thread(sync_buffer.flush)
    return {
        "status": "cancelled" if cancelled else "completed",
        "source_site": "linkedin",
        "crawl_phase": "detail",
        "targets_run": listings_processed,
        "stalled_targets": [],
        "blocked_targets": [],
        "failed_items": failed_items,
        "pages_fetched": 0,
        "cards_seen": len(candidates),
        "ingested_job_ids": ingested_job_ids,
        "jobs_created": jobs_created,
        "jobs_updated": jobs_updated,
        "jobs_skipped": jobs_skipped,
        "quarantined_leases": quarantined_leases,
        "meilisearch_sync": sync_summary,
    }


@flow(name="linkedin-jobs-crawl-flow", log_prints=True)
async def linkedin_jobs_crawl_flow(
    *,
    function_codes: Sequence[str] = ("it",),
    country_codes: Sequence[str] = ("HK",),
    time_range: str | None = "7d",
    keywords: Sequence[str] = (),
    max_pages: int = 3,
    fetch_details: bool = True,
    crawl_job_id: str | None = None,
    proxy_runtime: SourceProxyRuntime | None = None,
    client_factory: Any = None,
    session_factory: Any = None,
    sync_meilisearch: bool = True,
    max_attempts: int = 3,
    max_consecutive_stalled_pages: int = LINKEDIN_STALLED_CONSECUTIVE_PAGES,
    duplicate_ratio_threshold: float = 0.95,
    query_targets: Sequence[Any] | None = None,
    run_page_cap: int | None = None,
    crawl_phase: str = "listing",
    cancel_check: Callable[[], bool] | None = None,
    resume_context: Any | None = None,
    detail_pacing: Mapping[str, float | int] | None = None,
    listing_pacing: Mapping[str, float | int] | None = None,
    detail_concurrency: int | None = None,
    listing_concurrency: int | None = None,
    enforce_pacing: bool | None = None,
    sleep_fn: Callable[[float], Any] | None = None,
    emit_manual_action_on_block: bool | None = None,
    cdp_fetcher: Callable[..., Any] | None = None,
    detail_runtime_plan: Any | None = None,
    skip_existing: bool = True,
) -> dict[str, Any]:
    """Run cookieless LinkedIn Jobs collection for HK/SG f_F targets with HITL & polite pacing."""

    resolved_factory = session_factory or SessionLocal
    crawl_job_uuid = _parse_optional_uuid(crawl_job_id)
    normalized_phase = str(crawl_phase or "listing").strip().lower() or "listing"
    resume_state = _load_checkpoint_from_manual_action_event(
        resolved_factory,
        crawl_job_uuid=crawl_job_uuid,
        resume_state=_extract_resume_state(resume_context),
    )
    resume_strategy = str(
        resume_state.get("resume_strategy") or resume_state.get("strategy") or ""
    ).strip().lower()
    use_live_browser = resume_strategy == RESUME_STRATEGY_REUSE_OPEN_BROWSER
    browser_profile_path = (
        resume_state.get("browser_profile_path")
        or resolve_linkedin_browser_profile_path()
    )
    should_emit_manual_action = (
        bool(crawl_job_id)
        if emit_manual_action_on_block is None
        else bool(emit_manual_action_on_block)
    )

    detail_pacing_config = _resolve_linkedin_pacing(
        resolved_factory, detail_pacing, phase="detail"
    )
    if enforce_pacing is not None:
        pacing_enabled = bool(enforce_pacing)
    elif sleep_fn is not None:
        pacing_enabled = True
    elif client_factory is not None and crawl_job_id is None:
        # Keep mocked-HTTP standalone unit tests fast unless explicitly opted in.
        pacing_enabled = False
    else:
        pacing_enabled = True
    detail_pacer = _LinkedInPolitePacer(
        config=detail_pacing_config,
        enabled=pacing_enabled,
        sleep_fn=sleep_fn,
    )
    if listing_pacing is None and detail_pacing is not None:
        # Preserve single-override caller/test behavior when only detail_pacing is supplied.
        listing_pacing_config = detail_pacing_config
        listing_pacer = detail_pacer
    else:
        listing_pacing_config = _resolve_linkedin_pacing(
            resolved_factory, listing_pacing, phase="listing"
        )
        listing_pacer = _LinkedInPolitePacer(
            config=listing_pacing_config,
            enabled=pacing_enabled,
            sleep_fn=sleep_fn,
        )

    resolved_detail_concurrency = clamp_worker_count(
        detail_concurrency
        if detail_concurrency is not None
        else getattr(detail_runtime_plan, "detail_concurrency", None)
        or detail_pacing_config.concurrency,
        default=1,
    )
    resolved_listing_concurrency = clamp_worker_count(
        listing_concurrency
        if listing_concurrency is not None
        else listing_pacing_config.concurrency,
        default=1,
    )

    if normalized_phase == "detail":
        _ = detail_runtime_plan
        return await _run_linkedin_detail_phase(
            crawl_job_id=crawl_job_id,
            crawl_job_uuid=crawl_job_uuid,
            resolved_factory=resolved_factory,
            proxy_runtime=proxy_runtime,
            client_factory=client_factory,
            max_attempts=max_attempts,
            sync_meilisearch=sync_meilisearch,
            pacer=detail_pacer,
            cancel_check=cancel_check,
            should_emit_manual_action=should_emit_manual_action,
            use_live_browser=use_live_browser,
            cdp_fetcher=cdp_fetcher,
            browser_profile_path=browser_profile_path,
            resume_state=resume_state,
            concurrency=resolved_detail_concurrency,
            pacing_config=detail_pacing_config,
            pacing_enabled=pacing_enabled,
            sleep_fn=sleep_fn,
        )

    targets = _normalize_query_targets(
        query_targets=query_targets,
        function_codes=function_codes,
        country_codes=country_codes,
        time_range=time_range,
        keywords=keywords,
    )
    offsets = iter_linkedin_start_offsets(max_pages=max_pages)
    page_budget = (
        max(1, int(run_page_cap))
        if run_page_cap is not None
        else None
    )

    resume_target_index = max(0, int(resume_state.get("target_index") or 0))
    raw_resume_offset = resume_state.get("start_offset")
    resume_start_offset = (
        int(raw_resume_offset) if raw_resume_offset is not None else None
    )
    resume_source_job_id = (
        str(resume_state.get("source_job_id") or "").strip() or None
    )

    ingested_job_ids: list[str] = []
    flow_sync_buffer, sync_summary = _build_linkedin_meilisearch_sync_buffer(
        sync_meilisearch=sync_meilisearch,
        resolved_factory=resolved_factory,
    )
    quarantined_leases: list[str] = []
    stalled_targets: list[dict[str, Any]] = []
    blocked_targets: list[dict[str, Any]] = []
    failed_items: list[dict[str, Any]] = []
    targets_run = 0
    pages_fetched = 0
    cards_seen = 0
    jobs_created = 0
    jobs_updated = 0
    jobs_skipped = 0
    cancelled = False
    page_cap_reached = False
    listing_rank_counter = 0

    async def _run_one_listing_target(
        target_idx: int,
        target: dict[str, Any],
        *,
        worker_listing_pacer: _LinkedInPolitePacer,
        worker_detail_pacer: _LinkedInPolitePacer,
        worker_profile_path: str | None,
        coordinator: IsolatedWorkerPoolCoordinator | None,
    ) -> None:
        nonlocal targets_run, pages_fetched, cards_seen, jobs_created, jobs_updated
        nonlocal jobs_skipped, cancelled, page_cap_reached, listing_rank_counter

        if _is_cancelled(cancel_check):
            cancelled = True
            if coordinator is not None:
                coordinator.signal_cancel()
            return
        if coordinator is not None and coordinator.should_stop():
            return
        if page_budget is not None and pages_fetched >= page_budget:
            page_cap_reached = True
            return

        resolved_country = target["country_code"]
        resolved_geo_id = target["geo_id"]
        function_code = target["function_code"]
        keyword = target["keyword"]
        normalized_keyword = target["normalized_keyword"]
        target_time_range = target["time_range"]
        classification_id = target["classification_id"]

        targets_run += 1
        tracker = StalledQueryTargetTracker(
            max_consecutive_stalled_pages=max_consecutive_stalled_pages,
            duplicate_ratio_threshold=duplicate_ratio_threshold,
        )
        target_total_cards = 0
        target_new_ids = 0
        target_dup_ids = 0
        target_aborted = False

        for page_index, offset in enumerate(offsets, start=1):
            if (
                target_idx == resume_target_index
                and resume_start_offset is not None
                and offset < resume_start_offset
            ):
                continue
            if _is_cancelled(cancel_check):
                cancelled = True
                target_aborted = True
                if coordinator is not None:
                    coordinator.signal_cancel()
                break
            if coordinator is not None and coordinator.should_stop():
                target_aborted = True
                break
            if page_budget is not None and pages_fetched >= page_budget:
                page_cap_reached = True
                target_aborted = True
                break

            if not await worker_listing_pacer.before_request(cancel_check=cancel_check):
                if _is_cancelled(cancel_check):
                    cancelled = True
                    if coordinator is not None:
                        coordinator.signal_cancel()
                target_aborted = True
                break
            if coordinator is not None and coordinator.should_stop():
                target_aborted = True
                break

            public_search_url = build_linkedin_public_search_url(
                function_code=function_code,
                country_code=resolved_country,
                geo_id=resolved_geo_id,
                time_range=target_time_range,
                keyword=keyword,
            )
            try:
                search_outcome = await _invoke_async_task(
                    fetch_linkedin_search_page_task,
                    function_code=function_code,
                    country_code=resolved_country,
                    geo_id=resolved_geo_id,
                    time_range=target_time_range,
                    keyword=keyword,
                    start=offset,
                    proxy_runtime=proxy_runtime,
                    client_factory=client_factory,
                    max_attempts=max_attempts,
                    use_live_browser=use_live_browser,
                    cdp_fetcher=cdp_fetcher,
                    browser_profile_path=worker_profile_path,
                )
            except LinkedInAccessBlockedError as exc:
                quarantined_leases.extend(exc.quarantined_leases)
                if should_emit_manual_action:
                    manual_exc = _build_linkedin_manual_action(
                        stage="linkedin_listing",
                        blocked_url=public_search_url,
                        classification=exc.evidence.classification,
                        resume_context={
                            "crawl_phase": "listing",
                            "target_index": target_idx,
                            "start_offset": offset,
                            "function_code": function_code,
                            "country_code": resolved_country,
                            "keyword": keyword,
                            "browser_profile_path": browser_profile_path,
                        },
                        evidence={
                            "reason": exc.evidence.reason,
                            "status_code": exc.evidence.status_code,
                            "attempts": exc.attempts,
                        },
                    )
                    if coordinator is not None:
                        coordinator.signal_manual_action(manual_exc)
                        target_aborted = True
                        break
                    raise manual_exc from exc
                blocked_targets.append(
                    {
                        "country_code": resolved_country,
                        "function_code": function_code,
                        "keyword": keyword,
                        "offset": offset,
                        "classification": exc.evidence.classification,
                        "reason": exc.evidence.reason,
                    }
                )
                target_aborted = True
                break
            except RuntimeError as exc:
                if "reuse_open_browser_unavailable" in str(exc):
                    manual_exc = _build_linkedin_manual_action(
                        stage="reuse_open_browser_unavailable",
                        blocked_url=public_search_url,
                        classification="waf_challenge",
                        resume_context={
                            "crawl_phase": "listing",
                            "target_index": target_idx,
                            "start_offset": offset,
                            "browser_profile_path": browser_profile_path,
                        },
                        message=(
                            "No reusable LinkedIn verification browser session is available. "
                            "Open the verification browser again or choose Fresh Profile."
                        ),
                    )
                    if coordinator is not None:
                        coordinator.signal_manual_action(manual_exc)
                        target_aborted = True
                        break
                    raise manual_exc from exc
                raise
            except httpx.HTTPStatusError as exc:
                blocked_targets.append(
                    {
                        "country_code": resolved_country,
                        "function_code": function_code,
                        "keyword": keyword,
                        "offset": offset,
                        "status_code": (
                            exc.response.status_code
                            if exc.response is not None
                            else None
                        ),
                        "reason": "http_status_error",
                    }
                )
                target_aborted = True
                break

            pages_fetched += 1
            quarantined_leases.extend(
                search_outcome.get("quarantined_leases") or ()
            )
            cards: list[dict[str, Any]] = list(search_outcome.get("cards") or ())
            if not cards:
                break
            cards_seen += len(cards)
            target_total_cards += len(cards)

            decision = tracker.record_page([card["source_job_id"] for card in cards])
            target_new_ids += len(decision.new_ids)
            target_dup_ids += len(decision.duplicate_ids)
            new_id_set = set(decision.new_ids)
            existing_published_ids: set[str] = (
                _load_existing_linkedin_source_job_ids(
                    resolved_factory,
                    list(new_id_set),
                )
                if skip_existing and fetch_details and new_id_set
                else set()
            )
            page_resume_skip_until_id: str | None = None
            if (
                resume_source_job_id is not None
                and target_idx == resume_target_index
                and resume_start_offset is not None
                and offset == resume_start_offset
                and any(
                    str(card.get("source_job_id") or "").strip()
                    == resume_source_job_id
                    for card in cards
                )
            ):
                page_resume_skip_until_id = resume_source_job_id
            reached_resume_card = page_resume_skip_until_id is None
            _record_linkedin_progress_best_effort(
                resolved_factory,
                crawl_job_uuid=crawl_job_uuid,
                pages_fetched=pages_fetched,
                cards_seen=cards_seen,
                listings_staged=listing_rank_counter + len(new_id_set),
            )

            for card in cards:
                if _is_cancelled(cancel_check):
                    cancelled = True
                    target_aborted = True
                    if coordinator is not None:
                        coordinator.signal_cancel()
                    break
                if coordinator is not None and coordinator.should_stop():
                    target_aborted = True
                    break
                source_job_id = card["source_job_id"]
                if not reached_resume_card:
                    if source_job_id == page_resume_skip_until_id:
                        reached_resume_card = True
                    else:
                        jobs_skipped += 1
                        continue
                if source_job_id not in new_id_set:
                    continue
                if skip_existing and fetch_details and source_job_id in existing_published_ids:
                    jobs_skipped += 1
                    continue

                listing_rank_counter += 1
                staged_listing_id = _stage_listing_best_effort(
                    resolved_factory,
                    crawl_job_uuid=crawl_job_uuid,
                    card=card,
                    classification_id=classification_id,
                    listing_page=page_index,
                    listing_rank=listing_rank_counter,
                )

                if fetch_details:
                    if not await worker_detail_pacer.before_request(
                        cancel_check=cancel_check
                    ):
                        if _is_cancelled(cancel_check):
                            cancelled = True
                            if coordinator is not None:
                                coordinator.signal_cancel()
                        target_aborted = True
                        break
                    if coordinator is not None and coordinator.should_stop():
                        target_aborted = True
                        break
                    detail_public_url = f"{LINKEDIN_JOB_VIEW_BASE_URL}/{source_job_id}/"
                    try:
                        detail_outcome = await _invoke_async_task(
                            fetch_linkedin_job_detail_task,
                            source_job_id,
                            country_code=resolved_country,
                            listing_card=card,
                            proxy_runtime=proxy_runtime,
                            client_factory=client_factory,
                            max_attempts=max_attempts,
                            use_live_browser=use_live_browser,
                            cdp_fetcher=cdp_fetcher,
                            browser_profile_path=worker_profile_path,
                        )
                    except LinkedInAccessBlockedError as exc:
                        quarantined_leases.extend(exc.quarantined_leases)
                        if should_emit_manual_action:
                            manual_exc = _build_linkedin_manual_action(
                                stage="linkedin_detail",
                                blocked_url=detail_public_url,
                                classification=exc.evidence.classification,
                                resume_context={
                                    "crawl_phase": "listing",
                                    "target_index": target_idx,
                                    "start_offset": offset,
                                    "source_job_id": source_job_id,
                                    "browser_profile_path": browser_profile_path,
                                },
                                evidence={
                                    "reason": exc.evidence.reason,
                                    "status_code": exc.evidence.status_code,
                                    "attempts": exc.attempts,
                                },
                            )
                            if coordinator is not None:
                                coordinator.signal_manual_action(manual_exc)
                                target_aborted = True
                                break
                            raise manual_exc from exc
                        failed_items.append(
                            {
                                "source_job_id": source_job_id,
                                "error_type": "LinkedInAccessBlockedError",
                                "reason": exc.evidence.reason,
                            }
                        )
                        jobs_skipped += 1
                        continue
                    except RuntimeError as exc:
                        if "reuse_open_browser_unavailable" in str(exc):
                            manual_exc = _build_linkedin_manual_action(
                                stage="reuse_open_browser_unavailable",
                                blocked_url=detail_public_url,
                                classification="waf_challenge",
                                resume_context={
                                    "crawl_phase": "listing",
                                    "target_index": target_idx,
                                    "start_offset": offset,
                                    "source_job_id": source_job_id,
                                    "browser_profile_path": browser_profile_path,
                                },
                                message=(
                                    "No reusable LinkedIn verification browser session is available. "
                                    "Open the verification browser again or choose Fresh Profile."
                                ),
                            )
                            if coordinator is not None:
                                coordinator.signal_manual_action(manual_exc)
                                target_aborted = True
                                break
                            raise manual_exc from exc
                        raise
                    except httpx.HTTPStatusError as exc:
                        failed_items.append(
                            {
                                "source_job_id": source_job_id,
                                "error_type": "HTTPStatusError",
                                "status_code": (
                                    exc.response.status_code
                                    if exc.response is not None
                                    else None
                                ),
                            }
                        )
                        jobs_skipped += 1
                        continue
                    quarantined_leases.extend(
                        detail_outcome.get("quarantined_leases") or ()
                    )
                    job_payload = detail_outcome["detail"]
                else:
                    job_payload = dict(card)

                try:
                    ingest_outcome = _invoke_callable(
                        ingest_linkedin_job_task,
                        job_payload,
                        crawl_job_id=crawl_job_id,
                        listing_id=(
                            str(staged_listing_id) if staged_listing_id else None
                        ),
                        session_factory=resolved_factory,
                        sync_meilisearch=False,
                    )
                except InvalidIngestPayloadError as exc:
                    logger.warning(
                        "Skipping invalid LinkedIn job payload source_job_id=%s: %s",
                        source_job_id,
                        exc,
                    )
                    failed_items.append(
                        {
                            "source_job_id": source_job_id,
                            "error_type": "InvalidIngestPayloadError",
                            "reason": str(exc),
                        }
                    )
                    jobs_skipped += 1
                    continue

                ingested_job_ids.append(ingest_outcome["job_id"])
                if flow_sync_buffer is not None:
                    await asyncio.to_thread(flow_sync_buffer.add, ingest_outcome["job_id"])
                action = ingest_outcome["action"]
                if action == "created":
                    jobs_created += 1
                elif action == "updated":
                    jobs_updated += 1
                else:
                    jobs_skipped += 1

                if fetch_details and staged_listing_id is not None and crawl_job_uuid is not None:
                    mark_db = resolved_factory()
                    try:
                        CrawlJobListingRepository().mark_detail_completed(
                            mark_db,
                            listing_id=staged_listing_id,
                            detail_crawl_job_id=crawl_job_uuid,
                            detail_payload=job_payload,
                            published_job_id=_parse_optional_uuid(
                                ingest_outcome["job_id"]
                            ),
                            auto_commit=True,
                        )
                    except Exception:  # noqa: BLE001
                        mark_db.rollback()
                    finally:
                        mark_db.close()

            if cancelled or target_aborted:
                break

            if decision.is_stalled:
                stalled_targets.append(
                    {
                        "country_code": resolved_country,
                        "function_code": function_code,
                        "keyword": keyword,
                        "stopped_at_offset": offset,
                        "consecutive_stalled_pages": decision.consecutive_stalled_pages,
                        "duplicate_ratio": decision.duplicate_ratio,
                    }
                )
                break

        if not target_aborted and not cancelled and normalized_keyword:
            duplicate_rate = (
                (target_dup_ids / target_total_cards)
                if target_total_cards > 0
                else 0.0
            )
            _record_keyword_evidence_best_effort(
                resolved_factory,
                classification_id=classification_id,
                normalized_keyword=normalized_keyword,
                newly_contributed_job_ids=target_new_ids,
                duplicate_rate=duplicate_rate,
            )

    remaining_targets = [
        (idx, target)
        for idx, target in enumerate(targets)
        if idx >= resume_target_index
    ]
    effective_listing_concurrency = (
        min(resolved_listing_concurrency, len(remaining_targets))
        if len(remaining_targets) > 1
        else 1
    )

    try:
        if effective_listing_concurrency <= 1:
            for target_idx, target in remaining_targets:
                await _run_one_listing_target(
                    target_idx,
                    target,
                    worker_listing_pacer=listing_pacer,
                    worker_detail_pacer=detail_pacer,
                    worker_profile_path=browser_profile_path,
                    coordinator=None,
                )
                if cancelled or page_cap_reached:
                    break
        else:
            if use_live_browser and browser_profile_path:
                live_profiles = discover_reusable_worker_profiles(
                    browser_profile_path,
                    requested_workers=effective_listing_concurrency,
                )
                worker_profiles: list[str | None] = (
                    list(live_profiles) if live_profiles else [browser_profile_path]
                )
            else:
                worker_profiles = [
                    browser_profile_path for _ in range(effective_listing_concurrency)
                ]

            logger.info(
                "Starting isolated LinkedIn listing worker pool crawl_job_id=%s workers=%s targets=%s",
                crawl_job_id,
                len(worker_profiles),
                len(remaining_targets),
            )
            coordinator = IsolatedWorkerPoolCoordinator()
            target_queue: asyncio.Queue[tuple[int, dict[str, Any]]] = asyncio.Queue()
            for pair in remaining_targets:
                target_queue.put_nowait(pair)

            async def _li_listing_worker(
                worker_idx: int,
                slot_profile: str | None,
            ) -> None:
                if not await coordinator.wait_stagger(
                    worker_idx,
                    sleep_fn=sleep_fn,
                ):
                    return
                w_detail_pacer = _LinkedInPolitePacer(
                    config=detail_pacing_config,
                    enabled=pacing_enabled,
                    sleep_fn=sleep_fn,
                    stop_event=coordinator.stop_event,
                )
                w_listing_pacer = (
                    w_detail_pacer
                    if (listing_pacing is None and detail_pacing is not None)
                    else _LinkedInPolitePacer(
                        config=listing_pacing_config,
                        enabled=pacing_enabled,
                        sleep_fn=sleep_fn,
                        stop_event=coordinator.stop_event,
                    )
                )
                while not coordinator.should_stop():
                    if page_budget is not None and pages_fetched >= page_budget:
                        break
                    try:
                        t_idx, t_item = target_queue.get_nowait()
                    except asyncio.QueueEmpty:
                        return
                    try:
                        await _run_one_listing_target(
                            t_idx,
                            t_item,
                            worker_listing_pacer=w_listing_pacer,
                            worker_detail_pacer=w_detail_pacer,
                            worker_profile_path=slot_profile,
                            coordinator=coordinator,
                        )
                    except Exception as exc:
                        coordinator.signal_error(exc)
                        return

            await asyncio.gather(
                *(
                    _li_listing_worker(idx, slot_profile)
                    for idx, slot_profile in enumerate(worker_profiles, start=1)
                )
            )
            if coordinator.first_manual_action is not None:
                raise coordinator.first_manual_action
            if coordinator.first_unexpected_error is not None:
                raise coordinator.first_unexpected_error
    finally:
        if flow_sync_buffer is not None:
            await asyncio.to_thread(flow_sync_buffer.flush)
    return {
        "status": "cancelled" if cancelled else "completed",
        "source_site": "linkedin",
        "crawl_phase": normalized_phase,
        "targets_run": targets_run,
        "stalled_targets": stalled_targets,
        "blocked_targets": blocked_targets,
        "failed_items": failed_items,
        "pages_fetched": pages_fetched,
        "page_cap_reached": page_cap_reached,
        "cards_seen": cards_seen,
        "ingested_job_ids": ingested_job_ids,
        "jobs_created": jobs_created,
        "jobs_updated": jobs_updated,
        "jobs_skipped": jobs_skipped,
        "quarantined_leases": quarantined_leases,
        "meilisearch_sync": sync_summary,
    }
