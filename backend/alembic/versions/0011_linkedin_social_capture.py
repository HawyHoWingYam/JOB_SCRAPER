"""Add social_capture_configs and social_capture_runs tables for local CDP LinkedIn post capture.

Revision ID: 0011_linkedin_social_capture
Revises: 0010_source_site_slug_checks
Create Date: 2026-12-06 11:00:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import context, op

from app.models.social_hiring import SocialCaptureConfig, SocialCaptureRun

revision = "0011_linkedin_social_capture"
down_revision = "0010_source_site_slug_checks"
branch_labels = None
depends_on = None


def _is_offline_mode() -> bool:
    try:
        return bool(context.is_offline_mode())
    except (AttributeError, NameError):
        return False


def _emit_offline_upgrade_sql() -> None:
    op.execute(
        sa.text(
            "CREATE TABLE IF NOT EXISTS social_capture_configs ("
            "id INTEGER PRIMARY KEY, "
            "provider VARCHAR(32) NOT NULL DEFAULT 'linkedin_cdp', "
            "queries JSON NOT NULL, "
            "date_posted VARCHAR(16) NOT NULL DEFAULT 'past-week', "
            "sort_by VARCHAR(16) NOT NULL DEFAULT 'date_posted', "
            "include_home_feed BOOLEAN NOT NULL DEFAULT true, "
            "home_feed_prefilter_mode VARCHAR(32) NOT NULL DEFAULT 'broad_bilingual', "
            "max_queries_per_run INTEGER NOT NULL DEFAULT 5, "
            "max_posts_per_query INTEGER NOT NULL DEFAULT 20, "
            "max_home_feed_posts INTEGER NOT NULL DEFAULT 30, "
            "max_new_posts_per_run INTEGER NOT NULL DEFAULT 60, "
            "max_runs_per_day INTEGER NOT NULL DEFAULT 4, "
            "scroll_delay_min_s DOUBLE PRECISION NOT NULL DEFAULT 2.5, "
            "scroll_delay_max_s DOUBLE PRECISION NOT NULL DEFAULT 6.0, "
            "query_delay_min_s DOUBLE PRECISION NOT NULL DEFAULT 6.0, "
            "query_delay_max_s DOUBLE PRECISION NOT NULL DEFAULT 12.0, "
            "schedule_enabled BOOLEAN NOT NULL DEFAULT false, "
            "cron_expression VARCHAR(128), "
            "timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Hong_Kong', "
            "updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), "
            "CONSTRAINT ck_social_capture_configs_provider CHECK ("
            "provider IN ('linkedin_cdp', 'serper', 'brave', 'apify')), "
            "CONSTRAINT ck_social_capture_configs_date_posted CHECK ("
            "date_posted IN ('past-24h', 'past-week', 'past-month', 'any')), "
            "CONSTRAINT ck_social_capture_configs_sort_by CHECK ("
            "sort_by IN ('date_posted', 'relevance')), "
            "CONSTRAINT ck_social_capture_configs_prefilter_mode CHECK ("
            "home_feed_prefilter_mode IN ('broad_bilingual', 'none', 'watchlist_only')), "
            "CONSTRAINT ck_social_capture_configs_max_queries CHECK ("
            "max_queries_per_run >= 1 AND max_queries_per_run <= 10), "
            "CONSTRAINT ck_social_capture_configs_max_posts_per_query CHECK ("
            "max_posts_per_query >= 1 AND max_posts_per_query <= 50), "
            "CONSTRAINT ck_social_capture_configs_max_home_feed_posts CHECK ("
            "max_home_feed_posts >= 0 AND max_home_feed_posts <= 60), "
            "CONSTRAINT ck_social_capture_configs_max_new_posts CHECK ("
            "max_new_posts_per_run >= 1 AND max_new_posts_per_run <= 80), "
            "CONSTRAINT ck_social_capture_configs_max_runs_per_day CHECK ("
            "max_runs_per_day >= 1 AND max_runs_per_day <= 8), "
            "CONSTRAINT ck_social_capture_configs_scroll_delay CHECK ("
            "scroll_delay_min_s >= 1.5 AND scroll_delay_min_s <= 15.0 "
            "AND scroll_delay_max_s >= scroll_delay_min_s AND scroll_delay_max_s <= 20.0), "
            "CONSTRAINT ck_social_capture_configs_query_delay CHECK ("
            "query_delay_min_s >= 3.0 AND query_delay_min_s <= 30.0 "
            "AND query_delay_max_s >= query_delay_min_s AND query_delay_max_s <= 60.0)"
            ")"
        )
    )
    op.execute(
        sa.text(
            "CREATE TABLE IF NOT EXISTS social_capture_runs ("
            "id UUID PRIMARY KEY, "
            "trigger_source VARCHAR(16) NOT NULL DEFAULT 'manual', "
            "provider VARCHAR(32) NOT NULL DEFAULT 'linkedin_cdp', "
            "status VARCHAR(32) NOT NULL DEFAULT 'queued', "
            "config_snapshot JSON NOT NULL, "
            "prefect_flow_run_id VARCHAR(128), "
            "queries_executed INTEGER NOT NULL DEFAULT 0, "
            "cards_scanned INTEGER NOT NULL DEFAULT 0, "
            "skipped_promoted INTEGER NOT NULL DEFAULT 0, "
            "skipped_duplicate INTEGER NOT NULL DEFAULT 0, "
            "skipped_prefilter INTEGER NOT NULL DEFAULT 0, "
            "posts_ingested INTEGER NOT NULL DEFAULT 0, "
            "leads_created INTEGER NOT NULL DEFAULT 0, "
            "auto_promoted_count INTEGER NOT NULL DEFAULT 0, "
            "stop_reason VARCHAR(64), "
            "error_message TEXT, "
            "started_at TIMESTAMPTZ, "
            "completed_at TIMESTAMPTZ, "
            "created_at TIMESTAMPTZ NOT NULL DEFAULT now(), "
            "updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), "
            "CONSTRAINT ck_social_capture_runs_trigger_source CHECK ("
            "trigger_source IN ('manual', 'scheduled')), "
            "CONSTRAINT ck_social_capture_runs_provider CHECK ("
            "provider IN ('linkedin_cdp', 'serper', 'brave', 'apify')), "
            "CONSTRAINT ck_social_capture_runs_status CHECK ("
            "status IN ('queued', 'running', 'completed', 'skipped_browser_unavailable', "
            "'paused_auth_required', 'rate_limited', 'failed'))"
            ")"
        )
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_social_capture_runs_status "
            "ON social_capture_runs (status)"
        )
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_social_capture_runs_status_created "
            "ON social_capture_runs (status, created_at)"
        )
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_social_capture_runs_created_at "
            "ON social_capture_runs (created_at)"
        )
    )


def _emit_offline_downgrade_sql() -> None:
    op.execute(sa.text("DROP TABLE IF EXISTS social_capture_runs"))
    op.execute(sa.text("DROP TABLE IF EXISTS social_capture_configs"))


def upgrade() -> None:
    if _is_offline_mode():
        _emit_offline_upgrade_sql()
        return

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    target_metadata = op.get_context().opts.get("target_metadata")
    should_manage_tables = inspector.has_table("social_hiring_posts") or (
        target_metadata is None
        or "social_capture_configs" in target_metadata.tables
    )
    if not should_manage_tables:
        return

    for table in (SocialCaptureConfig.__table__, SocialCaptureRun.__table__):
        table.create(bind=bind, checkfirst=True)


def downgrade() -> None:
    if _is_offline_mode():
        _emit_offline_downgrade_sql()
        return

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    for table_name in ("social_capture_runs", "social_capture_configs"):
        if inspector.has_table(table_name):
            op.drop_table(table_name)
