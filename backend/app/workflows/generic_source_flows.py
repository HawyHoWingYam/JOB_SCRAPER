"""Unified Prefect 3 listing & detail flow engine for generic Sources (ADR-0017)."""

from __future__ import annotations

import asyncio
from collections.abc import Callable, Mapping, Sequence
import inspect
import logging
import random
from typing import Any, Literal
from uuid import UUID

import httpx
from prefect import flow
from sqlalchemy import inspect as sa_inspect
from sqlalchemy.exc import SQLAlchemyError

from app.config import settings
from app.database import SessionLocal
from app.models.canonical_employer import CompanyIndustry
from app.models.crawl_job import CrawlJob
from app.models.crawl_job_listing import CrawlJobListing
from app.repositories.company_repository import CompanyRepository
from app.repositories.crawl_job_listing_repository import CrawlJobListingRepository
from app.repositories.crawl_job_repository import CrawlJobRepository
from app.scraper.isolated_worker_pool import (
    IsolatedWorkerPoolCoordinator,
    clamp_worker_count,
)
from app.scraper.manual_action import (
    RESUMABLE_SESSION_CLASSIFICATIONS,
    ManualActionRequiredError,
    build_session_recovery_manual_action,
    derive_source_browser_profile_path,
)
from app.scraper.proxy_rotation import SourceProxyRuntime, build_source_proxy_runtime
from app.search.meilisearch_service import (
    BatchedMeilisearchSyncBuffer,
    DEFAULT_BULK_MEILISEARCH_BATCH_SIZE,
    suppress_post_commit_meilisearch_sync,
)
from app.services.canonical_employer_service import (
    CanonicalEmployerService,
    map_source_industry_label_to_code,
)
from app.services.scraper_pacing_settings_service import (
    ResolvedDetailPacing,
    ScraperPacingSettingsService,
    get_polite_listing_pacing,
    get_polite_pacing,
)
from app.sources.connectors import get_connector
from app.sources.connectors.base import (
    BaseSourceConnector,
    JobDetailData,
    SourceBlockedError,
)
from app.sources.connectors.browser_runner import GenericBrowserSourceRunner
from app.sources.contracts import (
    build_generic_canonical_job,
    build_generic_company_data,
)
from app.sources.registry import get_source_spec
from app.workflows.crawl_flows import sync_meilisearch_task
from app.workflows.ingest_service import InvalidIngestPayloadError, JobIngestService

logger = logging.getLogger(__name__)

STALLED_CONSECUTIVE_PAGES = 3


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


def _resolve_pacing(
    source_site: str,
    session_factory: Any,
    pacing_override: Mapping[str, Any] | None,
    *,
    phase: Literal["detail", "listing"],
) -> ResolvedDetailPacing:
    if pacing_override is not None:
        return ResolvedDetailPacing.from_payload(dict(pacing_override), phase=phase)
    db = session_factory()
    try:
        if _table_exists(db, "scraper_pacing_settings"):
            return ScraperPacingSettingsService(db).resolve(source_site, phase=phase)
    except Exception:  # noqa: BLE001
        pass
    finally:
        db.close()
    default_cfg = (
        get_polite_listing_pacing(source_site)
        if phase == "listing"
        else get_polite_pacing(source_site)
    )
    return ResolvedDetailPacing.from_payload(default_cfg.model_dump(), phase=phase)


class _GenericPolitePacer:
    """Interruptible polite pacer for generic HTTP & browser workers."""

    def __init__(
        self,
        *,
        config: ResolvedDetailPacing,
        enabled: bool = True,
        stop_event: asyncio.Event | None = None,
        sleep_fn: Callable[[float], Any] | None = None,
    ) -> None:
        self.config = config
        self.enabled = enabled
        self.stop_event = stop_event
        self.sleep_fn = sleep_fn or asyncio.sleep
        self._custom_sleep = sleep_fn is not None
        self.request_count = 0

    async def before_request(
        self,
        *,
        cancel_check: Callable[[], bool] | None = None,
    ) -> bool:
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
                delay = random.uniform(
                    float(self.config.interval_min_seconds),
                    float(self.config.interval_max_seconds),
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
                    maybe = self.sleep_fn(delay)
                    if inspect.isawaitable(maybe):
                        await maybe
        if _is_cancelled(cancel_check) or (
            self.stop_event is not None and self.stop_event.is_set()
        ):
            return False
        self.request_count += 1
        return True


def _build_manual_action_from_block(
    *,
    source_site: str,
    stage: str,
    exc: SourceBlockedError,
    resume_context: dict[str, Any],
) -> ManualActionRequiredError:
    spec = get_source_spec(source_site)
    normalized_classification = str(exc.classification or "waf_challenge").strip().lower()
    if normalized_classification not in RESUMABLE_SESSION_CLASSIFICATIONS:
        normalized_classification = "waf_challenge"
    blocked_url = exc.blocked_url or (spec.default_blocked_url if spec else None) or ""
    profile_path = derive_source_browser_profile_path(
        source_site,
        settings.jobsdb_headed_browser_user_data_dir,
    )
    enriched_context = {
        **resume_context,
        "browser_channel": settings.jobsdb_headed_browser_channel,
        "browser_profile_path": profile_path,
        "reuse_open_browser_supported": bool(
            spec is not None and spec.is_browser_backed and profile_path
        ),
    }
    return build_session_recovery_manual_action(
        source_site=source_site,
        stage=stage,
        blocked_url=blocked_url,
        classification=normalized_classification,
        resume_context=enriched_context,
        message=str(exc),
        evidence=exc.evidence,
    )


def _build_meilisearch_sync_buffer(
    *,
    sync_meilisearch: bool,
    session_factory: Any,
) -> tuple[BatchedMeilisearchSyncBuffer | None, dict[str, Any]]:
    summary: dict[str, Any] = {"synced_count": 0, "job_ids": []}
    if not sync_meilisearch:
        return None, summary

    def _flush_batch(_db: Any, batch: Sequence[UUID]) -> None:
        batch_ids = [str(item) for item in batch]
        raw_fn = getattr(sync_meilisearch_task, "fn", sync_meilisearch_task)
        outcome = raw_fn(batch_ids, session_factory=session_factory)
        if isinstance(outcome, dict):
            summary["synced_count"] += int(outcome.get("synced_count") or 0)
            summary["job_ids"].extend(list(outcome.get("job_ids") or ()))
        else:
            summary["synced_count"] += len(batch_ids)
            summary["job_ids"].extend(batch_ids)

    return (
        BatchedMeilisearchSyncBuffer(
            batch_size=DEFAULT_BULK_MEILISEARCH_BATCH_SIZE,
            session_factory=session_factory,
            sync_fn=_flush_batch,
            manages_own_session=True,
        ),
        summary,
    )


def _ingest_generic_detail(
    *,
    source_site: str,
    detail: JobDetailData,
    crawl_job_id: str | None,
    listing_id: str | None,
    session_factory: Any,
    sync_buffer: BatchedMeilisearchSyncBuffer | None,
) -> dict[str, Any]:
    spec = get_source_spec(source_site)
    canonical_job = build_generic_canonical_job(source_site, detail.to_parsed_job())
    company_data = build_generic_company_data(canonical_job)
    source_industry_label = company_data.get("industry")

    db = session_factory()
    try:
        with suppress_post_commit_meilisearch_sync(db):
            company_repo = CompanyRepository()
            company, _company_action = company_repo.upsert_company(
                db,
                company_data,
                auto_commit=False,
            )
            if (
                source_industry_label
                and not company.industry
                and not (spec is not None and spec.is_agency)
            ):
                company.industry = source_industry_label
                db.flush()

            employer_service = CanonicalEmployerService(db)
            employer = employer_service.resolve_or_create(company, auto_commit=False)
            if employer is not None:
                update_kwargs: dict[str, Any] = {}
                if spec is not None and spec.is_agency:
                    if (
                        not employer.employer_kind_override_by_operator
                        and employer.employer_kind != "agency"
                    ):
                        update_kwargs["employer_kind"] = "agency"
                elif source_industry_label:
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
                    employer_service.update_classification(
                        company_id_or_canonical_id=employer.id,
                        operator_override=False,
                        trigger_search_sync=False,
                        auto_commit=False,
                        **update_kwargs,
                    )

            ingest_service = JobIngestService(session_factory=session_factory)
            result = ingest_service.ingest_canonical_job(
                db,
                canonical_job.to_dict(),
                crawl_job_id=crawl_job_id,
                listing_id=listing_id,
                sync_meilisearch=False,
                auto_commit=False,
                emitted_by=f"prefect-{source_site}-ingest",
            )
            db.commit()

        result_dict = (
            dict(result)
            if isinstance(result, Mapping)
            else {
                "action": getattr(result, "action", None),
                "job_id": (
                    str(getattr(result, "job_id", ""))
                    if getattr(result, "job_id", None) is not None
                    else None
                ),
            }
        )
        job_id = result_dict.get("job_id")
        if sync_buffer is not None and job_id:
            try:
                sync_buffer.add(UUID(str(job_id)))
            except ValueError:
                pass
        return result_dict
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def _normalize_query_targets(
    source_site: str,
    query_targets: Sequence[Any] | None,
    connector: BaseSourceConnector,
) -> list[dict[str, Any]]:
    normalized: list[dict[str, Any]] = []
    if query_targets:
        for raw in query_targets:
            if hasattr(raw, "parameters"):
                params = (
                    raw.parameters.model_dump(mode="json")
                    if hasattr(raw.parameters, "model_dump")
                    else dict(raw.parameters)
                )
                cls_id = getattr(raw, "classification_id", None)
                cls_name = getattr(raw, "classification_name", None)
            elif isinstance(raw, Mapping):
                nested = raw.get("parameters")
                params = dict(nested) if isinstance(nested, Mapping) else dict(raw)
                cls_id = raw.get("classification_id")
                cls_name = raw.get("classification_name")
            else:
                continue
            native_id = str(params.get("native_id") or "all").strip()
            normalized.append(
                {
                    **params,
                    "native_id": native_id,
                    "classification_id": str(cls_id or f"{source_site}:{native_id}"),
                    "classification_name": str(cls_name or native_id),
                }
            )
    if normalized:
        return normalized
    return [
        {
            "native_id": cat.native_id,
            "query_kind": cat.query_kind,
            "url_path": cat.url_path,
            "search_term": cat.search_term,
            "country_code": cat.country_code,
            "classification_id": f"{source_site}:{cat.native_id}",
            "classification_name": cat.label,
        }
        for cat in connector.categories()
    ]


def _stage_listing(
    session_factory: Any,
    *,
    crawl_job_uuid: UUID | None,
    source_site: str,
    card_payload: dict[str, Any],
    classification_id: str | None,
    classification_name: str | None,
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
        source_job_id = str(card_payload.get("source_job_id") or "").strip()
        source_url = str(
            card_payload.get("source_url") or card_payload.get("canonical_job_url") or ""
        ).strip()
        if not source_job_id or not source_url:
            return None
        listing, _action = CrawlJobListingRepository().upsert_listing(
            db,
            crawl_job_id=crawl_job_uuid,
            source_site=source_site,
            source_job_id=source_job_id,
            source_url=source_url,
            source_classification_id=classification_id,
            source_classification_name=classification_name,
            listing_page=listing_page,
            listing_rank=listing_rank,
            listing_payload=card_payload,
            auto_commit=True,
        )
        return listing.id
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        logger.debug("Skipping %s listing staging for %s: %s", source_site, card_payload.get("source_job_id"), exc)
        return None
    finally:
        db.close()


def _record_progress(
    session_factory: Any,
    *,
    crawl_job_uuid: UUID | None,
    metrics_patch: dict[str, Any],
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
            metrics_patch=metrics_patch,
            auto_commit=True,
        )
    except Exception:  # noqa: BLE001
        db.rollback()
    finally:
        db.close()


def _load_detail_backlog_items(
    session_factory: Any,
    *,
    source_site: str,
    detail_runtime_plan: Any | None,
    detail_run_cap: int,
) -> list[dict[str, Any]]:
    listing_ids: list[UUID] = []
    if detail_runtime_plan is not None:
        for item in getattr(detail_runtime_plan, "items", ()) or ():
            lid = _parse_optional_uuid(getattr(item, "listing_id", None))
            if lid is not None:
                listing_ids.append(lid)

    db = session_factory()
    try:
        if not _table_exists(db, CrawlJobListing.__tablename__):
            return []
        query = db.query(CrawlJobListing).filter(
            CrawlJobListing.source_site == source_site,
        )
        if listing_ids:
            query = query.filter(CrawlJobListing.id.in_(listing_ids))
        else:
            query = query.filter(
                CrawlJobListing.detail_status.in_(
                    ("pending", "failed", "manual_action_required")
                )
            )
        rows = query.order_by(CrawlJobListing.created_at.asc()).limit(max(1, detail_run_cap)).all()
        items: list[dict[str, Any]] = []
        for row in rows:
            payload = dict(row.listing_payload) if isinstance(row.listing_payload, Mapping) else {}
            payload.setdefault("source_job_id", row.source_job_id)
            payload.setdefault("source_url", row.source_url)
            if row.source_classification_id and not payload.get("source_classification_id"):
                payload["source_classification_id"] = row.source_classification_id
            if row.source_classification_name and not payload.get("source_classification_name"):
                payload["source_classification_name"] = row.source_classification_name
            items.append(
                {
                    "listing_id": str(row.id),
                    "source_job_id": row.source_job_id,
                    "source_url": row.source_url,
                    "payload": payload,
                }
            )
        return items
    finally:
        db.close()


def _mark_listing_detail_status(
    session_factory: Any,
    *,
    listing_id: str | None,
    status: str,
    error_message: str | None = None,
) -> None:
    lid = _parse_optional_uuid(listing_id)
    if lid is None:
        return
    db = session_factory()
    try:
        row = db.get(CrawlJobListing, lid)
        if row is None:
            return
        row.detail_status = status
        if error_message is not None:
            row.detail_error = error_message[:1000]
        db.commit()
    except Exception:  # noqa: BLE001
        db.rollback()
    finally:
        db.close()


@flow(name="generic-source-crawl-flow")
async def generic_source_crawl_flow(
    *,
    source_site: str,
    crawl_phase: Literal["listing", "detail"] = "listing",
    query_targets: Sequence[Any] | None = None,
    max_pages: int = 3,
    run_page_cap: int | None = None,
    crawl_mode: str = "headless",
    lightweight_page_mode: bool = False,
    crawl_job_id: str | None = None,
    session_factory: Any = None,
    cancel_check: Callable[[], bool] | None = None,
    resume_context: Any | None = None,
    pacing: Mapping[str, Any] | None = None,
    concurrency: int = 1,
    detail_runtime_plan: Any | None = None,
    detail_run_cap: int = 200,
    sync_meilisearch: bool = True,
    connector: BaseSourceConnector | None = None,
    client_factory: Callable[[], httpx.AsyncClient] | None = None,
    proxy_runtime: SourceProxyRuntime | None = None,
    enable_pacing: bool = True,
) -> dict[str, Any]:
    """Execute listing or detail collection for any declarative generic Source."""

    resolved_source = str(source_site).strip().lower()
    spec = get_source_spec(resolved_source)
    resolved_factory = session_factory or SessionLocal
    resolved_connector = connector or get_connector(resolved_source)
    crawl_job_uuid = _parse_optional_uuid(crawl_job_id)
    is_browser = bool(spec is not None and spec.is_browser_backed)
    effective_concurrency = clamp_worker_count(concurrency, default=1)
    resolved_proxy = proxy_runtime or build_source_proxy_runtime(resolved_source)
    resolved_pacing = _resolve_pacing(
        resolved_source,
        resolved_factory,
        pacing,
        phase=crawl_phase,
    )

    def _make_client() -> httpx.AsyncClient:
        if client_factory is not None:
            return client_factory()
        proxy_url = None
        if resolved_proxy.enabled:
            try:
                lease = resolved_proxy.acquire_lease(stage=f"{crawl_phase}_page")
                if lease is not None:
                    proxy_url = lease.proxy_url
            except Exception:  # noqa: BLE001
                proxy_url = None
        kwargs: dict[str, Any] = {"timeout": 30.0, "follow_redirects": True}
        if proxy_url:
            kwargs["proxy"] = proxy_url
        return httpx.AsyncClient(**kwargs)

    # ------------------------------------------------------------------
    # LISTING PHASE
    # ------------------------------------------------------------------
    if crawl_phase == "listing":
        targets = _normalize_query_targets(resolved_source, query_targets, resolved_connector)
        effective_page_cap = (
            max(1, int(run_page_cap))
            if run_page_cap is not None
            else max(1, len(targets) * max(1, int(max_pages)))
        )

        pages_fetched = 0
        cards_seen = 0
        listings_staged = 0
        targets_run = 0
        stalled_targets: list[str] = []
        global_seen_ids: set[str] = set()
        page_budget_lock = asyncio.Lock()
        coordinator = IsolatedWorkerPoolCoordinator()
        queue: asyncio.Queue[tuple[int, dict[str, Any]]] = asyncio.Queue()
        for idx, target in enumerate(targets):
            queue.put_nowait((idx, target))

        first_block_error: ManualActionRequiredError | None = None

        async def _listing_worker(worker_idx: int) -> None:
            nonlocal pages_fetched, cards_seen, listings_staged, targets_run, first_block_error
            pacer = _GenericPolitePacer(
                config=resolved_pacing,
                enabled=enable_pacing,
                stop_event=coordinator.stop_event,
            )
            browser_cm = (
                GenericBrowserSourceRunner(
                    source_site=resolved_source,
                    crawl_job_id=crawl_job_id,
                    worker_index=worker_idx,
                    crawl_mode=crawl_mode,
                    lightweight_page_mode=lightweight_page_mode,
                    reuse_open_browser=bool(
                        isinstance(resume_context, Mapping)
                        and resume_context.get("resume_strategy") == "reuse_open_browser"
                    ),
                    session_factory=resolved_factory,
                    coordinator=coordinator,
                )
                if is_browser
                else None
            )
            async with _make_client() as client:
                if browser_cm is not None:
                    await browser_cm.__aenter__()
                try:
                    while not coordinator.should_stop() and not _is_cancelled(cancel_check):
                        try:
                            target_idx, target = queue.get_nowait()
                        except asyncio.QueueEmpty:
                            break
                        try:
                            targets_run += 1
                            consecutive_empty = 0
                            for page_num in range(1, max(1, int(max_pages)) + 1):
                                if coordinator.should_stop() or _is_cancelled(cancel_check):
                                    break
                                async with page_budget_lock:
                                    if pages_fetched >= effective_page_cap:
                                        break
                                    pages_fetched += 1

                                can_proceed = await pacer.before_request(
                                    cancel_check=cancel_check
                                )
                                if not can_proceed:
                                    break

                                try:
                                    page_result = await resolved_connector.fetch_listing_page(
                                        client,
                                        target,
                                        page=page_num,
                                        browser_runner=browser_cm,
                                    )
                                except SourceBlockedError as exc:
                                    coordinator.signal_manual_action(
                                        _build_manual_action_from_block(
                                            source_site=resolved_source,
                                            stage="listing",
                                            exc=exc,
                                            resume_context={
                                                "target_index": target_idx,
                                                "page": page_num,
                                                "classification_id": target.get("classification_id"),
                                            },
                                        )
                                    )
                                    return

                                new_in_page = 0
                                for rank, card in enumerate(page_result.cards, start=1):
                                    cards_seen += 1
                                    if card.source_job_id not in global_seen_ids:
                                        global_seen_ids.add(card.source_job_id)
                                        new_in_page += 1
                                    payload = card.to_listing_payload()
                                    staged_id = _stage_listing(
                                        resolved_factory,
                                        crawl_job_uuid=crawl_job_uuid,
                                        source_site=resolved_source,
                                        card_payload=payload,
                                        classification_id=card.source_classification_id
                                        or target.get("classification_id"),
                                        classification_name=card.source_classification_name
                                        or target.get("classification_name"),
                                        listing_page=page_num,
                                        listing_rank=rank,
                                    )
                                    if staged_id is not None:
                                        listings_staged += 1

                                _record_progress(
                                    resolved_factory,
                                    crawl_job_uuid=crawl_job_uuid,
                                    metrics_patch={
                                        "pages_processed": pages_fetched,
                                        "job_ids_collected": cards_seen,
                                        "listings_staged": listings_staged,
                                    },
                                )

                                if new_in_page == 0:
                                    consecutive_empty += 1
                                    if (
                                        page_result.has_more
                                        and consecutive_empty >= STALLED_CONSECUTIVE_PAGES
                                    ):
                                        stalled_targets.append(
                                            str(target.get("classification_id") or target_idx)
                                        )
                                        break
                                else:
                                    consecutive_empty = 0

                                if not page_result.has_more or not page_result.cards:
                                    break
                        finally:
                            queue.task_done()
                finally:
                    if browser_cm is not None:
                        await browser_cm.close()

        worker_count = min(effective_concurrency, max(1, len(targets)))
        await asyncio.gather(*(_listing_worker(i + 1) for i in range(worker_count)))

        if coordinator.first_manual_action is not None:
            raise coordinator.first_manual_action

        return {
            "status": "cancelled" if _is_cancelled(cancel_check) else "completed",
            "source_site": resolved_source,
            "crawl_phase": "listing",
            "pages_fetched": pages_fetched,
            "cards_seen": cards_seen,
            "listings_staged": listings_staged,
            "targets_run": targets_run,
            "stalled_targets": stalled_targets,
            "jobs_created": 0,
            "jobs_updated": 0,
            "jobs_skipped": 0,
        }

    # ------------------------------------------------------------------
    # DETAIL PHASE (supports zero-HTTP Feed-Hydrated Detail + HTTP/Browser fetch)
    # ------------------------------------------------------------------
    effective_cap = int(
        getattr(detail_runtime_plan, "detail_run_cap", None) or detail_run_cap or 200
    )
    backlog_items = _load_detail_backlog_items(
        resolved_factory,
        source_site=resolved_source,
        detail_runtime_plan=detail_runtime_plan,
        detail_run_cap=effective_cap,
    )

    sync_buffer, sync_summary = _build_meilisearch_sync_buffer(
        sync_meilisearch=sync_meilisearch,
        session_factory=resolved_factory,
    )
    jobs_created = 0
    jobs_updated = 0
    jobs_skipped = 0
    jobs_failed = 0
    hydrated_count = 0
    fetched_count = 0

    coordinator = IsolatedWorkerPoolCoordinator()
    detail_queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
    for item in backlog_items:
        detail_queue.put_nowait(item)

    first_detail_block: ManualActionRequiredError | None = None
    hydrates_by_spec = bool(
        resolved_connector.payload_hydrates_detail
        or (spec is not None and spec.payload_hydrates_detail)
    )

    async def _detail_worker(worker_idx: int) -> None:
        nonlocal jobs_created, jobs_updated, jobs_skipped, jobs_failed
        nonlocal hydrated_count, fetched_count, first_detail_block

        pacer = _GenericPolitePacer(
            config=resolved_pacing,
            enabled=enable_pacing and not hydrates_by_spec,
            stop_event=coordinator.stop_event,
        )
        # Only spin up Playwright if browser-backed AND we actually need network fetches.
        needs_browser = is_browser and not hydrates_by_spec
        browser_cm = (
            GenericBrowserSourceRunner(
                source_site=resolved_source,
                crawl_job_id=crawl_job_id,
                worker_index=worker_idx,
                crawl_mode=crawl_mode,
                lightweight_page_mode=lightweight_page_mode,
                reuse_open_browser=bool(
                    isinstance(resume_context, Mapping)
                    and resume_context.get("resume_strategy") == "reuse_open_browser"
                ),
                session_factory=resolved_factory,
                coordinator=coordinator,
            )
            if needs_browser
            else None
        )

        async with _make_client() as client:
            if browser_cm is not None:
                await browser_cm.__aenter__()
            try:
                while not coordinator.should_stop() and not _is_cancelled(cancel_check):
                    try:
                        item = detail_queue.get_nowait()
                    except asyncio.QueueEmpty:
                        break
                    try:
                        listing_id = item["listing_id"]
                        card_payload = item["payload"]
                        detail_obj: JobDetailData | None = None

                        if hydrates_by_spec or bool(card_payload.get("has_full_detail")):
                            detail_obj = resolved_connector.hydrate_detail_from_listing(
                                card_payload
                            )
                            if detail_obj is not None:
                                hydrated_count += 1

                        if detail_obj is None:
                            can_proceed = await pacer.before_request(
                                cancel_check=cancel_check
                            )
                            if not can_proceed:
                                break
                            try:
                                detail_obj = await resolved_connector.fetch_job_detail(
                                    client,
                                    card_payload,
                                    browser_runner=browser_cm,
                                )
                                fetched_count += 1
                            except SourceBlockedError as exc:
                                _mark_listing_detail_status(
                                    resolved_factory,
                                    listing_id=listing_id,
                                    status="manual_action_required",
                                    error_message=str(exc),
                                )
                                coordinator.signal_manual_action(
                                    _build_manual_action_from_block(
                                        source_site=resolved_source,
                                        stage="detail",
                                        exc=exc,
                                        resume_context={
                                            "listing_id": listing_id,
                                            "source_job_id": item["source_job_id"],
                                        },
                                    )
                                )
                                return

                        outcome = await asyncio.to_thread(
                            _ingest_generic_detail,
                            source_site=resolved_source,
                            detail=detail_obj,
                            crawl_job_id=crawl_job_id,
                            listing_id=listing_id,
                            session_factory=resolved_factory,
                            sync_buffer=sync_buffer,
                        )
                        action = str(outcome.get("action") or "").lower()
                        if action == "created":
                            jobs_created += 1
                        elif action == "updated":
                            jobs_updated += 1
                        else:
                            jobs_skipped += 1
                        _mark_listing_detail_status(
                            resolved_factory,
                            listing_id=listing_id,
                            status="completed",
                        )
                    except InvalidIngestPayloadError as exc:
                        jobs_failed += 1
                        _mark_listing_detail_status(
                            resolved_factory,
                            listing_id=item["listing_id"],
                            status="failed",
                            error_message=str(exc),
                        )
                    except Exception as exc:  # noqa: BLE001
                        jobs_failed += 1
                        logger.warning(
                            "Detail crawl error source=%s job=%s: %s",
                            resolved_source,
                            item.get("source_job_id"),
                            exc,
                        )
                        _mark_listing_detail_status(
                            resolved_factory,
                            listing_id=item["listing_id"],
                            status="failed",
                            error_message=str(exc),
                        )
                    finally:
                        detail_queue.task_done()
            finally:
                if browser_cm is not None:
                    await browser_cm.close()

    try:
        if backlog_items:
            worker_count = min(effective_concurrency, len(backlog_items))
            await asyncio.gather(*(_detail_worker(i + 1) for i in range(worker_count)))
    finally:
        if sync_buffer is not None:
            sync_buffer.flush()

    _record_progress(
        resolved_factory,
        crawl_job_uuid=crawl_job_uuid,
        metrics_patch={
            "jobs_created": jobs_created,
            "jobs_updated": jobs_updated,
            "jobs_skipped": jobs_skipped,
            "jobs_failed": jobs_failed,
            "detail_hydrated_count": hydrated_count,
            "detail_fetched_count": fetched_count,
            "meilisearch_synced": sync_summary["synced_count"],
        },
    )

    if coordinator.first_manual_action is not None:
        raise coordinator.first_manual_action

    return {
        "status": "cancelled" if _is_cancelled(cancel_check) else "completed",
        "source_site": resolved_source,
        "crawl_phase": "detail",
        "jobs_created": jobs_created,
        "jobs_updated": jobs_updated,
        "jobs_skipped": jobs_skipped,
        "jobs_failed": jobs_failed,
        "detail_hydrated_count": hydrated_count,
        "detail_fetched_count": fetched_count,
        "meilisearch_synced": sync_summary["synced_count"],
        "pages_fetched": 0,
        "cards_seen": len(backlog_items),
        "targets_run": 0,
        "stalled_targets": [],
    }
