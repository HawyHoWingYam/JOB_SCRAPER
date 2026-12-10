"""Prefect 3 AI job & Canonical Employer enrichment flows (interactive + batch)."""

from __future__ import annotations

import asyncio
import inspect
import logging
import threading
from typing import Any

from prefect import flow, task
from sqlalchemy import inspect as sa_inspect
from sqlalchemy.exc import SQLAlchemyError

from app.ai.gateway import safe_llm_error_message
from app.ai.job_insight_extractor import JobInsightExtractor
from app.ai.schemas import CanonicalEmployerProfileOutput, JobInsightOutput
from app.database import SessionLocal
from app.models.company import Company
from app.models.company_enrichment_run import CompanyEnrichmentRun
from app.models.enrichment_run import EnrichmentRun, EnrichmentRunItem
from app.models.job import Job
from app.search.meilisearch_service import BatchedMeilisearchSyncBuffer
from app.services.ai_enrichment_service import AIEnrichmentService
from app.services.ai_runtime_settings_service import AIRuntimeSettingsService
from app.services.company_enrichment_run_service import CompanyEnrichmentRunService
from app.services.company_enrichment_service import CompanyEnrichmentService
from app.services.enrichment_run_service import EnrichmentRunService
from app.utils.time import utc_now
from app.workflows.crawl_flows import sync_meilisearch_task

logger = logging.getLogger(__name__)


def _table_exists(db: Any, table_name: str) -> bool:
    try:
        conn = db.connection()
        return bool(sa_inspect(conn).has_table(table_name))
    except (SQLAlchemyError, AttributeError, TypeError):
        return False


def _has_full_job_enrichment_tables(db: Any) -> bool:
    return _table_exists(db, "job_source_attribute_projections")


def _load_batch_adapter():
    """Lazy-import BatchEnrichmentAdapter from app.ai.batch_adapter (Stage 4A)."""
    from app.ai.batch_adapter import BatchEnrichmentAdapter

    return BatchEnrichmentAdapter


def _resolve_batch_adapter(
    db: Any, *, scope: str = "jobs", batch_adapter: Any = None
) -> Any:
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


def _resolve_batch_llm_status(db: Any, adapter: Any, *, scope: str = "jobs") -> dict[str, Any]:
    provider = getattr(adapter, "provider_name", None)
    model = getattr(adapter, "model", None)
    if not provider and _table_exists(db, "app_runtime_settings"):
        try:
            effective = AIRuntimeSettingsService(db).get_effective_settings(scope=scope)
            provider = effective.llm_provider
            if provider == "gemini":
                model = model or effective.gemini_model
            elif provider in {"anthropic", "claude"}:
                model = model or effective.anthropic_model
        except Exception:  # noqa: BLE001
            pass
    return {
        "active_provider": provider or "batch",
        "active_model": model,
    }


def _build_job_batch_system_prompt(
    extractor: JobInsightExtractor,
    skill_taxonomy_candidates: dict[str, Any] | None = None,
) -> str:
    """Build cacheable static instructions + shared skill taxonomy for batch jobs."""
    candidates = skill_taxonomy_candidates or {}
    return (
        "You are a careful job-posting analyst.\n"
        "You MUST return JSON only (no markdown, no extra keys), matching the schema below.\n\n"
        "**1) Skill Taxonomy Candidate Guidance**\n"
        "Use this candidate slice to prefer matching existing skills and naming consistently.\n"
        "Existing categories:\n"
        f"{extractor._format_candidates(candidates.get('existing_categories', []))}\n\n"
        "Existing technologies:\n"
        f"{extractor._format_candidates(candidates.get('existing_technologies', []))}\n\n"
        "Existing skills:\n"
        f"{extractor._format_candidates(candidates.get('existing_skills', []))}\n\n"
        "Review-only technical terms from this context:\n"
        f"{extractor._format_candidates(candidates.get('review_only_terms', []))}\n\n"
        "Suppressed broad technical terms from this context:\n"
        f"{extractor._format_candidates(candidates.get('suppressed_review_terms', []))}\n\n"
        "Rules:\n"
        "- Extract only technical / hard skills (languages, frameworks, tools, platforms).\n"
        "- Aim for 3-20 technical skills when the posting clearly supports that many.\n"
        "- Never invent skills just to reach a minimum count; if fewer than 3 concrete skills are evidenced, return fewer.\n"
        "- Exclude soft skills.\n"
        "- Normalize common abbreviations (e.g., JS -> JavaScript, K8s -> Kubernetes).\n"
        "- Prefer `match_existing` only for concrete tools, platforms, frameworks, and technologies.\n"
        "- If a term appears in the review-only list, use `disposition=unresolved`.\n"
        "- If a term appears in the suppressed list, do not emit it as a skill unless the posting clearly names a concrete product/tool instead.\n"
        "- Use exactly one disposition for every emitted term: `match_existing` (set `existing_skill` to exact active code), `unresolved`, `generic`, or `rejected`.\n"
        "- Never create or propose a new governed Skill.\n\n"
        "**2) Summary Instructions**\n"
        "Write a concise 2-3 sentence summary focusing on responsibilities, impact, and core requirements.\n"
        "Do not mention the taxonomy or that you are an AI.\n\n"
        "**3) Experience Extraction Rules**\n"
        "- `experience_level`: one of not_specified, internship, entry_level, junior_level, mid_level, senior_level, lead_level, manager_level, director_level, executive_level.\n"
        "- `experience_min_years` and `experience_max_years`: non-negative integers or null (max >= min).\n"
        "- `summary`: short user-facing sentence or null; `evidence`: 0-3 short supporting snippets.\n\n"
        "**4) Related Jobs Ranking**\n"
        "- Select 0-5 jobs ONLY from the per-job frozen candidate list using exact candidate `id` as `job_id`.\n"
        "- Never invent or repeat a Job ID. Give one concise grounded reason per match.\n\n"
        "Required JSON schema:\n"
        '{\n'
        '  "summary": "",\n'
        '  "skills": [{"name": "", "disposition": "match_existing|unresolved|generic|rejected", "existing_skill": "", "evidence": ""}],\n'
        '  "experience": {"experience_level": "not_specified", "experience_min_years": null, "experience_max_years": null, "summary": null, "evidence": []},\n'
        '  "related_jobs": [{"job_id": "", "reason": ""}],\n'
        '  "confidence": 0.0\n'
        "}"
    )


def _build_job_batch_user_prompt(
    extractor: JobInsightExtractor,
    *,
    title: str,
    description: str,
    skill_taxonomy_candidates: dict[str, Any] | None = None,
    related_jobs_candidates: list[dict[str, Any]] | None = None,
    include_override_taxonomy: bool = False,
) -> str:
    candidates = skill_taxonomy_candidates or {}
    role_mode = str(candidates.get("role_mode") or "technical_heavy")
    role_guidance = str(
        candidates.get("role_mode_guidance") or "No additional role-specific guidance."
    )
    parts = [
        f"Role extraction mode: {role_mode}",
        f"Additional role-specific guidance: {role_guidance}",
    ]
    if include_override_taxonomy:
        parts.extend(
            [
                "",
                "Role-specific skill taxonomy candidates:",
                f"Existing skills:\n{extractor._format_candidates(candidates.get('existing_skills', []))}",
                f"Review-only terms:\n{extractor._format_candidates(candidates.get('review_only_terms', []))}",
                f"Suppressed terms:\n{extractor._format_candidates(candidates.get('suppressed_review_terms', []))}",
            ]
        )
    parts.extend(
        [
            "",
            "Frozen Related Jobs Candidates:",
            extractor._format_related_jobs_candidates(related_jobs_candidates or []),
            "",
            f"Job Title: {title}",
            "Job Description:",
            extractor._build_description_context(description),
        ]
    )
    return "\n".join(parts)


def _build_batch_request_items(
    db: Any,
    run_id: str,
    items: list[Any],
    *,
    resolved_factory: Any = None,
) -> tuple[str, list[Any], list[tuple[Any, str]]]:
    from app.ai.batch_adapter import BatchRequestItem

    extractor = JobInsightExtractor()
    ai_service = AIEnrichmentService()
    has_full_tables = _has_full_job_enrichment_tables(db)
    batch_items: list[Any] = []
    excluded_items: list[tuple[Any, str]] = []
    shared_taxonomy: dict[str, Any] | None = None
    shared_taxonomy_key: tuple[tuple[str, ...], tuple[str, ...]] | None = None

    for item in items:
        job_id = str(item.job_id)
        prepared_inputs: dict[str, Any] | None = None
        if has_full_tables and resolved_factory is not None:
            prep_db = resolved_factory()
            try:
                job = prep_db.get(Job, item.job_id)
                if job is None or job.is_deleted:
                    excluded_items.append((item, "job_not_found"))
                    continue
                prep_results: dict[str, Any] = {"job_id": job_id, "status": "success"}
                prepared = ai_service._prepare_job(job, prep_db, prep_results)
                if prepared is None:
                    if prep_results.get("status") == "excluded":
                        excluded_items.append(
                            (
                                item,
                                str(
                                    prep_results.get("error")
                                    or "job_enrichment_not_supported"
                                ),
                            )
                        )
                        continue
                    excluded_items.append(
                        (
                            item,
                            str(prep_results.get("error") or "job_not_eligible"),
                        )
                    )
                    continue
                _enrichment_input, prepared_inputs = prepared
            finally:
                prep_db.close()
        else:
            job = db.get(Job, item.job_id) if hasattr(db, "get") else None
            prepared_inputs = {
                "title": getattr(job, "title", "") or f"Job {job_id}",
                "description": getattr(job, "description", "") or "",
                "skill_taxonomy_candidates": {},
                "related_jobs_candidates": [],
            }

        skill_candidates = prepared_inputs.get("skill_taxonomy_candidates") or {}
        candidate_key = (
            tuple(str(v) for v in skill_candidates.get("existing_skills", [])),
            tuple(str(v) for v in skill_candidates.get("review_only_terms", [])),
        )
        include_override_taxonomy = False
        if shared_taxonomy is None:
            shared_taxonomy = skill_candidates
            shared_taxonomy_key = candidate_key
        elif candidate_key != shared_taxonomy_key:
            include_override_taxonomy = True

        user_prompt = _build_job_batch_user_prompt(
            extractor,
            title=str(prepared_inputs["title"]),
            description=str(prepared_inputs["description"]),
            skill_taxonomy_candidates=skill_candidates,
            related_jobs_candidates=prepared_inputs.get("related_jobs_candidates") or [],
            include_override_taxonomy=include_override_taxonomy,
        )
        batch_items.append(
            BatchRequestItem(
                custom_id=job_id,
                user_prompt=user_prompt,
                metadata={"run_id": run_id, "job_id": job_id},
            )
        )

    shared_system_prompt = _build_job_batch_system_prompt(extractor, shared_taxonomy)
    return shared_system_prompt, batch_items, excluded_items


def _submit_with_optional_system_prompt(
    adapter: Any,
    batch_items: list[Any],
    *,
    shared_system_prompt: str,
    display_name: str,
) -> Any:
    try:
        sig = inspect.signature(adapter.submit_batch)
        accepts_shared = "shared_system_prompt" in sig.parameters or any(
            param.kind == inspect.Parameter.VAR_KEYWORD
            for param in sig.parameters.values()
        )
    except (TypeError, ValueError):
        accepts_shared = True
    if accepts_shared:
        return adapter.submit_batch(
            batch_items,
            shared_system_prompt=shared_system_prompt,
            display_name=display_name,
        )
    return adapter.submit_batch(batch_items, display_name=display_name)


def _fetch_results_with_output_type(
    adapter: Any,
    batch_id: str,
    *,
    output_type: type[Any],
    results_uri: str | None,
) -> Any:
    try:
        sig = inspect.signature(adapter.fetch_results)
        accepts_output_type = "output_type" in sig.parameters or any(
            param.kind == inspect.Parameter.VAR_KEYWORD
            for param in sig.parameters.values()
        )
    except (TypeError, ValueError):
        accepts_output_type = True
    if accepts_output_type:
        return adapter.fetch_results(
            batch_id,
            output_type=output_type,
            results_uri=results_uri,
        )
    return adapter.fetch_results(batch_id, results_uri=results_uri)


def _publish_job_batch_entry(
    *,
    resolved_factory: Any,
    ai_service: AIEnrichmentService,
    job_id: Any,
    parsed_output: Any,
    llm_status: dict[str, Any],
) -> tuple[bool, str, str | None]:
    """Validate and persist one JobInsightOutput onto Job via AIEnrichmentService._publish_job."""
    try:
        validated = (
            parsed_output
            if isinstance(parsed_output, JobInsightOutput)
            else JobInsightOutput.model_validate(parsed_output)
        )
        insight = validated.to_insight_dict()
    except Exception as exc:  # noqa: BLE001
        return False, "failed", str(exc)

    publish_db = resolved_factory()
    try:
        job = publish_db.get(Job, job_id)
        if job is None or job.is_deleted:
            return False, "failed", f"Job not found: {job_id}"

        if _has_full_job_enrichment_tables(publish_db):
            results: dict[str, Any] = {"job_id": str(job_id), "status": "success"}
            prepared = ai_service._prepare_job(job, publish_db, results)
            if prepared is None:
                status = str(results.get("status") or "failed")
                return (
                    False,
                    "excluded" if status == "excluded" else "failed",
                    str(results.get("error") or "Job evidence changed"),
                )
            enrichment_input, inputs = prepared
            ai_service._publish_job(
                job,
                publish_db,
                results,
                enrichment_input,
                inputs,
                insight,
                llm_status,
            )
            if results.get("status") != "success":
                return (
                    False,
                    "failed",
                    str(results.get("error") or "Failed to publish job insight"),
                )
            return True, "completed", None

        # Fallback for minimal SQLite test schemas lacking full evidence/taxonomy tables.
        job.ai_enriched_at = utc_now()
        job.ai_summary = insight.get("summary")
        experience = insight.get("experience") or {}
        job.experience_level = experience.get("experience_level") or "not_specified"
        job.experience_min_years = experience.get("experience_min_years")
        job.experience_max_years = experience.get("experience_max_years")
        job.experience_summary = experience.get("summary")
        job.experience_evidence = experience.get("evidence") or None
        publish_db.commit()
        return True, "completed", None
    except Exception as exc:  # noqa: BLE001
        publish_db.rollback()
        return False, "failed", str(exc)
    finally:
        publish_db.close()


def _publish_company_batch_entry(
    *,
    resolved_factory: Any,
    company_enrichment_service: CompanyEnrichmentService,
    company_id: Any,
    parsed_output: Any,
) -> tuple[bool, str | None]:
    """Validate and persist one CanonicalEmployerProfileOutput + mirror siblings + sync."""
    try:
        profile = (
            parsed_output
            if isinstance(parsed_output, CanonicalEmployerProfileOutput)
            else CanonicalEmployerProfileOutput.model_validate(parsed_output)
        )
    except Exception as exc:  # noqa: BLE001
        return False, str(exc)

    publish_db = resolved_factory()
    try:
        company = publish_db.get(Company, company_id)
        if company is None or company.is_deleted:
            return False, f"Company not found: {company_id}"
        linked_ids = company_enrichment_service._stage_description(
            company, profile, db=publish_db
        )
        publish_db.commit()
        company_enrichment_service._sync_linked_company_jobs_best_effort(
            publish_db, linked_ids
        )
        return True, None
    except Exception as exc:  # noqa: BLE001
        publish_db.rollback()
        return False, str(exc)
    finally:
        publish_db.close()


@task(name="submit-job-batch-enrichment-task", retries=1, retry_delay_seconds=15)
async def submit_job_batch_enrichment_task(
    run_id: str,
    *,
    session_factory: Any = None,
    batch_adapter: Any = None,
) -> dict[str, Any]:
    """Submit a persisted EnrichmentRun to the configured Provider Batch API."""
    resolved_factory = session_factory or SessionLocal
    db = resolved_factory()
    service = EnrichmentRunService(db)
    claimed = False
    try:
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
        claimed = True

        items = service.list_run_items(run_id, status="pending")
        adapter = _resolve_batch_adapter(db, scope="jobs", batch_adapter=batch_adapter)
        if hasattr(adapter, "submit_batch"):
            shared_system_prompt, batch_items, excluded_updates = (
                _build_batch_request_items(
                    db,
                    run.id,
                    items,
                    resolved_factory=resolved_factory,
                )
            )
            now = utc_now()
            for excluded_item, reason in excluded_updates:
                excluded_item.status = "excluded"
                excluded_item.error_message = reason
                excluded_item.completed_at = now
            if not batch_items:
                db.flush()
                finalized = service._finalize_execution(run.id)
                return {
                    "run_id": finalized.id,
                    "status": finalized.status,
                    "execution_mode": "batch",
                    "provider_batch_id": None,
                    "submitted_items": 0,
                }
            submission = _submit_with_optional_system_prompt(
                adapter,
                batch_items,
                shared_system_prompt=shared_system_prompt,
                display_name=f"job-enrichment-{run.id}",
            )
            submitted_count = len(batch_items)
        else:
            submission = adapter.submit_job_enrichment_batch(
                run_id=run.id,
                job_ids=[str(item.job_id) for item in items],
            )
            submitted_count = len(items)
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
            "submitted_items": submitted_count,
        }
    except Exception as exc:
        db.rollback()
        if claimed:
            try:
                service.mark_run_failed(run_id, safe_llm_error_message(exc))
                db.commit()
            except Exception:  # noqa: BLE001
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

    synced_chunks_count = 0
    synced_chunk_job_ids: list[str] = []
    synced_chunks_lock = threading.Lock()

    def _sync_batch_chunk(_db: Any, batch: Any) -> None:
        nonlocal synced_chunks_count
        chunk_ids = [str(jid) for jid in batch]
        if not chunk_ids:
            return
        chunk_res = sync_meilisearch_task(chunk_ids, session_factory=resolved_factory)
        with synced_chunks_lock:
            synced_chunks_count += int((chunk_res or {}).get("synced_count") or 0)
            synced_chunk_job_ids.extend(
                str(jid) for jid in ((chunk_res or {}).get("job_ids") or chunk_ids)
            )

    sync_buffer = BatchedMeilisearchSyncBuffer(
        batch_size=50,
        sync_fn=_sync_batch_chunk,
        manages_own_session=True,
    )

    db = resolved_factory()
    try:
        service = EnrichmentRunService(db)
        try:
            sig = inspect.signature(service.execute_run)
            accepts_buffer = "meilisearch_sync_buffer" in sig.parameters or any(
                p.kind == inspect.Parameter.VAR_KEYWORD
                for p in sig.parameters.values()
            )
        except (TypeError, ValueError):
            accepts_buffer = False
        if accepts_buffer:
            run = await service.execute_run(
                run_id,
                enrichment_service=enrichment_service,
                meilisearch_sync_buffer=sync_buffer,
            )
        else:
            run = await service.execute_run(
                run_id, enrichment_service=enrichment_service
            )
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

    sync_buffer.flush()
    if sync_buffer.total_flushed > 0:
        sync_summary = {
            "synced_count": synced_chunks_count,
            "job_ids": synced_chunk_job_ids,
        }
    elif completed_job_ids:
        sync_summary = sync_meilisearch_task(
            completed_job_ids, session_factory=resolved_factory
        )
    else:
        sync_summary = {"synced_count": 0, "job_ids": []}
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
    company_batch_adapter: Any = None,
) -> dict[str, Any]:
    """Poll active provider Batch API runs (jobs & companies), validate/commit results, and sync Meilisearch."""
    resolved_factory = session_factory or SessionLocal
    db = resolved_factory()
    settled_runs: list[str] = []
    pending_runs: list[str] = []
    settled_company_runs: list[str] = []
    pending_company_runs: list[str] = []
    synced_job_ids: list[str] = []
    try:
        # Reconcile any stopping interactive runs whose Prefect flow already terminated.
        if _table_exists(db, EnrichmentRun.__tablename__):
            EnrichmentRunService(db).reconcile_terminal_stopping_runs()

        # Fast existence pre-check avoids loading run rows or adapters when idle.
        has_active_job_batches = (
            hasattr(EnrichmentRun, "execution_mode")
            and hasattr(EnrichmentRun, "provider_batch_id")
            and _table_exists(db, EnrichmentRun.__tablename__)
            and db.query(EnrichmentRun.id)
            .filter(
                EnrichmentRun.execution_mode == "batch",
                EnrichmentRun.provider_batch_id.isnot(None),
                EnrichmentRun.status == "running",
            )
            .limit(1)
            .first()
            is not None
        )
        has_active_company_batches = (
            hasattr(CompanyEnrichmentRun, "execution_mode")
            and hasattr(CompanyEnrichmentRun, "provider_batch_id")
            and _table_exists(db, CompanyEnrichmentRun.__tablename__)
            and db.query(CompanyEnrichmentRun.id)
            .filter(
                CompanyEnrichmentRun.execution_mode == "batch",
                CompanyEnrichmentRun.provider_batch_id.isnot(None),
                CompanyEnrichmentRun.status == "running",
            )
            .limit(1)
            .first()
            is not None
        )
        if not has_active_job_batches and not has_active_company_batches:
            return {
                "checked": 0,
                "settled_runs": [],
                "pending_runs": [],
                "settled_company_runs": [],
                "pending_company_runs": [],
                "synced_jobs": 0,
            }

        active_job_runs: list[EnrichmentRun] = (
            db.query(EnrichmentRun)
            .filter(
                EnrichmentRun.execution_mode == "batch",
                EnrichmentRun.provider_batch_id.isnot(None),
                EnrichmentRun.status == "running",
            )
            .all()
            if has_active_job_batches
            else []
        )

        if active_job_runs:
            adapter = _resolve_batch_adapter(
                db, scope="jobs", batch_adapter=batch_adapter
            )
            llm_status = _resolve_batch_llm_status(db, adapter, scope="jobs")
            service = EnrichmentRunService(db)
            ai_service = AIEnrichmentService()

            for run in active_job_runs:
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
                    fetched = _fetch_results_with_output_type(
                        adapter,
                        batch_id,
                        output_type=JobInsightOutput,
                        results_uri=results_uri,
                    )
                    results = (
                        await fetched if asyncio.iscoroutine(fetched) else fetched
                    )
                else:
                    results = getattr(poll_result, "results", None) or []

                items_by_job_id = {
                    str(item.job_id): item for item in service.list_run_items(run.id)
                }
                seen_job_ids: set[str] = set()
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
                    seen_job_ids.add(entry_job_id)
                    if isinstance(entry, dict):
                        entry_error = entry.get("error") or entry.get("error_message")
                        entry_ok = entry.get("ok", not bool(entry_error))
                        parsed_output = entry.get("parsed_output", entry)
                    else:
                        entry_error = getattr(entry, "error_message", None) or getattr(
                            entry, "error", None
                        )
                        entry_ok = getattr(entry, "ok", not bool(entry_error))
                        parsed_output = getattr(entry, "parsed_output", None)
                    item.completed_at = utc_now()
                    if not entry_ok or entry_error:
                        item.status = "failed"
                        item.error_message = str(entry_error or "Batch item failed")
                        continue

                    ok, item_status, publish_error = _publish_job_batch_entry(
                        resolved_factory=resolved_factory,
                        ai_service=ai_service,
                        job_id=item.job_id,
                        parsed_output=parsed_output,
                        llm_status=llm_status,
                    )
                    if ok:
                        item.status = "completed"
                        item.error_message = None
                        synced_job_ids.append(entry_job_id)
                    else:
                        item.status = item_status
                        item.error_message = str(
                            publish_error or "Failed to persist batch job insight"
                        )

                missing_now = utc_now()
                for job_id_str, item in items_by_job_id.items():
                    if job_id_str not in seen_job_ids and item.status in {
                        "pending",
                        "running",
                    }:
                        item.status = "failed"
                        item.error_message = (
                            f"Provider batch {batch_id} returned no result for job {job_id_str}"
                        )
                        item.completed_at = missing_now

                db.flush()
                service._finalize_execution(run.id)
                settled_runs.append(run.id)

        # Poll active Canonical Employer / Company batch runs as well
        active_company_runs: list[CompanyEnrichmentRun] = (
            db.query(CompanyEnrichmentRun)
            .filter(
                CompanyEnrichmentRun.execution_mode == "batch",
                CompanyEnrichmentRun.provider_batch_id.isnot(None),
                CompanyEnrichmentRun.status == "running",
            )
            .all()
            if has_active_company_batches
            else []
        )

        if active_company_runs:
            companies_adapter = _resolve_batch_adapter(
                db,
                scope="companies",
                batch_adapter=company_batch_adapter or batch_adapter,
            )
            company_run_service = CompanyEnrichmentRunService(db)
            company_enrichment_service = CompanyEnrichmentService(llm=object())

            for company_run in active_company_runs:
                batch_id = str(company_run.provider_batch_id)
                poll_result = companies_adapter.poll_batch(batch_id)
                if asyncio.iscoroutine(poll_result):
                    poll_result = await poll_result

                state = str(
                    poll_result.get("status")
                    if isinstance(poll_result, dict)
                    else getattr(poll_result, "status", "running")
                ).lower()
                if state in {"pending", "running", "in_progress", "validating"}:
                    pending_company_runs.append(company_run.id)
                    pending_runs.append(company_run.id)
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
                    company_run_service.mark_run_failed(company_run.id, error_msg)
                    db.commit()
                    settled_company_runs.append(company_run.id)
                    settled_runs.append(company_run.id)
                    continue

                if isinstance(poll_result, dict) and "results" in poll_result:
                    results = poll_result.get("results") or []
                elif hasattr(companies_adapter, "fetch_results"):
                    results_uri = (
                        poll_result.get("results_uri")
                        if isinstance(poll_result, dict)
                        else getattr(poll_result, "results_uri", None)
                    )
                    fetched = _fetch_results_with_output_type(
                        companies_adapter,
                        batch_id,
                        output_type=CanonicalEmployerProfileOutput,
                        results_uri=results_uri,
                    )
                    results = (
                        await fetched if asyncio.iscoroutine(fetched) else fetched
                    )
                else:
                    results = getattr(poll_result, "results", None) or []

                items_by_company_id = {
                    str(item.company_id): item
                    for item in company_run_service.list_run_items(company_run.id)
                }
                seen_company_ids: set[str] = set()
                for entry in results:
                    entry_company_id = str(
                        entry.get("company_id") or entry.get("custom_id") or ""
                        if isinstance(entry, dict)
                        else getattr(entry, "custom_id", None)
                        or getattr(entry, "company_id", "")
                    )
                    item = items_by_company_id.get(entry_company_id)
                    if item is None:
                        continue
                    seen_company_ids.add(entry_company_id)
                    if isinstance(entry, dict):
                        entry_error = entry.get("error") or entry.get("error_message")
                        entry_ok = entry.get("ok", not bool(entry_error))
                        parsed_output = entry.get("parsed_output", entry)
                    else:
                        entry_error = getattr(entry, "error_message", None) or getattr(
                            entry, "error", None
                        )
                        entry_ok = getattr(entry, "ok", not bool(entry_error))
                        parsed_output = getattr(entry, "parsed_output", None)
                    item.completed_at = utc_now()
                    if not entry_ok or entry_error:
                        item.status = "failed"
                        item.error_message = str(entry_error or "Batch item failed")
                        continue

                    ok, publish_error = _publish_company_batch_entry(
                        resolved_factory=resolved_factory,
                        company_enrichment_service=company_enrichment_service,
                        company_id=item.company_id,
                        parsed_output=parsed_output,
                    )
                    if ok:
                        item.status = "completed"
                        item.error_message = None
                    else:
                        item.status = "failed"
                        item.error_message = str(
                            publish_error or "Failed to persist employer profile"
                        )

                missing_now = utc_now()
                for cid_str, item in items_by_company_id.items():
                    if cid_str not in seen_company_ids and item.status in {
                        "pending",
                        "running",
                    }:
                        item.status = "failed"
                        item.error_message = (
                            f"Provider batch {batch_id} returned no result for company {cid_str}"
                        )
                        item.completed_at = missing_now

                db.flush()
                company_run_service._finalize_execution(company_run.id)
                settled_company_runs.append(company_run.id)
                settled_runs.append(company_run.id)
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
        "settled_company_runs": settled_company_runs,
        "pending_company_runs": pending_company_runs,
        "synced_jobs": sync_summary["synced_count"],
    }


@flow(name="canonical-employer-enrichment-flow", log_prints=True)
async def canonical_employer_enrichment_flow(
    run_id: str,
    execution_mode: str = "interactive",
    *,
    session_factory: Any = None,
    enrichment_service: Any = None,
    batch_adapter: Any = None,
) -> dict[str, Any]:
    """Execute a persisted Canonical Employer / Company enrichment run."""
    normalized_mode = (
        "batch"
        if str(execution_mode or "").strip().lower() == "batch"
        else "interactive"
    )
    resolved_factory = session_factory or SessionLocal
    db = resolved_factory()
    service = CompanyEnrichmentRunService(db)
    if normalized_mode == "batch":
        claimed = False
        try:
            run = service.claim_run(run_id)
            if run is None:
                existing = service.get_run(run_id)
                return {
                    "run_id": run_id,
                    "execution_mode": "batch",
                    "status": existing.status if existing is not None else "missing",
                    "provider_batch_id": getattr(existing, "provider_batch_id", None)
                    if existing is not None
                    else None,
                }
            claimed = True

            from app.ai.batch_adapter import BatchRequestItem

            items = service.list_run_items(run.id)
            helper = CompanyEnrichmentService(llm=object())
            shared_system_prompt = helper.build_batch_system_prompt(
                allow_web_search=bool(run.web_search_enabled)
            )
            batch_items: list[BatchRequestItem] = []
            for item in items:
                company = db.get(Company, item.company_id)
                if company is None or company.is_deleted:
                    item.status = "failed"
                    item.error_message = f"Company not found: {item.company_id}"
                    item.completed_at = utc_now()
                    continue
                user_prompt = helper.build_batch_user_prompt(company, db)
                batch_items.append(
                    BatchRequestItem(
                        custom_id=str(item.company_id),
                        user_prompt=user_prompt,
                        metadata={
                            "run_id": run.id,
                            "company_id": str(item.company_id),
                        },
                    )
                )

            if not batch_items:
                db.flush()
                finalized = service._finalize_execution(run.id)
                return {
                    "run_id": finalized.id,
                    "execution_mode": "batch",
                    "status": finalized.status,
                    "provider_batch_id": None,
                    "submitted_items": 0,
                }

            adapter = _resolve_batch_adapter(
                db, scope="companies", batch_adapter=batch_adapter
            )
            submission = _submit_with_optional_system_prompt(
                adapter,
                batch_items,
                shared_system_prompt=shared_system_prompt,
                display_name=f"company-enrichment-{run.id}",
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
                "execution_mode": "batch",
                "status": run.status,
                "provider_batch_id": str(batch_id) if batch_id else None,
                "submitted_items": len(batch_items),
            }
        except Exception as exc:
            db.rollback()
            if claimed:
                try:
                    service.mark_run_failed(run_id, safe_llm_error_message(exc))
                    db.commit()
                except Exception:  # noqa: BLE001
                    db.rollback()
            raise
        finally:
            db.close()

    try:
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
