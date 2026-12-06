from __future__ import annotations

import asyncio
import uuid
from types import SimpleNamespace
from typing import List, Optional

from sqlalchemy import and_, case, func, or_
from sqlalchemy.orm import Session
from sqlalchemy.orm.exc import NoResultFound
from starlette.concurrency import run_in_threadpool

from app.ai.llm_client import safe_llm_error_message
from app.models import Company
from app.models.company_enrichment_run import (
    CompanyEnrichmentRun,
    CompanyEnrichmentRunItem,
)
from app.services.ai_runtime_settings_service import AIRuntimeSettingsService
from app.utils.async_work import await_owned, run_sync_step
from app.utils.time import utc_now
from app.utils.company_descriptions import company_description_present_clause
from app.workflows.prefect_runtime import PrefectOrchestrator

ACTIVE_RUN_STATUSES = ("pending", "running")
TERMINAL_RUN_STATUSES = ("completed", "completed_with_failures", "failed")


class CompanyEnrichmentRunService:
    """Persist and execute company enrichment runs."""

    def __init__(
        self,
        db: Session,
        *,
        prefect_orchestrator: PrefectOrchestrator | None = None,
    ):
        self.db = db
        self.prefect_orchestrator = prefect_orchestrator or PrefectOrchestrator()

    def _eligible_company_query(self, mode: str):
        description_present = company_description_present_clause(Company.ai_description)
        if mode == "generate_missing":
            base_filter = (~description_present,)
            order_cols = (Company.created_at.asc(), Company.id.asc())
        elif mode == "regenerate_existing":
            base_filter = (description_present,)
            order_cols = (
                Company.ai_description_updated_at.asc().nullsfirst(),
                Company.id.asc(),
            )
        else:
            raise ValueError(f"Unsupported Company Enrichment mode: {mode}")

        employer_group = func.coalesce(Company.canonical_employer_id, Company.id)
        ranked = (
            self.db.query(
                Company.id.label("company_id"),
                Company.created_at.label("created_at"),
                Company.ai_description_updated_at.label("ai_description_updated_at"),
                func.row_number()
                .over(partition_by=employer_group, order_by=order_cols)
                .label("employer_rank"),
            )
            .filter(Company.is_deleted.is_(False), *base_filter)
            .subquery()
        )
        if mode == "generate_missing":
            outer_order = (ranked.c.created_at.asc(), ranked.c.company_id.asc())
        else:
            outer_order = (
                ranked.c.ai_description_updated_at.asc().nullsfirst(),
                ranked.c.company_id.asc(),
            )
        return (
            self.db.query(ranked.c.company_id)
            .filter(ranked.c.employer_rank == 1)
            .order_by(*outer_order)
        )

    def get_active_run(self) -> Optional[CompanyEnrichmentRun]:
        return (
            self.db.query(CompanyEnrichmentRun)
            .filter(CompanyEnrichmentRun.status.in_(ACTIVE_RUN_STATUSES))
            .order_by(
                CompanyEnrichmentRun.created_at.desc(),
                CompanyEnrichmentRun.id.desc(),
            )
            .first()
        )

    def get_latest_terminal_run(self) -> Optional[CompanyEnrichmentRun]:
        return (
            self.db.query(CompanyEnrichmentRun)
            .filter(CompanyEnrichmentRun.status.in_(TERMINAL_RUN_STATUSES))
            .order_by(
                CompanyEnrichmentRun.completed_at.desc(),
                CompanyEnrichmentRun.created_at.desc(),
                CompanyEnrichmentRun.id.desc(),
            )
            .first()
        )

    def _current_run_query(self, query):
        current_statuses = ACTIVE_RUN_STATUSES + TERMINAL_RUN_STATUSES
        status_priority = case(
            (CompanyEnrichmentRun.status.in_(ACTIVE_RUN_STATUSES), 0),
            else_=1,
        )
        recency_timestamp = case(
            (CompanyEnrichmentRun.status.in_(ACTIVE_RUN_STATUSES), CompanyEnrichmentRun.created_at),
            else_=CompanyEnrichmentRun.completed_at,
        )
        return (
            query
            .filter(CompanyEnrichmentRun.status.in_(current_statuses))
            .order_by(
                status_priority.asc(),
                recency_timestamp.desc(),
                CompanyEnrichmentRun.created_at.desc(),
                CompanyEnrichmentRun.id.desc(),
            )
        )

    def get_current_run(self) -> Optional[CompanyEnrichmentRun]:
        return self._current_run_query(self.db.query(CompanyEnrichmentRun)).first()

    def _run_with_current_company_query(self):
        current_company_id = (
            self.db.query(CompanyEnrichmentRunItem.company_id)
            .filter(
                CompanyEnrichmentRunItem.run_id == CompanyEnrichmentRun.id,
                CompanyEnrichmentRunItem.status == "running",
            )
            .order_by(
                CompanyEnrichmentRunItem.started_at.desc(),
                CompanyEnrichmentRunItem.position.desc(),
                CompanyEnrichmentRunItem.id.desc(),
            )
            .limit(1)
            .correlate(CompanyEnrichmentRun)
            .scalar_subquery()
        )
        return self.db.query(
            CompanyEnrichmentRun,
            case(
                (func.lower(CompanyEnrichmentRun.status).in_(ACTIVE_RUN_STATUSES), current_company_id),
                else_=None,
            ).label("current_company_id"),
        )

    def get_current_run_with_company_identity(self) -> tuple[CompanyEnrichmentRun, uuid.UUID | None] | None:
        """Read current run metadata and running Company identity together."""
        row = self._current_run_query(self._run_with_current_company_query()).first()
        return (row[0], row[1]) if row is not None else None

    def get_run_with_company_identity(self, run_id: str) -> tuple[CompanyEnrichmentRun, uuid.UUID | None] | None:
        """Read exact run metadata and running Company identity together."""
        row = self._run_with_current_company_query().filter(CompanyEnrichmentRun.id == run_id).first()
        return (row[0], row[1]) if row is not None else None

    def get_run(self, run_id: str) -> Optional[CompanyEnrichmentRun]:
        return (
            self.db.query(CompanyEnrichmentRun)
            .filter(CompanyEnrichmentRun.id == run_id)
            .first()
        )

    def list_resumable_run_ids(self) -> list[str]:
        """Return committed runs that have not entered execution yet."""
        runs = (
            self.db.query(CompanyEnrichmentRun.id)
            .filter(
                CompanyEnrichmentRun.status == "pending",
                CompanyEnrichmentRun.started_at.is_(None),
                CompanyEnrichmentRun.completed_at.is_(None),
            )
            .order_by(CompanyEnrichmentRun.created_at.asc(), CompanyEnrichmentRun.id.asc())
            .all()
        )
        if not runs:
            return []

        run_ids = [str(run_id) for (run_id,) in runs]
        started_run_ids = {
            str(run_id)
            for (run_id,) in (
                self.db.query(CompanyEnrichmentRunItem.run_id)
                .filter(
                    CompanyEnrichmentRunItem.run_id.in_(run_ids),
                    or_(
                        CompanyEnrichmentRunItem.status != "pending",
                        CompanyEnrichmentRunItem.started_at.is_not(None),
                        CompanyEnrichmentRunItem.completed_at.is_not(None),
                    ),
                )
                .distinct()
                .all()
            )
        }
        candidate_run_ids = [run_id for run_id in run_ids if run_id not in started_run_ids]
        if not candidate_run_ids:
            return []

        item_counts = dict(
            self.db.query(
                CompanyEnrichmentRunItem.run_id,
                func.count(CompanyEnrichmentRunItem.id),
            )
            .filter(CompanyEnrichmentRunItem.run_id.in_(candidate_run_ids))
            .group_by(CompanyEnrichmentRunItem.run_id)
            .all()
        )
        # A normal pending run always freezes at least one Company. Treat rows
        # without items as corrupt data instead of turning them into a no-op run.
        return [run_id for run_id in candidate_run_ids if item_counts.get(run_id, 0) > 0]

    def claim_run(self, run_id: str) -> Optional[CompanyEnrichmentRun]:
        """Atomically claim a queued run, returning None for another owner."""
        run = (
            self.db.query(CompanyEnrichmentRun)
            .filter(CompanyEnrichmentRun.id == run_id)
            .with_for_update()
            .first()
        )
        if (
            run is None
            or run.status != "pending"
            or run.started_at is not None
            or run.completed_at is not None
        ):
            return None

        items = self.list_run_items(run_id)
        if not items or any(
            item.status != "pending"
            or item.started_at is not None
            or item.completed_at is not None
            for item in items
        ):
            return None

        timestamp = utc_now()
        run.status = "running"
        run.started_at = run.started_at or timestamp
        run.completed_at = None
        run.error_message = None
        run.current_company_name = None
        self.db.commit()
        self.db.refresh(run)
        return run

    def list_run_items(self, run_id: str) -> List[CompanyEnrichmentRunItem]:
        return (
            self.db.query(CompanyEnrichmentRunItem)
            .filter(CompanyEnrichmentRunItem.run_id == run_id)
            .order_by(
                CompanyEnrichmentRunItem.position.asc(),
                CompanyEnrichmentRunItem.id.asc(),
            )
            .all()
        )

    def list_run_items_or_none(
        self, run_id: str, *, company_ids: list[uuid.UUID] | None = None
    ) -> Optional[List[CompanyEnrichmentRunItem]]:
        """Read full or scoped items in one query, distinguishing missing runs."""
        join_condition = CompanyEnrichmentRunItem.run_id == CompanyEnrichmentRun.id
        if company_ids is not None:
            join_condition = and_(
                join_condition,
                CompanyEnrichmentRunItem.company_id.in_(set(company_ids)),
            )
        rows = (
            self.db.query(
                CompanyEnrichmentRun.id.label("run_id"),
                CompanyEnrichmentRunItem,
            )
            .select_from(CompanyEnrichmentRun)
            .outerjoin(
                CompanyEnrichmentRunItem,
                join_condition,
            )
            .filter(CompanyEnrichmentRun.id == run_id)
            .order_by(
                CompanyEnrichmentRunItem.position.asc(),
                CompanyEnrichmentRunItem.id.asc(),
            )
            .all()
        )
        if not rows:
            return None
        return [item for _, item in rows if item is not None]

    def _count_items_by_status(self, run_id: str) -> dict[str, int]:
        counts = {"pending": 0, "running": 0, "completed": 0, "failed": 0}
        rows = (
            self.db.query(
                CompanyEnrichmentRunItem.status,
                func.count(CompanyEnrichmentRunItem.id),
            )
            .filter(CompanyEnrichmentRunItem.run_id == run_id)
            .group_by(CompanyEnrichmentRunItem.status)
            .all()
        )
        for status, count in rows:
            counts[str(status)] = int(count)
        return counts

    def _resolve_latest_running_company_id(self, run_id: str):
        row = (
            self.db.query(CompanyEnrichmentRunItem.company_id)
            .filter(
                CompanyEnrichmentRunItem.run_id == run_id,
                CompanyEnrichmentRunItem.status == "running",
            )
            .order_by(
                CompanyEnrichmentRunItem.started_at.desc(),
                CompanyEnrichmentRunItem.position.desc(),
                CompanyEnrichmentRunItem.id.desc(),
            )
            .first()
        )
        return row[0] if row else None

    def _resolve_run_concurrency(self) -> int:
        try:
            return max(1, int(AIRuntimeSettingsService(self.db).get_effective_concurrency("companies") or 1))
        except Exception:
            return 1

    def _update_item_started(self, run_id: str, item_id: str, company_name: str) -> None:
        timestamp = utc_now()
        run = self.db.query(CompanyEnrichmentRun).filter(CompanyEnrichmentRun.id == run_id).one()
        item = self.db.query(CompanyEnrichmentRunItem).filter(CompanyEnrichmentRunItem.id == item_id).one()

        item.status = "running"
        item.started_at = item.started_at or timestamp
        item.completed_at = None
        item.error_message = None
        run.current_company_name = company_name
        run.error_message = None

        self.db.flush()
        counts = self._count_items_by_status(run_id)
        run.pending_items = counts["pending"]
        run.completed_items = counts["completed"]
        run.failed_items = counts["failed"]
        self.db.commit()

    def _update_item_finished(
        self,
        run_id: str,
        item_id: str,
        *,
        error_message: Optional[str],
        company_names_by_id: dict[uuid.UUID, str],
    ) -> None:
        timestamp = utc_now()
        run = self.db.query(CompanyEnrichmentRun).filter(CompanyEnrichmentRun.id == run_id).one()
        item = self.db.query(CompanyEnrichmentRunItem).filter(CompanyEnrichmentRunItem.id == item_id).one()

        if error_message is None:
            item.status = "completed"
            item.error_message = None
        else:
            item.status = "failed"
            item.error_message = error_message
        item.completed_at = timestamp

        # Clear the current label before any autoflush-triggering query so the run never
        # exposes a stale company name after the last running item has finished.
        run.current_company_name = None
        self.db.flush()
        counts = self._count_items_by_status(run_id)
        run.pending_items = counts["pending"]
        run.completed_items = counts["completed"]
        run.failed_items = counts["failed"]
        current_company_id = self._resolve_latest_running_company_id(run_id)
        run.current_company_name = company_names_by_id.get(current_company_id)
        self.db.commit()

    def create_pending_run(
        self,
        *,
        mode: str = "generate_missing",
        requested_limit: int,
        company_ids: Optional[List[str]] = None,
        web_search_enabled: bool = False,
        execution_mode: str = "interactive",
    ) -> Optional[CompanyEnrichmentRun]:
        if requested_limit < 1:
            raise ValueError("requested_limit must be positive")
        normalized_execution_mode = (
            str(execution_mode or "interactive").strip().lower() or "interactive"
        )
        if normalized_execution_mode not in {"interactive", "batch"}:
            raise ValueError(f"Unsupported execution_mode: {execution_mode}")
        if company_ids is None:
            selected_company_ids = [
                company_id
                for (company_id,) in self._eligible_company_query(mode)
                .limit(requested_limit)
                .all()
            ]
        else:
            normalized_company_ids = [uuid.UUID(str(company_id)) for company_id in company_ids]
            existing_company_ids = {
                company_id
                for (company_id,) in (
                    self.db.query(Company.id)
                    .filter(
                        Company.id.in_(normalized_company_ids),
                        Company.is_deleted.is_(False),
                    )
                    .all()
                )
            }
            selected_company_ids = [
                company_id
                for company_id in normalized_company_ids
                if company_id in existing_company_ids
            ]

        if not selected_company_ids:
            return None

        run = CompanyEnrichmentRun(
            status="pending",
            total_items=len(selected_company_ids),
            pending_items=len(selected_company_ids),
            completed_items=0,
            failed_items=0,
            web_search_enabled=bool(web_search_enabled),
            mode=mode,
            requested_limit=requested_limit,
        )
        if hasattr(CompanyEnrichmentRun, "execution_mode"):
            run.execution_mode = normalized_execution_mode
        self.db.add(run)
        self.db.flush()

        for position, company_id in enumerate(selected_company_ids):
            self.db.add(
                CompanyEnrichmentRunItem(
                    run_id=run.id,
                    company_id=company_id,
                    position=position,
                    status="pending",
                )
            )

        self.db.flush()
        return run

    def dispatch_run_to_prefect(self, run_id: str) -> str | None:
        """Trigger Canonical Employer enrichment one-way via Prefect and store flow run ID."""
        run = self.get_run(run_id)
        if run is None or run.status != "pending":
            return None
        execution_mode = getattr(run, "execution_mode", "interactive") or "interactive"
        trigger_result = self.prefect_orchestrator.trigger_company_enrichment_flow(
            run.id,
            execution_mode=execution_mode,
        )
        if trigger_result.flow_run_id and hasattr(run, "prefect_flow_run_id"):
            run.prefect_flow_run_id = trigger_result.flow_run_id
            self.db.commit()
            self.db.refresh(run)
        return trigger_result.flow_run_id

    def mark_run_failed(self, run_id: str, error_message: str) -> Optional[CompanyEnrichmentRun]:
        run = self.get_run(run_id)
        if run is None:
            return None

        items = self.list_run_items(run_id)
        timestamp = utc_now()
        completed_items = 0
        failed_items = 0
        for item in items:
            if item.status == "completed":
                completed_items += 1
                continue

            item.status = "failed"
            item.error_message = item.error_message or error_message
            item.started_at = item.started_at or timestamp
            item.completed_at = item.completed_at or timestamp
            failed_items += 1

        run.status = "failed" if completed_items == 0 else "completed_with_failures"
        run.pending_items = 0
        run.completed_items = completed_items
        run.failed_items = failed_items
        run.started_at = run.started_at or timestamp
        run.completed_at = timestamp
        run.current_company_name = None
        run.error_message = error_message
        self.db.flush()
        return run

    def _prepare_execution(self, run_id: str):
        run = self.claim_run(run_id)
        if run is None:
            existing = self.get_run(run_id)
            if existing is None:
                raise NoResultFound(f"Company Enrichment run not found: {run_id}")
            return existing, None
        items = (
            self.db.query(CompanyEnrichmentRunItem)
            .filter_by(run_id=run_id)
            .order_by(
                CompanyEnrichmentRunItem.position.asc(),
                CompanyEnrichmentRunItem.id.asc(),
            )
            .all()
        )

        company_ids = [item.company_id for item in items]
        companies_by_id = {
            company.id: company
            for company in (
                self.db.query(Company)
                .filter(
                    Company.id.in_(company_ids),
                    Company.is_deleted.is_(False),
                )
                .all()
            )
        }
        company_names_by_id = {
            company_id: company.name
            for company_id, company in companies_by_id.items()
        }
        company_snapshots_by_id = {
            company_id: SimpleNamespace(
                id=company.id,
                name=company.name,
                industry=company.industry,
                location=company.location,
                website=company.website,
                ai_description=company.ai_description,
            )
            for company_id, company in companies_by_id.items()
        }

        context = SimpleNamespace(
            items=[SimpleNamespace(id=item.id, company_id=item.company_id) for item in items],
            companies=company_snapshots_by_id,
            names=company_names_by_id,
            force=run.mode == "regenerate_existing",
            web_search_enabled=bool(run.web_search_enabled),
            concurrency=min(self._resolve_run_concurrency(), len(items) or 1),
        )
        return run, context

    async def execute_run(self, run_id: str, enrichment_service=None) -> CompanyEnrichmentRun:
        import inspect
        from app.search.meilisearch_service import BatchedMeilisearchSyncBuffer
        from app.services.company_enrichment_service import CompanyEnrichmentService

        # All workers share this run Session, but never a database phase.
        session_lock = asyncio.Lock()

        async def db_step(operation, *args, **kwargs):
            async with session_lock:
                return await run_sync_step(operation, *args, **kwargs)

        existing, context = await db_step(self._prepare_execution, run_id)
        if context is None:
            return existing
        item_queue = asyncio.Queue()
        for item in context.items:
            item_queue.put_nowait(item)

        sync_buffer = BatchedMeilisearchSyncBuffer(batch_size=50)
        try:
            service = enrichment_service or await run_in_threadpool(CompanyEnrichmentService)
            supports_buffer_on_id = False
            if hasattr(service, "enrich_company_id"):
                try:
                    sig = inspect.signature(service.enrich_company_id)
                    supports_buffer_on_id = "meilisearch_sync_buffer" in sig.parameters
                except (TypeError, ValueError):
                    supports_buffer_on_id = False

            async def worker() -> None:
                while True:
                    try:
                        item = item_queue.get_nowait()
                    except asyncio.QueueEmpty:
                        return

                    error_message = None
                    company = context.companies.get(item.company_id)
                    try:
                        if company is None:
                            raise NoResultFound(f"Company not found for enrichment run item {item.id}")
                        await db_step(
                            self._update_item_started,
                            run_id,
                            item.id,
                            context.names[item.company_id],
                        )
                        if hasattr(service, "enrich_company_id"):
                            if supports_buffer_on_id:
                                await service.enrich_company_id(
                                    item.company_id,
                                    force=context.force,
                                    web_search_enabled=context.web_search_enabled,
                                    meilisearch_sync_buffer=sync_buffer,
                                )
                            else:
                                await service.enrich_company_id(
                                    item.company_id,
                                    force=context.force,
                                    web_search_enabled=context.web_search_enabled,
                                )
                        else:
                            # Compatibility services receive the shared Session.
                            # Own it until their entire call has completed.
                            async with session_lock:
                                await service.enrich_company_description(
                                    company,
                                    self.db,
                                    force=context.force,
                                    web_search_enabled=context.web_search_enabled,
                                )
                    except asyncio.CancelledError:
                        item_queue.task_done()
                        raise
                    except Exception as exc:
                        error_message = safe_llm_error_message(exc)
                    try:
                        await db_step(
                            self._update_item_finished,
                            run_id,
                            item.id,
                            error_message=error_message,
                            company_names_by_id=context.names,
                        )
                    finally:
                        item_queue.task_done()

            workers = [asyncio.create_task(worker()) for _ in range(context.concurrency)]
            try:
                await asyncio.gather(*workers)
            except BaseException:
                for task in workers:
                    task.cancel()
                # gather does not drain siblings after the first exception.
                # Drain before any caller rollback or Session teardown.
                await await_owned(asyncio.gather(*workers, return_exceptions=True))
                raise
            finally:
                await run_sync_step(sync_buffer.flush)
        except Exception as exc:
            error_message = safe_llm_error_message(exc)

            def _fail_and_commit():
                failed = self.mark_run_failed(run_id, error_message)
                self.db.commit()
                if failed is not None:
                    self.db.refresh(failed)
                return failed

            failed_run = await db_step(_fail_and_commit)
            if failed_run is None:
                raise NoResultFound(f"Company Enrichment run not found: {run_id}")
            return failed_run

        return await db_step(self._finalize_execution, run_id)

    def _finalize_execution(self, run_id: str):
        self.db.expire_all()
        run = self.db.query(CompanyEnrichmentRun).filter(CompanyEnrichmentRun.id == run_id).one()
        counts = self._count_items_by_status(run_id)
        first_failed_item = (
            self.db.query(CompanyEnrichmentRunItem)
            .filter(
                CompanyEnrichmentRunItem.run_id == run_id,
                CompanyEnrichmentRunItem.status == "failed",
            )
            .order_by(
                CompanyEnrichmentRunItem.position.asc(),
                CompanyEnrichmentRunItem.id.asc(),
            )
            .first()
        )
        first_error_message = first_failed_item.error_message if first_failed_item is not None else None

        run.pending_items = counts["pending"]
        run.completed_items = counts["completed"]
        run.failed_items = counts["failed"]
        run.current_company_name = None
        run.completed_at = utc_now()
        if run.failed_items == 0:
            run.status = "completed"
            run.error_message = None
        elif run.completed_items == 0:
            run.status = "failed"
            run.error_message = first_error_message
        else:
            run.status = "completed_with_failures"
            run.error_message = (
                f"{run.failed_items} item(s) failed. First error: {first_error_message}"
                if first_error_message
                else f"{run.failed_items} item(s) failed"
            )
        self.db.commit()
        self.db.refresh(run)
        return run

    def create_retry_run_from_failed_items(
        self,
        run_id: str,
    ) -> Optional[CompanyEnrichmentRun]:
        original = self.get_run(run_id)
        if original is None:
            return None
        failed_ids = [
            str(item.company_id)
            for item in self.list_run_items(run_id)
            if item.status == "failed"
        ]
        if not failed_ids:
            raise ValueError(f"Run {run_id} has no failed items to retry")
        return self.create_pending_run(
            mode=original.mode,
            requested_limit=original.requested_limit,
            company_ids=failed_ids,
            web_search_enabled=bool(original.web_search_enabled),
            execution_mode=getattr(original, "execution_mode", "interactive")
            or "interactive",
        )
