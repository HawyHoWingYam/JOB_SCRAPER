from __future__ import annotations

from typing import Any

from app.crawl_control.detail_runtime import (
    DetailRuntimePlan,
    build_detail_runtime_plan,
)
from app.crawl_control.dispatch_plan_service import DispatchPlanService
from app.repositories.crawl_job_listing_repository import CrawlJobListingRepository
from app.repositories.crawl_job_repository import (
    _UNSET as CRAWL_JOB_REPOSITORY_UNSET,
)
from app.repositories.crawl_job_repository import (
    CrawlJobRepository,
)
from app.utils.time import utc_now

_UNSET = CRAWL_JOB_REPOSITORY_UNSET


def runtime_plan_status_counts(
    crawl_job_listing_repository: CrawlJobListingRepository,
    db,
    *,
    detail_runtime_plan: DetailRuntimePlan,
    detail_crawl_job_id,
) -> dict[str, int]:
    authoritative_ids = tuple(
        target.listing_ids[0] for target in detail_runtime_plan.targets
    )
    rows_by_id = {
        row.id: row
        for row in crawl_job_listing_repository.list_by_ids(
            db,
            listing_ids=authoritative_ids,
        )
    }
    current_owner = str(detail_crawl_job_id)
    counts = {
        "completed": 0,
        "failed": 0,
        "manual_action_required": 0,
        "terminal_unavailable": 0,
        "identity_conflict": 0,
        "remaining": 0,
    }
    for listing_id in authoritative_ids:
        row = rows_by_id.get(listing_id)
        if row is None:
            continue
        status = str(row.detail_status)
        owner = (
            str(row.last_detail_crawl_job_id)
            if row.last_detail_crawl_job_id is not None
            else None
        )
        if status in {"pending", "running", "manual_action_required"} or status == "failed" and owner != current_owner:
            counts["remaining"] += 1
        if owner == current_owner and status in counts and status != "remaining":
            counts[status] += 1
    return counts


def count_runtime_plan_remaining(
    crawl_job_listing_repository: CrawlJobListingRepository,
    db,
    *,
    detail_runtime_plan: DetailRuntimePlan,
    detail_crawl_job_id,
) -> int:
    return runtime_plan_status_counts(
        crawl_job_listing_repository,
        db,
        detail_runtime_plan=detail_runtime_plan,
        detail_crawl_job_id=detail_crawl_job_id,
    )["remaining"]


def count_live_future_eligible(
    crawl_job_listing_repository: CrawlJobListingRepository,
    db,
    *,
    detail_runtime_plan: DetailRuntimePlan,
) -> int:
    detail_scope = None
    source_listing_crawl_job_id = None
    if detail_runtime_plan.backlog_scope_kind == "source_backlog":
        if detail_runtime_plan.source_site == "offertoday":
            detail_scope = "global"
    elif detail_runtime_plan.backlog_scope_kind == "listing_batch":
        source_listing_crawl_job_id = detail_runtime_plan.source_listing_crawl_job_id
        if detail_runtime_plan.source_site == "offertoday":
            detail_scope = "listing_batch"
    rows = crawl_job_listing_repository.list_detail_candidates(
        db,
        source_site=detail_runtime_plan.source_site,
        source_listing_crawl_job_id=source_listing_crawl_job_id,
        detail_scope=detail_scope,
        category_ids=detail_runtime_plan.classification_ids,
        statuses=None,
        limit=None,
    )
    frozen_source_job_ids = {
        target.source_job_id for target in detail_runtime_plan.targets
    }
    return len(
        {
            str(row.source_job_id).strip()
            for row in rows
            if str(row.source_job_id).strip()
            and str(row.source_job_id).strip() not in frozen_source_job_ids
        }
    )


class CrawlProgressReporter:
    """Persists crawl lifecycle events and synchronizes listing/detail run metrics."""

    def __init__(
        self,
        session_factory,
        *,
        crawl_job_repository: CrawlJobRepository,
        crawl_job_listing_repository: CrawlJobListingRepository,
    ) -> None:
        self.session_factory = session_factory
        self.crawl_job_repository = crawl_job_repository
        self.crawl_job_listing_repository = crawl_job_listing_repository

    def write_progress_event(
        self,
        *,
        crawl_job_id,
        event_type: str,
        payload: dict[str, Any],
        emitted_by: str,
    ) -> None:
        db = self.session_factory()
        try:
            self.crawl_job_repository.append_event(
                db,
                crawl_job_id=crawl_job_id,
                event_type=event_type,
                payload=dict(payload or {}),
                emitted_by=emitted_by,
                auto_commit=True,
            )
        finally:
            db.close()

    def merge_metrics(
        self,
        *,
        crawl_job_id,
        metrics_patch: dict[str, Any],
    ) -> None:
        db = self.session_factory()
        try:
            self.crawl_job_repository.merge_metrics(
                db,
                crawl_job_id=crawl_job_id,
                metrics_patch=dict(metrics_patch or {}),
                auto_commit=False,
            )
            db.commit()
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    def mark_started(
        self,
        *,
        crawl_job_id,
        source_site: str,
        payload: dict[str, Any] | None = None,
        metrics: dict[str, Any] | None = None,
        emitted_by: str | None = None,
    ) -> None:
        self.record_runtime_event(
            crawl_job_id=crawl_job_id,
            status="running",
            event_type="crawl.started",
            payload={
                "source_site": str(source_site).strip().lower(),
                **dict(payload or {}),
            },
            emitted_by=emitted_by or f"{source_site}-crawl",
            started_at=utc_now(),
            completed_at=None,
            error_message=None,
            metrics=metrics or {},
        )

    def mark_completed(
        self,
        *,
        crawl_job_id,
        source_site: str,
        payload: dict[str, Any] | None = None,
        metrics: dict[str, Any] | None = None,
        emitted_by: str | None = None,
        error_message: str | None = None,
    ) -> None:
        self.record_runtime_event(
            crawl_job_id=crawl_job_id,
            status="completed",
            event_type="crawl.completed",
            payload=dict(payload or {}),
            emitted_by=emitted_by or f"{source_site}-crawl",
            completed_at=utc_now(),
            error_message=error_message,
            metrics=metrics or {},
        )

    def mark_failed(
        self,
        *,
        crawl_job_id,
        source_site: str,
        error_message: str,
        payload: dict[str, Any] | None = None,
        metrics: dict[str, Any] | None = None,
        emitted_by: str | None = None,
    ) -> None:
        failure_payload = dict(payload or {})
        failure_payload.setdefault("error", error_message)
        self.record_runtime_event(
            crawl_job_id=crawl_job_id,
            status="failed",
            event_type="crawl.failed",
            payload=failure_payload,
            emitted_by=emitted_by or f"{source_site}-crawl",
            completed_at=utc_now(),
            error_message=error_message,
            metrics=metrics or {},
        )

    def mark_manual_action_required(
        self,
        *,
        crawl_job_id,
        source_site: str,
        request_payload: dict[str, Any],
        payload: dict[str, Any],
        error_message: str,
    ) -> None:
        self.record_runtime_event(
            crawl_job_id=crawl_job_id,
            status="manual_action_required",
            event_type="crawl.manual_action_required",
            payload={
                "source_site": str(source_site).strip().lower(),
                "request_payload": dict(request_payload or {}),
                "manual_action": dict(payload or {}),
                "error": error_message,
            },
            emitted_by=f"{source_site}-crawl",
            completed_at=utc_now(),
            error_message=error_message,
        )

    def record_runtime_event(
        self,
        *,
        crawl_job_id,
        status: str,
        event_type: str,
        payload: dict[str, Any],
        emitted_by: str,
        started_at=_UNSET,
        completed_at=_UNSET,
        error_message=_UNSET,
        metrics: dict[str, Any] | None = None,
    ) -> None:
        db = self.session_factory()
        try:
            self.crawl_job_repository.record_runtime_event(
                db,
                crawl_job_id=crawl_job_id,
                status=status,
                event_type=event_type,
                payload=dict(payload or {}),
                emitted_by=emitted_by,
                started_at=started_at,
                completed_at=completed_at,
                error_message=error_message,
                metrics=metrics,
                auto_commit=True,
            )
        finally:
            db.close()

    def record_detail_persisted(
        self,
        db,
        *,
        detail_crawl_job_id,
        source_job_id: str,
        encrypted_job_id: str,
        encrypted_job_id_source: str,
        listing_ids,
        published_job_id,
        response_identity_hash: str,
    ):
        return self.crawl_job_repository.append_event(
            db,
            crawl_job_id=detail_crawl_job_id,
            event_type="crawl.detail_persisted",
            payload={
                "detail_crawl_job_id": str(detail_crawl_job_id),
                "source_job_id": str(source_job_id),
                "encrypted_job_id": str(encrypted_job_id),
                "encrypted_job_id_source": str(encrypted_job_id_source),
                "listing_ids": [str(listing_id) for listing_id in listing_ids],
                "published_job_id": str(published_job_id),
                "response_identity_hash": str(response_identity_hash),
            },
            emitted_by="offertoday-detail-pipeline",
            auto_commit=False,
        )

    def sync_detail_transition_metrics(self, db, *, listing, detail_crawl_job_id) -> None:
        self.sync_detail_group_transition_metrics(
            db,
            listings=(listing,),
            detail_crawl_job_id=detail_crawl_job_id,
        )

    def sync_detail_group_transition_metrics(
        self,
        db,
        *,
        listings,
        detail_crawl_job_id,
    ) -> None:
        normalized_listings = tuple(listings)
        listing_batches = {
            (listing.crawl_job_id, listing.source_site)
            for listing in normalized_listings
        }
        for crawl_job_id, source_site in listing_batches:
            self.sync_listing_metrics(
                db,
                crawl_job_id=crawl_job_id,
                source_site=source_site,
                skipped_existing_delta=0,
            )
        for source_site in {listing.source_site for listing in normalized_listings}:
            self.sync_detail_run_metrics(
                db,
                detail_crawl_job_id=detail_crawl_job_id,
                source_site=source_site,
            )

    def sync_listing_metrics(
        self,
        db,
        *,
        crawl_job_id,
        source_site: str,
        skipped_existing_delta: int,
        raw_job_ids_delta: int = 0,
    ) -> None:
        counts = self.crawl_job_listing_repository.count_detail_statuses(
            db,
            source_site=source_site,
            source_listing_crawl_job_id=crawl_job_id,
        )
        listings_staged = sum(int(value or 0) for value in counts.values())
        crawl_job = self.crawl_job_repository.get_crawl_job_by_id(db, crawl_job_id)
        existing_metrics = dict(getattr(crawl_job, "metrics", None) or {})
        skipped_existing_total = int(existing_metrics.get("jobs_skipped_existing") or 0) + int(
            skipped_existing_delta or 0
        )
        raw_job_ids_total = int(existing_metrics.get("raw_job_ids_collected") or 0) + int(
            raw_job_ids_delta or 0
        )
        metrics_patch: dict[str, Any] = {
            "listings_staged": listings_staged,
            "detail_pending": int(counts.get("pending", 0)),
            "detail_running": int(counts.get("running", 0)),
            "detail_completed": int(counts.get("completed", 0)),
            "detail_failed": int(counts.get("failed", 0)),
            "detail_manual_action_required": int(counts.get("manual_action_required", 0)),
            "detail_terminal_unavailable": int(counts.get("terminal_unavailable", 0)),
            "detail_identity_conflict": int(counts.get("identity_conflict", 0)),
            "jobs_skipped_existing": skipped_existing_total,
        }
        if raw_job_ids_delta or "raw_job_ids_collected" in existing_metrics:
            metrics_patch["raw_job_ids_collected"] = raw_job_ids_total
        self.crawl_job_repository.merge_metrics(
            db,
            crawl_job_id=crawl_job_id,
            metrics_patch=metrics_patch,
            auto_commit=False,
        )

    def sync_detail_run_metrics(
        self,
        db,
        *,
        detail_crawl_job_id,
        source_site: str,
        selected_rows: int | None = None,
        skipped_existing_rows: int | None = None,
        target_rows: int | None = None,
        distinct_selected_ids: int | None = None,
        reconciled_rows: int | None = None,
        duplicate_rows: int | None = None,
        snapshot_target_count: int | None = None,
        snapshot_remaining_target_count: int | None = None,
        live_future_eligible_target_count: int | None = None,
        snapshot_cutoff_at: str | None = None,
    ) -> None:
        snapshot_status_counts: dict[str, int] | None = None
        snapshot_run_cap: int | None = None
        get_crawl_job = getattr(
            self.crawl_job_repository,
            "get_crawl_job_by_id",
            None,
        )
        crawl_job = (
            get_crawl_job(db, detail_crawl_job_id)
            if callable(get_crawl_job)
            else None
        )
        if (
            crawl_job is not None
            and getattr(crawl_job, "dispatch_plan_id", None) is not None
        ):
            authority = DispatchPlanService(db).load_execution_authority(crawl_job.id)
            assert authority is not None
            runtime_plan = build_detail_runtime_plan(
                authority,
                expected_source_site=source_site,
            )
            snapshot_run_cap = runtime_plan.complete_run_cap
            if snapshot_target_count is None:
                snapshot_target_count = runtime_plan.selected_target_count
            snapshot_status_counts = runtime_plan_status_counts(
                self.crawl_job_listing_repository,
                db,
                detail_runtime_plan=runtime_plan,
                detail_crawl_job_id=detail_crawl_job_id,
            )
            if snapshot_remaining_target_count is None:
                snapshot_remaining_target_count = snapshot_status_counts["remaining"]
            if live_future_eligible_target_count is None:
                live_future_eligible_target_count = count_live_future_eligible(
                    self.crawl_job_listing_repository,
                    db,
                    detail_runtime_plan=runtime_plan,
                )
            if snapshot_cutoff_at is None:
                snapshot_cutoff_at = runtime_plan.snapshot_cutoff_at.isoformat()
        run_counts = self.crawl_job_listing_repository.count_detail_statuses_for_detail_crawl_job(
            db,
            detail_crawl_job_id=detail_crawl_job_id,
            source_site=source_site,
        )
        metrics_patch: dict[str, Any] = {
            "detail_run_completed": int(run_counts.get("completed", 0)),
            "detail_run_failed": int(run_counts.get("failed", 0)),
            "detail_run_manual_action_required": int(run_counts.get("manual_action_required", 0)),
            "detail_run_terminal_unavailable": int(run_counts.get("terminal_unavailable", 0)),
            "detail_run_identity_conflict": int(run_counts.get("identity_conflict", 0)),
        }
        if selected_rows is not None:
            metrics_patch["detail_selected_rows"] = int(selected_rows)
        if skipped_existing_rows is not None:
            metrics_patch["detail_skipped_existing_rows"] = int(skipped_existing_rows)
        if target_rows is not None:
            metrics_patch["detail_target_rows"] = int(target_rows)
        if distinct_selected_ids is not None:
            metrics_patch["detail_distinct_selected_ids"] = int(distinct_selected_ids)
        if reconciled_rows is not None:
            metrics_patch["detail_reconciled_rows"] = int(reconciled_rows)
        if duplicate_rows is not None:
            metrics_patch["detail_duplicate_rows"] = int(duplicate_rows)
        if snapshot_target_count is not None:
            metrics_patch["detail_snapshot_target_count"] = int(snapshot_target_count)
        if snapshot_remaining_target_count is not None:
            metrics_patch["detail_snapshot_remaining_count"] = int(
                snapshot_remaining_target_count
            )
        if live_future_eligible_target_count is not None:
            metrics_patch["detail_live_future_eligible_count"] = int(
                live_future_eligible_target_count
            )
        if snapshot_cutoff_at is not None:
            metrics_patch["detail_snapshot_cutoff_at"] = snapshot_cutoff_at
        if snapshot_status_counts is not None:
            metrics_patch.update(
                {
                    "detail_snapshot_fetched_count": snapshot_status_counts["completed"],
                    "detail_snapshot_failed_count": snapshot_status_counts["failed"],
                    "detail_snapshot_manual_action_count": snapshot_status_counts[
                        "manual_action_required"
                    ],
                    "detail_snapshot_unavailable_count": snapshot_status_counts[
                        "terminal_unavailable"
                    ],
                    "detail_snapshot_identity_conflict_count": snapshot_status_counts[
                        "identity_conflict"
                    ],
                }
            )
        if snapshot_run_cap is not None:
            metrics_patch["detail_run_cap"] = snapshot_run_cap
        self.crawl_job_repository.merge_metrics(
            db,
            crawl_job_id=detail_crawl_job_id,
            metrics_patch=metrics_patch,
            auto_commit=False,
        )
