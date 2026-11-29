from __future__ import annotations

from collections.abc import Callable
from datetime import datetime

from sqlalchemy.orm import Session

from app.crawl_control.automation_review_contracts import (
    AutomationDetailPreviewV1,
    AutomationReviewRequestV1,
    AutomationReviewV1,
    AutomationScheduleSummaryV1,
)
from app.crawl_control.automation_service import AutomationService
from app.crawl_control.contracts import CrawlScopeErrorPayloadV1
from app.crawl_control.detail_runtime import DetailBacklogSnapshotBuilder
from app.crawl_control.dispatch_plan_contracts import (
    DispatchPlanContentV1,
    DispatchPlanReadinessV1,
)
from app.crawl_control.scope_service import CrawlScopeService
from app.crawl_modes import (
    SUPPORTED_CRAWL_MODES_BY_SOURCE,
    get_supported_crawl_modes,
)
from app.source_classifications.domain import payload_fingerprint
from app.utils.time import utc_now
from app.workflows.schedule_sync import (
    compute_next_run_at,
    validate_cron_expression,
)


_PRESET_SUMMARIES = {
    "0 * * * *": "Every hour",
    "0 2 * * *": "Daily at 02:00",
    "0 4 * * *": "Daily at 04:00",
    "0 9 * * 1-5": "Weekdays at 09:00",
    "0 9 * * 1": "Mondays at 09:00",
}


def _ensure_runtime_ready(*, crawl_mode: str, source_site: str) -> None:
    from app.workflows.prefect_runtime import (
        ensure_headed_crawl_worker_available,
    )

    ensure_headed_crawl_worker_available(
        crawl_mode=crawl_mode,
        source_site=source_site,
    )


class AutomationReviewService:
    """Build one read-only, fingerprinted Automation review projection."""

    def __init__(
        self,
        db: Session,
        *,
        scope_service: CrawlScopeService | None = None,
        automation_service: AutomationService | None = None,
        detail_backlog_builder: DetailBacklogSnapshotBuilder | None = None,
        runtime_readiness_check: Callable[..., None] = _ensure_runtime_ready,
        clock: Callable[[], datetime] = utc_now,
    ) -> None:
        self.db = db
        self.scope_service = scope_service or CrawlScopeService(db)
        self.automation_service = automation_service or AutomationService(db)
        self.detail_backlog_builder = (
            detail_backlog_builder or DetailBacklogSnapshotBuilder()
        )
        self.runtime_readiness_check = runtime_readiness_check
        self.clock = clock

    def review(self, request: AutomationReviewRequestV1) -> AutomationReviewV1:
        configuration = request.configuration
        before = None
        if request.automation_id is not None:
            before = self.automation_service.get(request.automation_id)

        validate_cron_expression(
            configuration.cron_expression,
            configuration.timezone,
        )
        scope_preview = self.scope_service.preview(
            configuration.scope,
            listing_settings=configuration.listing_settings,
            enforce_listing_workload=False,
        )
        now = self.clock()
        readiness = self._readiness(configuration, now=now)
        warnings: list[CrawlScopeErrorPayloadV1] = []
        detail_preview = None

        if (
            scope_preview.listing_workload is not None
            and not scope_preview.listing_workload.dispatchable
        ):
            workload = scope_preview.listing_workload
            readiness = DispatchPlanReadinessV1(
                status="blocked",
                checked_at=now,
                blocking_errors=(
                    *readiness.blocking_errors,
                    CrawlScopeErrorPayloadV1(
                        code="WORKLOAD_CAP_EXCEEDED",
                        message=(
                            "Listing workload exceeds its reviewed aggregate cap; "
                            "update Page Depth or Run Page Cap before dispatch"
                        ),
                        context={
                            "estimated_max_pages": workload.estimated_max_pages,
                            "run_page_cap": workload.run_page_cap,
                            "system_run_page_cap": workload.system_run_page_cap,
                        },
                    ),
                ),
                capabilities=readiness.capabilities,
            )

        if configuration.detail_settings is not None:
            content = DispatchPlanContentV1(
                source_site=configuration.scope.source_site,
                crawl_phase="detail",
                trigger_kind="one_off",
                authored_scope=configuration.scope,
                resolved_scope=scope_preview.resolved_scope,
                detail_settings=configuration.detail_settings,
            )
            counts = self.detail_backlog_builder.preview(
                self.db,
                content=content,
                eligible_at_or_before=now,
            )
            limit = configuration.detail_settings.limit
            detail_preview = AutomationDetailPreviewV1(
                backlog_scope=configuration.detail_settings.backlog_scope,
                eligible_now_count=counts.eligible_target_count,
                selected_now_count=counts.selected_target_count,
                limit_kind=limit.kind,
                detail_run_cap=(
                    limit.detail_run_cap
                    if limit.kind == "stop_after"
                    else counts.absolute_safety_cap
                ),
                absolute_safety_cap=counts.absolute_safety_cap,
            )
            if counts.eligible_target_count == 0:
                warnings.append(
                    CrawlScopeErrorPayloadV1(
                        code="DETAIL_BACKLOG_EMPTY_NOW",
                        message=(
                            "No detail targets are eligible now; a future scheduled "
                            "run will take its own snapshot"
                        ),
                        context={"source_site": configuration.scope.source_site},
                    )
                )
            if counts.selected_target_count > counts.absolute_safety_cap:
                readiness = DispatchPlanReadinessV1(
                    status="blocked",
                    checked_at=now,
                    blocking_errors=(
                        *readiness.blocking_errors,
                        CrawlScopeErrorPayloadV1(
                            code="BACKLOG_SAFETY_CAP_EXCEEDED",
                            message="Current detail preview exceeds the absolute safety cap",
                            context={
                                "selected_target_count": counts.selected_target_count,
                                "absolute_safety_cap": counts.absolute_safety_cap,
                            },
                        ),
                    ),
                    capabilities=readiness.capabilities,
                )

        schedule = self._schedule_summary(configuration, now=now)
        fingerprint = self._fingerprint(
            request=request,
            resolved_scope=scope_preview.resolved_scope,
            listing_workload=scope_preview.listing_workload,
            detail_preview=detail_preview,
            readiness=readiness,
            warnings=tuple(warnings),
            schedule=schedule,
        )
        return AutomationReviewV1(
            input_fingerprint=fingerprint,
            automation_id=request.automation_id,
            authored_scope=configuration.scope,
            resolved_scope=scope_preview.resolved_scope,
            listing_workload=scope_preview.listing_workload,
            detail_preview=detail_preview,
            schedule_summary=schedule,
            readiness=readiness,
            warnings=tuple(warnings),
            before=before,
        )

    def _readiness(self, configuration, *, now: datetime) -> DispatchPlanReadinessV1:
        settings = configuration.listing_settings or configuration.detail_settings
        assert settings is not None
        blocking_errors = []
        capabilities = {
            "crawl_mode": settings.crawl_mode,
            "runtime_ready": True,
        }
        source_site = configuration.scope.source_site
        supported_modes = SUPPORTED_CRAWL_MODES_BY_SOURCE.get(
            source_site,
            get_supported_crawl_modes(source_site),
        )
        if settings.crawl_mode not in supported_modes:
            capabilities["runtime_ready"] = False
            blocking_errors.append(
                CrawlScopeErrorPayloadV1(
                    code="UNSUPPORTED_CRAWL_MODE",
                    message="Crawl mode is not supported by this source",
                    context={
                        "source_site": source_site,
                        "crawl_mode": settings.crawl_mode,
                        "supported_crawl_modes": ",".join(supported_modes),
                    },
                )
            )
        else:
            try:
                self.runtime_readiness_check(
                    crawl_mode=settings.crawl_mode,
                    source_site=source_site,
                )
            except Exception as exc:
                from app.workflows.prefect_runtime import (
                    HeadedCrawlWorkerUnavailableError,
                )

                if not isinstance(exc, HeadedCrawlWorkerUnavailableError):
                    raise
                capabilities["runtime_ready"] = False
                blocking_errors.append(
                    CrawlScopeErrorPayloadV1(
                        code="HEADED_WORKER_UNAVAILABLE",
                        message=str(exc),
                        context={"source_site": source_site},
                    )
                )
        return DispatchPlanReadinessV1(
            status="blocked" if blocking_errors else "ready",
            checked_at=now,
            blocking_errors=tuple(blocking_errors),
            capabilities=capabilities,
        )

    @staticmethod
    def _schedule_summary(configuration, *, now) -> AutomationScheduleSummaryV1:
        next_run = compute_next_run_at(
            configuration.cron_expression,
            configuration.timezone,
            now=now,
        )
        summary = _PRESET_SUMMARIES.get(
            configuration.cron_expression,
            f"Custom schedule ({configuration.cron_expression})",
        )
        return AutomationScheduleSummaryV1(
            cron_expression=configuration.cron_expression,
            timezone=configuration.timezone,
            human_summary=f"{summary} · {configuration.timezone}",
            next_run_at=next_run,
        )

    @staticmethod
    def _fingerprint(
        *,
        request,
        resolved_scope,
        listing_workload,
        detail_preview,
        readiness,
        warnings,
        schedule,
    ) -> str:
        readiness_payload = readiness.model_dump(mode="json")
        readiness_payload.pop("checked_at", None)
        return payload_fingerprint(
            {
                "configuration": request.configuration.model_dump(mode="json"),
                "automation_id": (
                    str(request.automation_id) if request.automation_id else None
                ),
                "resolved_scope_fingerprint": resolved_scope.fingerprint,
                "listing_workload": (
                    listing_workload.model_dump(mode="json")
                    if listing_workload is not None
                    else None
                ),
                "detail_preview": (
                    detail_preview.model_dump(mode="json")
                    if detail_preview is not None
                    else None
                ),
                "readiness": readiness_payload,
                "warnings": [item.model_dump(mode="json") for item in warnings],
                "schedule": {
                    "cron_expression": schedule.cron_expression,
                    "timezone": schedule.timezone,
                    "human_summary": schedule.human_summary,
                },
            }
        )
