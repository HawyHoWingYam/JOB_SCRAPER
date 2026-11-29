from __future__ import annotations

from typing import Any

from app.config import settings
from app.repositories.crawl_job_repository import CrawlJobRepository
from app.services.crawl_snapshots.snapshot_metrics import (
    ACTIONABLE_CRAWL_JOB_STATUSES,
    ACTIVE_CRAWL_JOB_STATUSES,
    ACTIVE_WORK_EVENT_TYPES,
    ACTIVITY_INTERVAL_EVENT_TYPES,
    BACKLOG_VISIBLE_WINDOW,
    DETAIL_PROGRESS_EVENT_TYPES,
    INACTIVE_WORK_EVENT_TYPES,
    ISSUE_MESSAGE_EVENT_TYPES,
    PROGRESS_CONTEXT_EVENT_TYPES,
    RECENT_TERMINAL_WINDOW,
    RECOVERY_OUTCOME_EVENT_TYPES,
    TERMINAL_CRAWL_JOB_STATUSES,
    TERMINAL_WORK_EVENT_TYPES,
    _calculate_active_elapsed_seconds,
    _elapsed_seconds,
    _fallback_elapsed_seconds,
    _latest_event_of_type,
    _latest_event_of_types,
    _max_count,
    _normalize_source_job_id,
    _normalize_source_job_ids,
    _optional_text,
    _phase_elapsed_seconds,
    _project_distinct_detail_progress,
    _project_recovery_attempt,
    _string_values,
    _to_int,
    extract_snapshot_metrics,
)
from app.services.crawl_snapshots.snapshot_presenter import (
    _derive_issue_metadata,
    _derive_metric_scope,
    _derive_operator_state,
    _derive_progress_phase,
    _derive_progress_status,
    _event_manual_action,
    _extract_issue_code,
    _extract_issue_stage,
    _extract_issue_text,
    _is_snapshot_backlog,
    _resolve_category_label,
    _resolve_category_lookup,
    is_snapshot_active,
    is_snapshot_backlog_visible,
)
from app.services.crawl_snapshots.snapshot_presenter import (
    build_crawl_task_snapshot as _presenter_build_crawl_task_snapshot,
)
from app.services.crawl_snapshots.snapshot_presenter import (
    collect_progress_payload as _presenter_collect_progress_payload,
)

__all__ = [
    "ACTIONABLE_CRAWL_JOB_STATUSES",
    "ACTIVE_CRAWL_JOB_STATUSES",
    "ACTIVE_WORK_EVENT_TYPES",
    "ACTIVITY_INTERVAL_EVENT_TYPES",
    "BACKLOG_VISIBLE_WINDOW",
    "DETAIL_PROGRESS_EVENT_TYPES",
    "INACTIVE_WORK_EVENT_TYPES",
    "ISSUE_MESSAGE_EVENT_TYPES",
    "PROGRESS_CONTEXT_EVENT_TYPES",
    "RECENT_TERMINAL_WINDOW",
    "RECOVERY_OUTCOME_EVENT_TYPES",
    "TERMINAL_CRAWL_JOB_STATUSES",
    "TERMINAL_WORK_EVENT_TYPES",
    "_calculate_active_elapsed_seconds",
    "_derive_issue_metadata",
    "_derive_metric_scope",
    "_derive_operator_state",
    "_derive_progress_phase",
    "_derive_progress_status",
    "_elapsed_seconds",
    "_event_manual_action",
    "_extract_issue_code",
    "_extract_issue_stage",
    "_extract_issue_text",
    "_fallback_elapsed_seconds",
    "_is_snapshot_backlog",
    "_latest_event_of_type",
    "_latest_event_of_types",
    "_max_count",
    "_normalize_source_job_id",
    "_normalize_source_job_ids",
    "_optional_text",
    "_phase_elapsed_seconds",
    "_project_distinct_detail_progress",
    "_project_recovery_attempt",
    "_resolve_category_label",
    "_resolve_category_lookup",
    "_string_values",
    "_to_int",
    "build_crawl_task_snapshot",
    "collect_progress_payload",
    "extract_snapshot_metrics",
    "is_snapshot_active",
    "is_snapshot_backlog_visible",
    "settings",
]


def build_crawl_task_snapshot(
    crawl_job,
    latest_event,
    *,
    now,
    events: list[Any] | None = None,
    category_lookup_cache: dict[str, dict[str, str]] | None = None,
) -> dict[str, Any]:
    return _presenter_build_crawl_task_snapshot(
        crawl_job,
        latest_event,
        now=now,
        events=events,
        category_lookup_cache=category_lookup_cache,
        settings_obj=settings,
    )


def collect_progress_payload(
    *,
    repository: CrawlJobRepository | None = None,
) -> dict[str, Any]:
    return _presenter_collect_progress_payload(
        repository=repository,
        snapshot_builder=build_crawl_task_snapshot,
    )
