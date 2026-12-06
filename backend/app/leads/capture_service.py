"""Domain service for Social Hiring Posts capture watchlists, daily safety budgets, and run execution."""

from __future__ import annotations

from collections.abc import Callable, Sequence
from datetime import UTC, datetime
import logging
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.ai.gateway import safe_llm_error_message
from app.leads.cdp_provider import (
    CaptureExecutionStats,
    LinkedInCdpBrowserPostsProvider,
    LinkedInSocialAuthRequiredError,
    LinkedInSocialBrowserUnavailableError,
    LinkedInSocialRateLimitedError,
)
from app.leads.discovery import build_post_discovery_provider
from app.leads.triage_service import SocialHiringTriageService
from app.models.social_hiring import (
    ACTIVE_SOCIAL_CAPTURE_RUN_STATUSES,
    SOCIAL_CAPTURE_DATE_POSTED_OPTIONS,
    SOCIAL_CAPTURE_HOME_FEED_PREFILTER_MODES,
    SOCIAL_CAPTURE_PROVIDERS,
    SOCIAL_CAPTURE_SORT_BY_OPTIONS,
    SocialCaptureConfig,
    SocialCaptureRun,
    SocialHiringPost,
)
from app.utils.time import utc_now
from app.workflows.schedule_sync import (
    sync_social_capture_schedule,
    validate_cron_expression,
)

logger = logging.getLogger(__name__)

BUDGET_COUNTED_RUN_STATUSES: tuple[str, ...] = (
    "queued",
    "running",
    "completed",
    "paused_auth_required",
    "rate_limited",
)

DEFAULT_WATCHLIST_PRESETS: tuple[str, ...] = (
    '"We are hiring" "Hong Kong" engineer',
    '"Hiring" "Hong Kong" developer OR software OR data',
    '"We are hiring" "Hong Kong" finance OR fintech OR product',
    '"We are hiring" "Singapore" software engineer',
)


class SocialCaptureError(RuntimeError):
    """Structured domain error for social capture configuration and dispatch."""

    def __init__(
        self,
        code: str,
        message: str,
        *,
        status_code: int = 400,
        extra: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.extra = dict(extra or {})

    def to_detail(self) -> dict[str, Any]:
        return {
            "code": self.code,
            "message": self.message,
            **self.extra,
        }


def _normalize_queries(raw_queries: Sequence[Any] | None) -> list[str]:
    cleaned: list[str] = []
    seen: set[str] = set()
    for item in raw_queries or ():
        text = " ".join(str(item or "").split()).strip()
        if not text:
            continue
        key = text.lower()
        if key in seen:
            continue
        seen.add(key)
        cleaned.append(text[:200])
        if len(cleaned) >= 20:
            break
    return cleaned


def _local_day_start_utc(timezone_name: str, now: datetime | None = None) -> datetime:
    reference = now if now is not None else datetime.now(UTC)
    if reference.tzinfo is None:
        reference = reference.replace(tzinfo=UTC)
    try:
        tz = ZoneInfo(str(timezone_name or "Asia/Hong_Kong"))
    except (ZoneInfoNotFoundError, KeyError, ValueError):
        tz = ZoneInfo("Asia/Hong_Kong")
    local_now = reference.astimezone(tz)
    local_start = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
    return local_start.astimezone(UTC)


class SocialCaptureService:
    """Manage singleton SocialCaptureConfig and authoritative SocialCaptureRun records."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def get_or_create_config(self) -> SocialCaptureConfig:
        config = self.db.get(SocialCaptureConfig, 1)
        if config is None:
            config = SocialCaptureConfig(
                id=1,
                provider="linkedin_cdp",
                queries=[],
                date_posted="past-week",
                sort_by="date_posted",
                include_home_feed=True,
                home_feed_prefilter_mode="broad_bilingual",
                max_queries_per_run=5,
                max_posts_per_query=20,
                max_home_feed_posts=30,
                max_new_posts_per_run=60,
                max_runs_per_day=4,
                scroll_delay_min_s=2.5,
                scroll_delay_max_s=6.0,
                query_delay_min_s=6.0,
                query_delay_max_s=12.0,
                schedule_enabled=False,
                cron_expression=None,
                timezone="Asia/Hong_Kong",
                updated_at=utc_now(),
            )
            self.db.add(config)
            self.db.commit()
            self.db.refresh(config)
        return config

    def count_runs_today(
        self,
        *,
        timezone_name: str = "Asia/Hong_Kong",
        now: datetime | None = None,
    ) -> int:
        day_start = _local_day_start_utc(timezone_name, now=now)
        count = (
            self.db.query(func.count(SocialCaptureRun.id))
            .filter(
                SocialCaptureRun.created_at >= day_start,
                SocialCaptureRun.status.in_(BUDGET_COUNTED_RUN_STATUSES),
                SocialCaptureRun.stop_reason.is_distinct_from("daily_budget_exhausted"),
            )
            .scalar()
        )
        return int(count or 0)

    def get_active_run(self) -> SocialCaptureRun | None:
        return (
            self.db.query(SocialCaptureRun)
            .filter(SocialCaptureRun.status.in_(ACTIVE_SOCIAL_CAPTURE_RUN_STATUSES))
            .order_by(SocialCaptureRun.created_at.desc())
            .first()
        )

    def update_config(
        self,
        patch: dict[str, Any],
        *,
        sync_prefect: bool = True,
    ) -> tuple[SocialCaptureConfig, dict[str, Any]]:
        config = self.get_or_create_config()

        if "provider" in patch and patch["provider"] is not None:
            provider = str(patch["provider"]).strip().lower()
            if provider not in SOCIAL_CAPTURE_PROVIDERS:
                raise SocialCaptureError(
                    "INVALID_PROVIDER",
                    f"Unsupported provider {provider!r}",
                    status_code=422,
                )
            config.provider = provider

        if "queries" in patch and patch["queries"] is not None:
            config.queries = _normalize_queries(patch["queries"])

        if "date_posted" in patch and patch["date_posted"] is not None:
            date_posted = str(patch["date_posted"]).strip().lower()
            if date_posted not in SOCIAL_CAPTURE_DATE_POSTED_OPTIONS:
                raise SocialCaptureError(
                    "INVALID_DATE_POSTED",
                    f"Unsupported date_posted {date_posted!r}",
                    status_code=422,
                )
            config.date_posted = date_posted

        if "sort_by" in patch and patch["sort_by"] is not None:
            sort_by = str(patch["sort_by"]).strip().lower()
            if sort_by not in SOCIAL_CAPTURE_SORT_BY_OPTIONS:
                raise SocialCaptureError(
                    "INVALID_SORT_BY",
                    f"Unsupported sort_by {sort_by!r}",
                    status_code=422,
                )
            config.sort_by = sort_by

        if "include_home_feed" in patch and patch["include_home_feed"] is not None:
            config.include_home_feed = bool(patch["include_home_feed"])

        if (
            "home_feed_prefilter_mode" in patch
            and patch["home_feed_prefilter_mode"] is not None
        ):
            mode = str(patch["home_feed_prefilter_mode"]).strip().lower()
            if mode not in SOCIAL_CAPTURE_HOME_FEED_PREFILTER_MODES:
                raise SocialCaptureError(
                    "INVALID_PREFILTER_MODE",
                    f"Unsupported home_feed_prefilter_mode {mode!r}",
                    status_code=422,
                )
            config.home_feed_prefilter_mode = mode

        int_bounds: dict[str, tuple[int, int]] = {
            "max_queries_per_run": (1, 10),
            "max_posts_per_query": (1, 50),
            "max_home_feed_posts": (0, 60),
            "max_new_posts_per_run": (1, 80),
            "max_runs_per_day": (1, 8),
        }
        for field_name, (low, high) in int_bounds.items():
            if field_name in patch and patch[field_name] is not None:
                val = int(patch[field_name])
                if not (low <= val <= high):
                    raise SocialCaptureError(
                        "INVALID_PACING_LIMIT",
                        f"{field_name} must be between {low} and {high}",
                        status_code=422,
                    )
                setattr(config, field_name, val)

        next_scroll_min = (
            float(patch["scroll_delay_min_s"])
            if "scroll_delay_min_s" in patch and patch["scroll_delay_min_s"] is not None
            else float(config.scroll_delay_min_s)
        )
        next_scroll_max = (
            float(patch["scroll_delay_max_s"])
            if "scroll_delay_max_s" in patch and patch["scroll_delay_max_s"] is not None
            else float(config.scroll_delay_max_s)
        )
        if not (1.5 <= next_scroll_min <= 15.0) or not (
            next_scroll_min <= next_scroll_max <= 20.0
        ):
            raise SocialCaptureError(
                "INVALID_SCROLL_DELAY",
                "scroll_delay_min_s must be in [1.5, 15.0] and scroll_delay_max_s in [scroll_delay_min_s, 20.0]",
                status_code=422,
            )
        config.scroll_delay_min_s = next_scroll_min
        config.scroll_delay_max_s = next_scroll_max

        next_query_min = (
            float(patch["query_delay_min_s"])
            if "query_delay_min_s" in patch and patch["query_delay_min_s"] is not None
            else float(config.query_delay_min_s)
        )
        next_query_max = (
            float(patch["query_delay_max_s"])
            if "query_delay_max_s" in patch and patch["query_delay_max_s"] is not None
            else float(config.query_delay_max_s)
        )
        if not (3.0 <= next_query_min <= 30.0) or not (
            next_query_min <= next_query_max <= 60.0
        ):
            raise SocialCaptureError(
                "INVALID_QUERY_DELAY",
                "query_delay_min_s must be in [3.0, 30.0] and query_delay_max_s in [query_delay_min_s, 60.0]",
                status_code=422,
            )
        config.query_delay_min_s = next_query_min
        config.query_delay_max_s = next_query_max

        if "timezone" in patch and patch["timezone"] is not None:
            tz_name = str(patch["timezone"]).strip() or "Asia/Hong_Kong"
            try:
                ZoneInfo(tz_name)
            except (ZoneInfoNotFoundError, KeyError, ValueError) as exc:
                raise SocialCaptureError(
                    "INVALID_TIMEZONE",
                    f"Invalid timezone {tz_name!r}",
                    status_code=422,
                ) from exc
            config.timezone = tz_name

        if "cron_expression" in patch:
            raw_cron = patch["cron_expression"]
            cleaned_cron = str(raw_cron).strip() if raw_cron is not None else ""
            config.cron_expression = cleaned_cron or None

        if "schedule_enabled" in patch and patch["schedule_enabled"] is not None:
            config.schedule_enabled = bool(patch["schedule_enabled"])

        if config.cron_expression:
            try:
                validate_cron_expression(config.cron_expression, config.timezone)
            except ValueError as exc:
                raise SocialCaptureError(
                    "INVALID_CRON_EXPRESSION",
                    str(exc),
                    status_code=422,
                ) from exc
        elif config.schedule_enabled:
            raise SocialCaptureError(
                "CRON_REQUIRED_FOR_SCHEDULE",
                "cron_expression is required when schedule_enabled is true",
                status_code=422,
            )

        config.updated_at = utc_now()
        self.db.commit()
        self.db.refresh(config)

        sync_summary: dict[str, Any] = {"synced": False, "reason": "skipped"}
        if sync_prefect:
            sync_summary = sync_social_capture_schedule(config)
        return config, sync_summary

    def create_capture_run(
        self,
        *,
        trigger_source: str = "manual",
        overrides: dict[str, Any] | None = None,
    ) -> SocialCaptureRun:
        config = self.get_or_create_config()
        override_map = dict(overrides or {})

        active_run = self.get_active_run()
        if active_run is not None:
            raise SocialCaptureError(
                "CAPTURE_RUN_ALREADY_ACTIVE",
                f"A social capture run ({active_run.id}) is already {active_run.status}.",
                status_code=409,
                extra={"active_run_id": str(active_run.id)},
            )

        provider = (
            str(override_map.get("provider") or config.provider or "linkedin_cdp")
            .strip()
            .lower()
        )
        if provider not in SOCIAL_CAPTURE_PROVIDERS:
            raise SocialCaptureError(
                "INVALID_PROVIDER",
                f"Unsupported provider {provider!r}",
                status_code=422,
            )

        raw_queries = (
            override_map["queries"]
            if "queries" in override_map and override_map["queries"] is not None
            else (config.queries or [])
        )
        max_queries = int(config.max_queries_per_run)
        queries = _normalize_queries(raw_queries)[:max_queries]

        date_posted = (
            str(override_map.get("date_posted") or config.date_posted or "past-week")
            .strip()
            .lower()
        )
        sort_by = (
            str(override_map.get("sort_by") or config.sort_by or "date_posted")
            .strip()
            .lower()
        )
        include_home_feed = (
            bool(override_map["include_home_feed"])
            if "include_home_feed" in override_map
            and override_map["include_home_feed"] is not None
            else bool(config.include_home_feed)
        )
        if provider != "linkedin_cdp":
            include_home_feed = False

        max_home_feed_posts = int(config.max_home_feed_posts) if include_home_feed else 0
        if not queries and max_home_feed_posts <= 0:
            raise SocialCaptureError(
                "EMPTY_CAPTURE_TARGETS",
                "Configure at least one watchlist query or enable Home Feed capture before running.",
                status_code=422,
            )

        runs_today = self.count_runs_today(timezone_name=config.timezone)
        if runs_today >= int(config.max_runs_per_day):
            if trigger_source == "scheduled":
                now = utc_now()
                skipped_run = SocialCaptureRun(
                    trigger_source="scheduled",
                    provider=provider,
                    status="completed",
                    config_snapshot={
                        "provider": provider,
                        "queries": queries,
                        "date_posted": date_posted,
                        "sort_by": sort_by,
                        "include_home_feed": include_home_feed,
                        "max_runs_per_day": int(config.max_runs_per_day),
                    },
                    stop_reason="daily_budget_exhausted",
                    error_message=(
                        f"Daily capture budget reached ({runs_today}/{config.max_runs_per_day}). "
                        "Scheduled run skipped safely."
                    ),
                    started_at=now,
                    completed_at=now,
                    created_at=now,
                    updated_at=now,
                )
                self.db.add(skipped_run)
                self.db.commit()
                self.db.refresh(skipped_run)
                return skipped_run
            raise SocialCaptureError(
                "DAILY_CAPTURE_BUDGET_EXHAUSTED",
                (
                    f"Daily capture run limit reached ({runs_today}/{config.max_runs_per_day} runs today). "
                    "Increase max_runs_per_day in Watchlist Settings or wait until tomorrow."
                ),
                status_code=409,
                extra={
                    "runs_today": runs_today,
                    "max_runs_per_day": int(config.max_runs_per_day),
                },
            )

        snapshot: dict[str, Any] = {
            "provider": provider,
            "queries": queries,
            "date_posted": date_posted,
            "sort_by": sort_by,
            "include_home_feed": include_home_feed,
            "home_feed_prefilter_mode": config.home_feed_prefilter_mode,
            "max_queries_per_run": max_queries,
            "max_posts_per_query": int(
                override_map.get("max_posts_per_query") or config.max_posts_per_query
            ),
            "max_home_feed_posts": max_home_feed_posts,
            "max_new_posts_per_run": int(config.max_new_posts_per_run),
            "scroll_delay_min_s": float(config.scroll_delay_min_s),
            "scroll_delay_max_s": float(config.scroll_delay_max_s),
            "query_delay_min_s": float(config.query_delay_min_s),
            "query_delay_max_s": float(config.query_delay_max_s),
            "include_pending": bool(override_map.get("include_pending", True)),
        }

        now = utc_now()
        run = SocialCaptureRun(
            trigger_source=trigger_source,
            provider=provider,
            status="queued",
            config_snapshot=snapshot,
            created_at=now,
            updated_at=now,
        )
        self.db.add(run)
        self.db.commit()
        self.db.refresh(run)
        return run

    def list_recent_runs(self, *, limit: int = 10) -> list[SocialCaptureRun]:
        capped = max(1, min(int(limit), 50))
        return (
            self.db.query(SocialCaptureRun)
            .order_by(SocialCaptureRun.created_at.desc())
            .limit(capped)
            .all()
        )

    async def execute_capture_run(
        self,
        run_id: UUID,
        *,
        provider_instance: Any = None,
        intent_client: Any = None,
        extraction_client: Any = None,
        outbound_router: Callable[[list[dict[str, str]], Session], Any] | None = None,
        image_ocr_fn: Callable[[list[str]], Any] | None = None,
    ) -> dict[str, Any]:
        run = self.db.get(SocialCaptureRun, run_id)
        if run is None:
            return {"run_id": str(run_id), "status": "not_found"}

        # Already finalized (e.g., scheduled run skipped due to daily budget).
        if run.status not in ACTIVE_SOCIAL_CAPTURE_RUN_STATUSES:
            return {
                "run_id": str(run.id),
                "status": run.status,
                "stop_reason": run.stop_reason,
                "posts_ingested": int(run.posts_ingested or 0),
                "leads_created": int(run.leads_created or 0),
            }

        snapshot = dict(run.config_snapshot or {})
        provider_name = str(snapshot.get("provider") or run.provider or "linkedin_cdp").lower()
        queries = [str(q).strip() for q in (snapshot.get("queries") or []) if str(q).strip()]
        limit_per_query = int(snapshot.get("max_posts_per_query") or 20)
        date_posted = str(snapshot.get("date_posted") or "past-week")

        run.status = "running"
        run.started_at = utc_now()
        run.updated_at = utc_now()
        self.db.commit()

        existing_urns = set(
            self.db.scalars(select(SocialHiringPost.activity_urn)).all()
        )
        stats = CaptureExecutionStats()
        transient_images: dict[str, list[str]] = {}

        try:
            if provider_instance is not None:
                provider = provider_instance
            elif provider_name == "linkedin_cdp":
                provider = LinkedInCdpBrowserPostsProvider(
                    date_posted=date_posted,
                    sort_by=str(snapshot.get("sort_by") or "date_posted"),
                    include_home_feed=bool(snapshot.get("include_home_feed", True)),
                    home_feed_prefilter_mode=str(
                        snapshot.get("home_feed_prefilter_mode") or "broad_bilingual"
                    ),
                    max_queries_per_run=int(snapshot.get("max_queries_per_run") or 5),
                    max_posts_per_query=limit_per_query,
                    max_home_feed_posts=int(snapshot.get("max_home_feed_posts") or 30),
                    max_new_posts_per_run=int(snapshot.get("max_new_posts_per_run") or 60),
                    scroll_delay_min_s=float(snapshot.get("scroll_delay_min_s") or 2.5),
                    scroll_delay_max_s=float(snapshot.get("scroll_delay_max_s") or 6.0),
                    query_delay_min_s=float(snapshot.get("query_delay_min_s") or 6.0),
                    query_delay_max_s=float(snapshot.get("query_delay_max_s") or 12.0),
                    existing_urns=existing_urns,
                )
            elif provider_name in {"serper", "brave"}:
                provider = build_post_discovery_provider(
                    provider_name,
                    date_posted=date_posted,
                )
            else:
                provider = build_post_discovery_provider(provider_name)

            if hasattr(provider, "discover_with_stats"):
                discovered, stats = await provider.discover_with_stats(
                    queries,
                    limit_per_query=limit_per_query,
                )
                transient_images = dict(stats.transient_image_data_uris or {})
            else:
                discovered = await provider.discover(
                    queries,
                    limit_per_query=limit_per_query,
                )
                stats.queries_executed = len(queries)
                stats.cards_scanned = len(discovered)
                stats.posts_captured = len(discovered)
        except LinkedInSocialBrowserUnavailableError as exc:
            run.status = "skipped_browser_unavailable"
            run.stop_reason = exc.reason
            run.error_message = str(exc)
            run.completed_at = utc_now()
            run.updated_at = utc_now()
            self.db.commit()
            return {
                "run_id": str(run.id),
                "status": run.status,
                "stop_reason": run.stop_reason,
                "error": run.error_message,
                "posts_ingested": 0,
                "leads_created": 0,
            }
        except LinkedInSocialAuthRequiredError as exc:
            run.status = "paused_auth_required"
            run.stop_reason = exc.reason
            run.error_message = str(exc)
            run.completed_at = utc_now()
            run.updated_at = utc_now()
            self.db.commit()
            return {
                "run_id": str(run.id),
                "status": run.status,
                "stop_reason": run.stop_reason,
                "error": run.error_message,
                "posts_ingested": 0,
                "leads_created": 0,
            }
        except LinkedInSocialRateLimitedError as exc:
            run.status = "rate_limited"
            run.stop_reason = exc.reason
            run.error_message = str(exc)
            run.completed_at = utc_now()
            run.updated_at = utc_now()
            self.db.commit()
            return {
                "run_id": str(run.id),
                "status": run.status,
                "stop_reason": run.stop_reason,
                "error": run.error_message,
                "posts_ingested": 0,
                "leads_created": 0,
            }
        except Exception as exc:  # noqa: BLE001
            logger.exception("Social capture run %s failed during discovery", run.id)
            run.status = "failed"
            run.stop_reason = type(exc).__name__
            run.error_message = str(exc)[:1000]
            run.completed_at = utc_now()
            run.updated_at = utc_now()
            self.db.commit()
            return {
                "run_id": str(run.id),
                "status": run.status,
                "stop_reason": run.stop_reason,
                "error": run.error_message,
                "posts_ingested": 0,
                "leads_created": 0,
            }

        triage_service = SocialHiringTriageService(
            self.db,
            intent_client=intent_client,
            extraction_client=extraction_client,
            outbound_router=outbound_router,
            image_ocr_fn=image_ocr_fn,
        )
        persisted_posts = triage_service.ingest_discovered_posts(discovered)
        duplicate_during_ingest = max(0, len(discovered) - len(persisted_posts))

        target_post_ids: list[UUID] = [post.id for post in persisted_posts]
        urn_by_post_id: dict[UUID, str] = {
            post.id: post.activity_urn for post in persisted_posts
        }

        if bool(snapshot.get("include_pending", True)):
            pending_ids = list(
                self.db.scalars(
                    select(SocialHiringPost.id)
                    .where(SocialHiringPost.triage_status == "pending")
                    .order_by(
                        SocialHiringPost.discovered_at.asc(),
                        SocialHiringPost.id.asc(),
                    )
                ).all()
            )
            for pid in pending_ids:
                if pid not in target_post_ids:
                    target_post_ids.append(pid)

        total_leads_created = 0
        total_auto_promoted = 0
        triage_failures = 0
        last_triage_error: str | None = None

        for post_id in target_post_ids:
            urn = urn_by_post_id.get(post_id)
            override_images = transient_images.get(urn) if urn else None
            try:
                outcome = await triage_service.triage_post(
                    post_id,
                    override_vision_image_urls=override_images,
                )
                total_leads_created += int(outcome.get("leads_created") or 0)
                total_auto_promoted += int(outcome.get("auto_promoted_count") or 0)
            except Exception as exc:  # noqa: BLE001
                triage_failures += 1
                last_triage_error = safe_llm_error_message(exc)
                logger.warning(
                    "Triage failed for SocialHiringPost %s inside capture run %s: %s",
                    post_id,
                    run.id,
                    type(exc).__name__,
                )

        run.queries_executed = int(stats.queries_executed)
        run.cards_scanned = int(stats.cards_scanned)
        run.skipped_promoted = int(stats.skipped_promoted)
        run.skipped_duplicate = int(stats.skipped_duplicate) + duplicate_during_ingest
        run.skipped_prefilter = int(stats.skipped_prefilter)
        run.posts_ingested = len(persisted_posts)
        run.leads_created = total_leads_created
        run.auto_promoted_count = total_auto_promoted
        run.status = "completed"
        if triage_failures > 0:
            run.error_message = (
                f"{triage_failures} post(s) failed AI triage: {last_triage_error}"
            )
        run.completed_at = utc_now()
        run.updated_at = utc_now()
        self.db.commit()
        self.db.refresh(run)

        return {
            "run_id": str(run.id),
            "status": run.status,
            "queries_executed": run.queries_executed,
            "cards_scanned": run.cards_scanned,
            "skipped_promoted": run.skipped_promoted,
            "skipped_duplicate": run.skipped_duplicate,
            "skipped_prefilter": run.skipped_prefilter,
            "posts_ingested": run.posts_ingested,
            "leads_created": run.leads_created,
            "auto_promoted_count": run.auto_promoted_count,
            "error": run.error_message,
        }


__all__ = [
    "BUDGET_COUNTED_RUN_STATUSES",
    "DEFAULT_WATCHLIST_PRESETS",
    "SocialCaptureError",
    "SocialCaptureService",
]
