"""Prefect 3 AI job & Canonical Employer enrichment flows (interactive + batch)."""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from prefect import flow, task

from app.database import SessionLocal
from app.models.company_enrichment_run import CompanyEnrichmentRun
from app.models.enrichment_run import EnrichmentRun, EnrichmentRunItem
from app.models.job import Job
from app.services.ai_runtime_settings_service import AIRuntimeSettingsService
from app.services.company_enrichment_run_service import CompanyEnrichmentRunService
from app.services.enrichment_run_service import EnrichmentRunService
from app.utils.time import utc_now
from app.workflows.crawl_flows import sync_meilisearch_task

logger = logging.getLogger(__name__)


def _load_batch_adapter():
    """Lazy-import BatchEnrichmentAdapter from app.ai.batch_adapter (Stage 4A)."""
    from app.ai.batch_adapter import BatchEnrichmentAdapter

    return BatchEnrichmentAdapter


def _resolve_batch_adapter(db: Any, *, scope: str = "jobs", batch_adapter: Any = None) -> Any:
    """Resolve a concrete BatchEnrichmentAdapter instance via Stage 4A factory."""
    if batch_adapter is not None:
        return batch_adapter

    adapter_cls = _load_batch_adapter()
    if not getattr(adapter_cls, "__abstractmethods__", None):
        init_vars = getattr(
            getattr(adapter_cls, "__init__", None),
            "__code__",
            type("_", (), {"co_varnames": ()})(),
        ).co_varnames
        return adapter_cls(db=db) if "db" in init_vars else adapter_cls()

    from app.ai.batch_adapter import build_batch_adapter

    runtime_settings = AIRuntimeSettingsService(db).get_effective_settings(scope=scope)
    return build_batch_adapter(
        runtime_settings.llm_provider,
        runtime_settings=runtime_settings,
    )


def _build_batch_request_items(db: Any, run_id: str, items: list[Any]) -> list[Any]:
    from app.ai.batch_adapter import BatchRequestItem

    batch_items: list[Any] = []
    for item in items:
        job_id = str(item.job_id)
        job = db.get(Job, item.job_id) if hasattr(db, "get") else None
        title = getattr(job, "title", "") or f"Job {job_id}"
        description = getattr(job, "description", "") or ""
        prompt = f"Title: {title}\n\nDescription:\n{description}".strip()
        batch_items.append(
            BatchRequestItem(
                custom_id=job_id,
                user_prompt=prompt,
                metadata={"run_id": run_id, "job_id": job_id},
            )
        )
    return batch_items


@task(name="submit-job-batch-enrichment-task", retries=1, retry_delay_seconds=15)
async def submit_job_batch_enrichment_task(
    run_id: str,
    *,
    session_factory: Any = None,
    batch_adapter: Any = None,
) -> dict[str, Any]:
    """Submit a persisted EnrichmentRun to the configured Provider Batch API."""
    db = (session_factory or SessionLocal)()
    try:
        service = EnrichmentRunService(db)
        run = service.claim_run(run_id)
        if run is None:
            existing = service.get_run(run_id)
            return {
                "run_id": run_id,
                "status": existing.status if existing is not None else "missing",
                "provider_batch_id": getattr(existing, "provider_batch_id", None)
                if existing is not None
                else None,
            }

        items = service.list_run_items(run_id, status="pending")
        adapter = _resolve_batch_adapter(db, scope="jobs", batch_adapter=batch_adapter)
        if hasattr(adapter, "submit_batch"):
            batch_items = _build_batch_request_items(db, run.id, items)
            submission = adapter.submit_batch(
                batch_items,
                display_name=f"job-enrichment-{run.id}",
            )
        else:
            submission = adapter.submit_job_enrichment_batch(
                run_id=run.id,
                job_ids=[str(item.job_id) for item in items],
            )
        if asyncio.iscoroutine(submission):
            submission = await submission

        batch_id = (
            submission.get("provider_batch_id")
            if isinstance(submission, dict)
            else getattr(submission, "provider_batch_id", None)
            or getattr(submission, "batch_id", None)
        )
        if hasattr(run, "provider_batch_id") and batch_id:
            run.provider_batch_id = str(batch_id)
        if hasattr(run, "execution_mode"):
            run.execution_mode = "batch"
        run.status = "running"
        db.commit()
        return {
            "run_id": run.id,
            "status": run.status,
            "execution_mode": "batch",
            "provider_batch_id": str(batch_id) if batch_id else None,
            "submitted_items": len(items),
        }
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


@flow(name="job-enrichment-run-flow", log_prints=True)
async def job_enrichment_run_flow(
    run_id: str,
    execution_mode: str = "interactive",
    *,
    session_factory: Any = None,
    enrichment_service: Any = None,
    batch_adapter: Any = None,
) -> dict[str, Any]:
    """Execute a persisted Job EnrichmentRun in interactive or provider-batch mode."""
    normalized_mode = (
        "batch"
        if str(execution_mode or "").strip().lower() == "batch"
        else "interactive"
    )
    resolved_factory = session_factory or SessionLocal
    if normalized_mode == "batch":
        return await submit_job_batch_enrichment_task(
            run_id,
            session_factory=resolved_factory,
            batch_adapter=batch_adapter,
        )

    db = resolved_factory()
    try:
        service = EnrichmentRunService(db)
        run = await service.execute_run(run_id, enrichment_service=enrichment_service)
        completed_job_ids = [
            str(item.job_id)
            for item in db.query(EnrichmentRunItem)
            .filter(
                EnrichmentRunItem.run_id == run.id,
                EnrichmentRunItem.status == "completed",
            )
            .all()
        ]
        status = run.status
        completed_items = int(run.completed_items or 0)
        failed_items = int(run.failed_items or 0)
    finally:
        db.close()

    sync_summary = (
        sync_meilisearch_task(completed_job_ids, session_factory=resolved_factory)
        if completed_job_ids
        else {"synced_count": 0, "job_ids": []}
    )
    return {
        "run_id": run_id,
        "execution_mode": "interactive",
        "status": status,
        "completed_items": completed_items,
        "failed_items": failed_items,
        "meilisearch_sync": sync_summary,
    }


@flow(name="poll-batch-enrichment-runs-flow", log_prints=True)
async def poll_batch_enrichment_runs_flow(
    *,
    session_factory: Any = None,
    batch_adapter: Any = None,
) -> dict[str, Any]:
    """Poll active provider Batch API runs, validate/commit results, and sync Meilisearch."""
    resolved_factory = session_factory or SessionLocal
    db = resolved_factory()
    settled_runs: list[str] = []
    pending_runs: list[str] = []
    synced_job_ids: list[str] = []
    try:
        if not hasattr(EnrichmentRun, "execution_mode") or not hasattr(
            EnrichmentRun, "provider_batch_id"
        ):
            return {
                "checked": 0,
                "settled_runs": settled_runs,
                "pending_runs": pending_runs,
                "synced_jobs": 0,
            }

        active_batch_runs = (
            db.query(EnrichmentRun)
            .filter(
                EnrichmentRun.execution_mode == "batch",
                EnrichmentRun.provider_batch_id.isnot(None),
                EnrichmentRun.status == "running",
            )
            .all()
        )
        if not active_batch_runs:
            return {
                "checked": 0,
                "settled_runs": settled_runs,
                "pending_runs": pending_runs,
                "synced_jobs": 0,
            }

        adapter = _resolve_batch_adapter(db, scope="jobs", batch_adapter=batch_adapter)
        service = EnrichmentRunService(db)

        for run in active_batch_runs:
            batch_id = str(run.provider_batch_id)
            poll_result = adapter.poll_batch(batch_id)
            if asyncio.iscoroutine(poll_result):
                poll_result = await poll_result

            state = str(
                poll_result.get("status")
                if isinstance(poll_result, dict)
                else getattr(poll_result, "status", "running")
            ).lower()
            if state in {"pending", "running", "in_progress", "validating"}:
                pending_runs.append(run.id)
                continue

            if state in {"failed", "expired", "cancelled"}:
                error_msg = str(
                    (
                        poll_result.get("error")
                        if isinstance(poll_result, dict)
                        else getattr(poll_result, "error", None)
                    )
                    or f"Provider batch {batch_id} ended with status={state}"
                )
                service.mark_run_failed(run.id, error_msg)
                db.commit()
                settled_runs.append(run.id)
                continue

            if isinstance(poll_result, dict) and "results" in poll_result:
                results = poll_result.get("results") or []
            elif hasattr(adapter, "fetch_results"):
                results_uri = (
                    poll_result.get("results_uri")
                    if isinstance(poll_result, dict)
                    else getattr(poll_result, "results_uri", None)
                )
                fetched = adapter.fetch_results(batch_id, results_uri=results_uri)
                results = await fetched if asyncio.iscoroutine(fetched) else fetched
            else:
                results = getattr(poll_result, "results", None) or []

            items_by_job_id = {
                str(item.job_id): item for item in service.list_run_items(run.id)
            }
            for entry in results:
                entry_job_id = str(
                    entry.get("job_id") or entry.get("custom_id") or ""
                    if isinstance(entry, dict)
                    else getattr(entry, "custom_id", None)
                    or getattr(entry, "job_id", "")
                )
                item = items_by_job_id.get(entry_job_id)
                if item is None:
                    continue
                if isinstance(entry, dict):
                    entry_error = entry.get("error") or entry.get("error_message")
                    entry_ok = entry.get("ok", not bool(entry_error))
                else:
                    entry_error = getattr(entry, "error_message", None) or getattr(
                        entry, "error", None
                    )
                    entry_ok = getattr(entry, "ok", not bool(entry_error))
                item.completed_at = utc_now()
                if not entry_ok or entry_error:
                    item.status = "failed"
                    item.error_message = str(entry_error or "Batch item failed")
                else:
                    item.status = "completed"
                    item.error_message = None
                    synced_job_ids.append(entry_job_id)
            db.flush()
            service._finalize_execution(run.id)
            settled_runs.append(run.id)
    finally:
        db.close()

    sync_summary = (
        sync_meilisearch_task(synced_job_ids, session_factory=resolved_factory)
        if synced_job_ids
        else {"synced_count": 0, "job_ids": []}
    )
    return {
        "checked": len(settled_runs) + len(pending_runs),
        "settled_runs": settled_runs,
        "pending_runs": pending_runs,
        "synced_jobs": sync_summary["synced_count"],
    }


@flow(name="canonical-employer-enrichment-flow", log_prints=True)
async def canonical_employer_enrichment_flow(
    run_id: str,
    execution_mode: str = "interactive",
    *,
    session_factory: Any = None,
    enrichment_service: Any = None,
) -> dict[str, Any]:
    """Execute a persisted Canonical Employer / Company enrichment run."""
    normalized_mode = (
        "batch"
        if str(execution_mode or "").strip().lower() == "batch"
        else "interactive"
    )
    db = (session_factory or SessionLocal)()
    try:
        service = CompanyEnrichmentRunService(db)
        run: CompanyEnrichmentRun = await service.execute_run(
            run_id,
            enrichment_service=enrichment_service,
        )
        return {
            "run_id": run.id,
            "execution_mode": normalized_mode,
            "status": run.status,
            "completed_items": int(run.completed_items or 0),
            "failed_items": int(run.failed_items or 0),
        }
    finally:
        db.close()
