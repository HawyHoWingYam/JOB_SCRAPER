"""Prefect 3 crawl execution flows and tasks honoring ADR-0010 authority."""

from __future__ import annotations

import asyncio
import logging
import subprocess
import sys
from pathlib import Path
from typing import Any
from uuid import UUID

from prefect import flow, pause_flow_run, task
from prefect.exceptions import MissingContextError

from app.crawl_control.dispatch_plan_service import DispatchPlanService
from app.crawl_modes import normalize_source_site
from app.database import SessionLocal
from app.repositories.crawl_job_repository import CrawlJobRepository
from app.scraper.manual_action import ManualActionRequiredError
from app.search.meilisearch_service import sync_job_id_best_effort
from app.workflows.ingest_service import JobIngestService

logger = logging.getLogger(__name__)

SOURCE_RUNNER_SCRIPTS: dict[str, str] = {
    "offertoday": "offertoday_standalone_crawl.py",
    "jobsdb": "jobsdb_standalone_crawl.py",
    "jobstreet_sg": "jobsdb_standalone_crawl.py",
    "ctgoodjobs": "ctgoodjobs_standalone_crawl.py",
}


def _resolve_script_path(script_name: str) -> str:
    return str(Path(__file__).resolve().parents[2] / "scripts" / script_name)


def _execute_source_crawl_script(
    *,
    source_site: str,
    crawl_job_id: str,
) -> dict[str, Any]:
    normalized_source = normalize_source_site(source_site)
    script_name = SOURCE_RUNNER_SCRIPTS.get(normalized_source)
    if not script_name:
        raise ValueError(f"Unsupported crawl source_site for Prefect task: {source_site}")

    command = [
        sys.executable,
        _resolve_script_path(script_name),
        "--crawl-job-id",
        str(crawl_job_id),
    ]
    completed = subprocess.run(command, check=False)
    return {
        "source_site": normalized_source,
        "crawl_job_id": str(crawl_job_id),
        "returncode": completed.returncode,
        "command": command,
    }


@task(name="run-listing-task", retries=0)
def run_listing_task(
    crawl_job_id: str,
    dispatch_plan_id: str | None = None,
    *,
    source_site: str,
) -> dict[str, Any]:
    """Execute listing phase for one frozen DispatchPlan."""
    logger.info(
        "Prefect run_listing_task source=%s crawl_job_id=%s dispatch_plan_id=%s",
        source_site,
        crawl_job_id,
        dispatch_plan_id,
    )
    return _execute_source_crawl_script(
        source_site=source_site,
        crawl_job_id=crawl_job_id,
    )


@task(name="run-detail-task", retries=0)
def run_detail_task(
    crawl_job_id: str,
    dispatch_plan_id: str | None = None,
    *,
    source_site: str,
) -> dict[str, Any]:
    """Execute detail phase for one frozen DispatchPlan."""
    logger.info(
        "Prefect run_detail_task source=%s crawl_job_id=%s dispatch_plan_id=%s",
        source_site,
        crawl_job_id,
        dispatch_plan_id,
    )
    return _execute_source_crawl_script(
        source_site=source_site,
        crawl_job_id=crawl_job_id,
    )


@task(name="ingest-crawled-job-task", retries=2, retry_delay_seconds=10)
def ingest_crawled_job_task(
    canonical_job: dict[str, Any],
    *,
    crawl_job_id: str | None = None,
    listing_id: str | None = None,
    session_factory: Any = None,
) -> dict[str, Any]:
    """Persist one canonical crawled job via pure JobIngestService."""
    ingest_service = JobIngestService(session_factory=session_factory or SessionLocal)
    payload: dict[str, Any] = {
        "job": canonical_job,
        "crawl_job_id": crawl_job_id,
        "listing_id": listing_id,
        "source_site": canonical_job.get("source_site"),
    }
    result = ingest_service.ingest_payload(
        payload,
        sync_meilisearch=False,
        raise_on_invalid=True,
    )
    assert result is not None
    return {
        "action": result.action,
        "job_id": result.job_id,
        "company_id": result.company_id,
        "source_site": result.source_site,
        "source_job_id": result.source_job_id,
    }


@task(name="sync-meilisearch-task", retries=2, retry_delay_seconds=5)
def sync_meilisearch_task(
    job_ids: list[str],
    *,
    session_factory: Any = None,
) -> dict[str, Any]:
    """Sync persisted job IDs to Meilisearch best-effort."""
    synced_ids: list[str] = []
    if not job_ids:
        return {"synced_count": 0, "job_ids": synced_ids}

    db = (session_factory or SessionLocal)()
    try:
        for job_id in job_ids:
            if sync_job_id_best_effort(db, str(job_id)):
                synced_ids.append(str(job_id))
    finally:
        db.close()
    return {"synced_count": len(synced_ids), "job_ids": synced_ids}


def _pause_for_manual_action(reason: str, timeout: int = 86_400) -> bool:
    """Pause the active Prefect flow run; returns False when outside Prefect context."""
    try:
        pause_flow_run(timeout=timeout, reschedule=True)
        return True
    except MissingContextError:
        logger.info(
            "ManualActionRequired outside Prefect flow-run context (%s); skipping pause_flow_run.",
            reason,
        )
        return False


def _run_linkedin_dispatch_flow(
    *,
    job_uuid: UUID,
    resolved_plan_id: str,
    crawl_phase: str,
    authority: Any,
    session_factory: Any,
) -> dict[str, Any]:
    from app.workflows.linkedin_flows import linkedin_jobs_crawl_flow

    content = authority.dispatch_plan.content
    query_targets = list(getattr(content.resolved_scope, "query_targets", ()) or ())
    function_codes: list[str] = []
    country_codes: list[str] = []
    keywords: list[str] = []
    time_range: str | None = "7d"
    for target in query_targets:
        params = getattr(target, "parameters", None)
        func_code = str(getattr(params, "function_code", "") or "").strip().lower()
        if func_code and func_code not in function_codes:
            function_codes.append(func_code)
        country = str(getattr(params, "country_code", "") or "").strip().upper()
        if country and country not in country_codes:
            country_codes.append(country)
        keyword = str(getattr(params, "keyword", "") or "").strip()
        if keyword and keyword not in keywords:
            keywords.append(keyword)
        target_time_range = getattr(params, "time_range", None)
        if target_time_range:
            time_range = str(target_time_range)

    listing_settings = getattr(content, "listing_settings", None)
    max_pages = int(getattr(listing_settings, "page_depth", None) or 3)

    flow_fn = getattr(linkedin_jobs_crawl_flow, "fn", linkedin_jobs_crawl_flow)
    try:
        linkedin_result = asyncio.run(
            flow_fn(
                function_codes=tuple(function_codes) or ("it",),
                country_codes=tuple(country_codes) or ("HK",),
                time_range=time_range,
                keywords=tuple(keywords),
                max_pages=max_pages,
                fetch_details=True,
                crawl_job_id=str(job_uuid),
                session_factory=session_factory,
            )
        )
    except ManualActionRequiredError as exc:
        paused = _pause_for_manual_action(str(exc))
        return {
            "status": "paused_for_manual_action",
            "paused": paused,
            "crawl_job_id": str(job_uuid),
            "dispatch_plan_id": resolved_plan_id,
            "source_site": "linkedin",
            "crawl_phase": crawl_phase,
            "reason": str(exc),
        }

    return {
        "status": str(linkedin_result.get("status") or "completed"),
        "crawl_job_id": str(job_uuid),
        "dispatch_plan_id": resolved_plan_id,
        "source_site": "linkedin",
        "crawl_phase": crawl_phase,
        "task_result": linkedin_result,
        "meilisearch_sync": linkedin_result.get("meilisearch_sync")
        or {"synced_count": 0, "job_ids": []},
    }


@flow(name="crawl-dispatch-flow", log_prints=True)
def crawl_dispatch_flow(
    crawl_job_id: str,
    dispatch_plan_id: str | None = None,
    *,
    session_factory: Any = None,
) -> dict[str, Any]:
    """Authoritative one-way Prefect crawl flow (ADR-0010).

    Reads frozen DispatchPlan & CrawlJob from PostgreSQL without mutating
    schedule/scope definitions, executes listing or detail tasks under
    per-source concurrency tags, pauses cleanly on ManualActionRequiredError,
    and syncs updated jobs to Meilisearch.
    """
    job_uuid = UUID(str(crawl_job_id))
    resolved_factory = session_factory or SessionLocal
    db = resolved_factory()
    try:
        crawl_job = CrawlJobRepository().get_crawl_job_by_id(db, job_uuid)
        if crawl_job is None:
            raise ValueError(f"CrawlJob not found: {crawl_job_id}")
        if (
            dispatch_plan_id is not None
            and crawl_job.dispatch_plan_id is not None
            and str(crawl_job.dispatch_plan_id) != str(dispatch_plan_id)
        ):
            raise ValueError(
                "DispatchPlan mismatch between trigger and authoritative CrawlJob"
            )
        authority = DispatchPlanService(db).load_execution_authority(job_uuid)
        source_site = authority.dispatch_plan.content.source_site
        crawl_phase = authority.dispatch_plan.content.crawl_phase
        resolved_plan_id = str(authority.dispatch_plan.plan_id)
    finally:
        db.close()

    if normalize_source_site(source_site) == "linkedin":
        return _run_linkedin_dispatch_flow(
            job_uuid=job_uuid,
            resolved_plan_id=resolved_plan_id,
            crawl_phase=crawl_phase,
            authority=authority,
            session_factory=resolved_factory,
        )

    try:
        if crawl_phase == "listing":
            task_result = run_listing_task.with_options(
                tags=[f"source:{source_site}", "phase:listing"]
            )(
                crawl_job_id=str(job_uuid),
                dispatch_plan_id=resolved_plan_id,
                source_site=source_site,
            )
        else:
            task_result = run_detail_task.with_options(
                tags=[f"source:{source_site}", "phase:detail"]
            )(
                crawl_job_id=str(job_uuid),
                dispatch_plan_id=resolved_plan_id,
                source_site=source_site,
            )
    except ManualActionRequiredError as exc:
        paused = _pause_for_manual_action(str(exc))
        return {
            "status": "paused_for_manual_action",
            "paused": paused,
            "crawl_job_id": str(job_uuid),
            "dispatch_plan_id": resolved_plan_id,
            "source_site": source_site,
            "crawl_phase": crawl_phase,
            "reason": str(exc),
        }

    post_db = resolved_factory()
    try:
        refreshed_job = CrawlJobRepository().get_crawl_job_by_id(post_db, job_uuid)
        post_status = refreshed_job.status if refreshed_job is not None else None
        post_error = (
            refreshed_job.error_message if refreshed_job is not None else None
        )
    finally:
        post_db.close()

    if post_status == "manual_action_required":
        reason = post_error or "manual_action_required"
        paused = _pause_for_manual_action(reason)
        return {
            "status": "paused_for_manual_action",
            "paused": paused,
            "crawl_job_id": str(job_uuid),
            "dispatch_plan_id": resolved_plan_id,
            "source_site": source_site,
            "crawl_phase": crawl_phase,
            "reason": reason,
        }

    ingested_job_ids = list(task_result.get("ingested_job_ids") or [])
    sync_summary = (
        sync_meilisearch_task(ingested_job_ids, session_factory=resolved_factory)
        if ingested_job_ids
        else {"synced_count": 0, "job_ids": []}
    )
    return {
        "status": "completed" if task_result.get("returncode", 0) == 0 else "failed",
        "crawl_job_id": str(job_uuid),
        "dispatch_plan_id": resolved_plan_id,
        "source_site": source_site,
        "crawl_phase": crawl_phase,
        "task_result": task_result,
        "meilisearch_sync": sync_summary,
    }


@flow(name="scheduled-automation-dispatch-flow", log_prints=True)
def scheduled_automation_dispatch_flow(
    automation_id: str,
    *,
    session_factory: Any = None,
) -> dict[str, Any]:
    """Compile and freeze one authoritative DispatchPlan for a ScrapeSchedule and run it."""
    from app.models.schedule import ScrapeSchedule
    from app.services.crawl_job_dispatch_service import CrawlJobDispatchService

    schedule_uuid = UUID(str(automation_id))
    db = (session_factory or SessionLocal)()
    try:
        schedule = (
            db.query(ScrapeSchedule)
            .filter(ScrapeSchedule.id == schedule_uuid)
            .one_or_none()
        )
        if schedule is None or schedule.lifecycle_state != "active" or not schedule.is_active:
            return {
                "status": "skipped",
                "automation_id": str(schedule_uuid),
                "reason": "automation_inactive_or_missing",
            }
        dispatch_result = CrawlJobDispatchService().dispatch_schedule_crawl_job(
            db,
            schedule=schedule,
            requested_by="prefect-schedule",
            trigger_type="schedule",
        )
        return {
            "status": "dispatched",
            "automation_id": str(schedule_uuid),
            "crawl_job_id": str(dispatch_result.crawl_job.id),
            "dispatch_plan_id": (
                str(dispatch_result.dispatch_plan.plan_id)
                if dispatch_result.dispatch_plan is not None
                else None
            ),
        }
    finally:
        db.close()
