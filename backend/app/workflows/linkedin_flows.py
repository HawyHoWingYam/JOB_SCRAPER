"""Prefect 3 crawl flow and tasks for cookieless LinkedIn Jobs ingestion (Stage 5 Surface A)."""

from __future__ import annotations

import inspect
import logging
from collections.abc import Sequence
from typing import Any

from prefect import flow, task
from prefect.context import FlowRunContext

from app.database import SessionLocal
from app.models.canonical_employer import CompanyIndustry
from app.repositories.company_repository import CompanyRepository
from app.scraper.proxy_rotation import SourceProxyRuntime
from app.search.meilisearch_service import sync_job_id_best_effort
from app.services.canonical_employer_service import (
    CanonicalEmployerService,
    map_source_industry_label_to_code,
)
from app.sources.contracts import (
    build_linkedin_canonical_job,
    build_linkedin_company_data,
)
from app.sources.linkedin.constants import (
    LINKEDIN_STALLED_CONSECUTIVE_PAGES,
)
from app.sources.linkedin.request import (
    StalledQueryTargetTracker,
    fetch_linkedin_job_detail,
    fetch_linkedin_search_page,
    iter_linkedin_start_offsets,
    resolve_linkedin_geo_id,
)
from app.workflows.crawl_flows import sync_meilisearch_task
from app.workflows.ingest_service import JobIngestService

logger = logging.getLogger(__name__)


def _invoke_callable(task_obj: Any, *args: Any, **kwargs: Any) -> Any:
    """Call a Prefect task inside an active flow run, or its raw `.fn` outside Prefect."""
    if FlowRunContext.get() is not None:
        return task_obj(*args, **kwargs)
    raw_fn = getattr(task_obj, "fn", task_obj)
    return raw_fn(*args, **kwargs)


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


@task(name="fetch-linkedin-search-page-task", retries=1, retry_delay_seconds=10)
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
) -> dict[str, Any]:
    """Fetch one cookieless LinkedIn guest search page over standard httpx + rotating proxy."""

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
        "start": fetch_result.params.get("start", 0),
        "attempts": fetch_result.attempts,
        "quarantined_leases": list(fetch_result.quarantined_leases),
        "url": fetch_result.url,
    }


@task(name="fetch-linkedin-job-detail-task", retries=1, retry_delay_seconds=10)
async def fetch_linkedin_job_detail_task(
    source_job_id: str | int,
    *,
    country_code: str = "HK",
    listing_card: dict[str, Any] | None = None,
    proxy_runtime: SourceProxyRuntime | None = None,
    client_factory: Any = None,
    max_attempts: int = 3,
) -> dict[str, Any]:
    """Fetch one cookieless LinkedIn guest jobPosting detail page and merge listing context."""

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


@task(name="ingest-linkedin-job-task", retries=2, retry_delay_seconds=5)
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
) -> dict[str, Any]:
    """Run cookieless LinkedIn Jobs collection for HK/SG f_F targets with stall detection."""

    resolved_factory = session_factory or SessionLocal
    normalized_keywords: tuple[str | None, ...] = (
        tuple(
            " ".join(str(term).split())
            for term in keywords
            if str(term or "").strip()
        )
        or (None,)
    )
    offsets = iter_linkedin_start_offsets(max_pages=max_pages)

    ingested_job_ids: list[str] = []
    quarantined_leases: list[str] = []
    stalled_targets: list[dict[str, Any]] = []
    targets_run = 0
    pages_fetched = 0
    cards_seen = 0
    jobs_created = 0
    jobs_updated = 0
    jobs_skipped = 0

    for country_code in country_codes:
        resolved_country, resolved_geo_id = resolve_linkedin_geo_id(
            country_code=country_code
        )
        for function_code in function_codes:
            for keyword in normalized_keywords:
                targets_run += 1
                tracker = StalledQueryTargetTracker(
                    max_consecutive_stalled_pages=max_consecutive_stalled_pages,
                    duplicate_ratio_threshold=duplicate_ratio_threshold,
                )
                for offset in offsets:
                    search_outcome = await _invoke_async_task(
                        fetch_linkedin_search_page_task,
                        function_code=function_code,
                        country_code=resolved_country,
                        geo_id=resolved_geo_id,
                        time_range=time_range,
                        keyword=keyword,
                        start=offset,
                        proxy_runtime=proxy_runtime,
                        client_factory=client_factory,
                        max_attempts=max_attempts,
                    )
                    pages_fetched += 1
                    quarantined_leases.extend(
                        search_outcome.get("quarantined_leases") or ()
                    )
                    cards: list[dict[str, Any]] = list(
                        search_outcome.get("cards") or ()
                    )
                    if not cards:
                        break
                    cards_seen += len(cards)

                    decision = tracker.record_page(
                        [card["source_job_id"] for card in cards]
                    )
                    new_id_set = set(decision.new_ids)
                    for card in cards:
                        source_job_id = card["source_job_id"]
                        if source_job_id not in new_id_set:
                            continue
                        if fetch_details:
                            detail_outcome = await _invoke_async_task(
                                fetch_linkedin_job_detail_task,
                                source_job_id,
                                country_code=resolved_country,
                                listing_card=card,
                                proxy_runtime=proxy_runtime,
                                client_factory=client_factory,
                                max_attempts=max_attempts,
                            )
                            quarantined_leases.extend(
                                detail_outcome.get("quarantined_leases") or ()
                            )
                            job_payload = detail_outcome["detail"]
                        else:
                            job_payload = dict(card)

                        ingest_outcome = _invoke_callable(
                            ingest_linkedin_job_task,
                            job_payload,
                            crawl_job_id=crawl_job_id,
                            session_factory=resolved_factory,
                            sync_meilisearch=False,
                        )
                        ingested_job_ids.append(ingest_outcome["job_id"])
                        action = ingest_outcome["action"]
                        if action == "created":
                            jobs_created += 1
                        elif action == "updated":
                            jobs_updated += 1
                        else:
                            jobs_skipped += 1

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

    sync_summary = (
        _invoke_callable(
            sync_meilisearch_task,
            ingested_job_ids,
            session_factory=resolved_factory,
        )
        if sync_meilisearch and ingested_job_ids
        else {"synced_count": 0, "job_ids": []}
    )
    return {
        "status": "completed",
        "source_site": "linkedin",
        "targets_run": targets_run,
        "stalled_targets": stalled_targets,
        "pages_fetched": pages_fetched,
        "cards_seen": cards_seen,
        "ingested_job_ids": ingested_job_ids,
        "jobs_created": jobs_created,
        "jobs_updated": jobs_updated,
        "jobs_skipped": jobs_skipped,
        "quarantined_leases": quarantined_leases,
        "meilisearch_sync": sync_summary,
    }
