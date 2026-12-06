"""Add missing crawl_jobs and crawl_job_executions performance indexes (Issue #360).

Revision ID: 0012_crawl_perf_indexes
Revises: 0011_linkedin_social_capture
Create Date: 2026-12-06 16:50:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import context, op

revision = "0012_crawl_perf_indexes"
down_revision = "0011_linkedin_social_capture"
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
            "CREATE INDEX IF NOT EXISTS ix_crawl_jobs_updated_at "
            "ON crawl_jobs (updated_at)"
        )
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_crawl_jobs_source_site_updated_at "
            "ON crawl_jobs (source_site, updated_at)"
        )
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_crawl_job_executions_crawl_job_id_status "
            "ON crawl_job_executions (crawl_job_id, status)"
        )
    )


def _emit_offline_downgrade_sql() -> None:
    op.execute(
        sa.text("DROP INDEX IF EXISTS ix_crawl_job_executions_crawl_job_id_status")
    )
    op.execute(sa.text("DROP INDEX IF EXISTS ix_crawl_jobs_source_site_updated_at"))
    op.execute(sa.text("DROP INDEX IF EXISTS ix_crawl_jobs_updated_at"))


def upgrade() -> None:
    if _is_offline_mode():
        _emit_offline_upgrade_sql()
        return

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if inspector.has_table("crawl_jobs"):
        op.create_index(
            "ix_crawl_jobs_updated_at",
            "crawl_jobs",
            ["updated_at"],
            if_not_exists=True,
        )
        op.create_index(
            "ix_crawl_jobs_source_site_updated_at",
            "crawl_jobs",
            ["source_site", "updated_at"],
            if_not_exists=True,
        )
    if inspector.has_table("crawl_job_executions"):
        op.create_index(
            "ix_crawl_job_executions_crawl_job_id_status",
            "crawl_job_executions",
            ["crawl_job_id", "status"],
            if_not_exists=True,
        )


def downgrade() -> None:
    if _is_offline_mode():
        _emit_offline_downgrade_sql()
        return

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if inspector.has_table("crawl_job_executions"):
        op.drop_index(
            "ix_crawl_job_executions_crawl_job_id_status",
            table_name="crawl_job_executions",
            if_exists=True,
        )
    if inspector.has_table("crawl_jobs"):
        op.drop_index(
            "ix_crawl_jobs_source_site_updated_at",
            table_name="crawl_jobs",
            if_exists=True,
        )
        op.drop_index(
            "ix_crawl_jobs_updated_at",
            table_name="crawl_jobs",
            if_exists=True,
        )
