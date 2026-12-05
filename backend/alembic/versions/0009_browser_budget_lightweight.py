"""Add global_browser_worker_budget, lightweight_page_mode, and browser_worker_slot_leases.

Revision ID: 0009_browser_budget_lightweight
Revises: 0008_worker_concurrency
Create Date: 2026-12-05 11:42:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import context, op

revision = "0009_browser_budget_lightweight"
down_revision = "0008_worker_concurrency"
branch_labels = None
depends_on = None


def _has_table(table_name: str) -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    return inspector.has_table(table_name)


def _has_column(table_name: str, column_name: str) -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table(table_name):
        return False
    return any(col["name"] == column_name for col in inspector.get_columns(table_name))


def _has_check_constraint(table_name: str, constraint_name: str) -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table(table_name):
        return False
    return any(
        ck.get("name") == constraint_name
        for ck in inspector.get_check_constraints(table_name)
    )


def upgrade() -> None:
    if context.is_offline_mode():
        op.execute(
            sa.text(
                "ALTER TABLE scraper_pacing_settings "
                "ADD COLUMN IF NOT EXISTS lightweight_page_mode BOOLEAN NOT NULL DEFAULT false"
            )
        )
        op.execute(
            sa.text(
                "ALTER TABLE app_runtime_settings "
                "ADD COLUMN IF NOT EXISTS global_browser_worker_budget INTEGER NOT NULL DEFAULT 6 "
                "CHECK (global_browser_worker_budget >= 1 AND global_browser_worker_budget <= 16)"
            )
        )
        op.execute(
            sa.text(
                "CREATE TABLE IF NOT EXISTS browser_worker_slot_leases ("
                "lease_id VARCHAR(64) PRIMARY KEY, "
                "crawl_job_id VARCHAR(64) NOT NULL, "
                "source_site VARCHAR(32) NOT NULL, "
                "worker_index INTEGER NOT NULL DEFAULT 1 "
                "CHECK (worker_index >= 1), "
                "status VARCHAR(16) NOT NULL DEFAULT 'active' "
                "CHECK (status IN ('active', 'queued')), "
                "acquired_at TIMESTAMP WITHOUT TIME ZONE NOT NULL, "
                "heartbeat_at TIMESTAMP WITHOUT TIME ZONE NOT NULL, "
                "expires_at TIMESTAMP WITHOUT TIME ZONE NOT NULL)"
            )
        )
        op.execute(
            sa.text(
                "CREATE INDEX IF NOT EXISTS ix_browser_worker_slot_leases_crawl_job_id "
                "ON browser_worker_slot_leases (crawl_job_id)"
            )
        )
        op.execute(
            sa.text(
                "CREATE INDEX IF NOT EXISTS ix_browser_worker_slot_leases_source_site "
                "ON browser_worker_slot_leases (source_site)"
            )
        )
        op.execute(
            sa.text(
                "CREATE INDEX IF NOT EXISTS ix_browser_worker_slot_leases_status_expires "
                "ON browser_worker_slot_leases (status, expires_at)"
            )
        )
        op.execute(
            sa.text(
                "CREATE INDEX IF NOT EXISTS ix_browser_worker_slot_leases_expires_at "
                "ON browser_worker_slot_leases (expires_at)"
            )
        )
        return

    bind = op.get_bind()
    is_sqlite = bind.dialect.name == "sqlite"

    if _has_table("scraper_pacing_settings") and not _has_column(
        "scraper_pacing_settings", "lightweight_page_mode"
    ):
        op.add_column(
            "scraper_pacing_settings",
            sa.Column(
                "lightweight_page_mode",
                sa.Boolean(),
                nullable=False,
                server_default=sa.text("false"),
            ),
        )

    if _has_table("app_runtime_settings"):
        if not _has_column("app_runtime_settings", "global_browser_worker_budget"):
            op.add_column(
                "app_runtime_settings",
                sa.Column(
                    "global_browser_worker_budget",
                    sa.Integer(),
                    nullable=False,
                    server_default=sa.text("6"),
                ),
            )
        if not is_sqlite and not _has_check_constraint(
            "app_runtime_settings",
            "ck_app_runtime_settings_global_browser_worker_budget",
        ):
            op.create_check_constraint(
                "ck_app_runtime_settings_global_browser_worker_budget",
                "app_runtime_settings",
                "global_browser_worker_budget >= 1 AND global_browser_worker_budget <= 16",
            )

    target_metadata = op.get_context().opts.get("target_metadata")
    should_manage_leases = _has_table("scraper_pacing_settings") or (
        target_metadata is None or "browser_worker_slot_leases" in target_metadata.tables
    )

    if should_manage_leases and not _has_table("browser_worker_slot_leases"):
        op.create_table(
            "browser_worker_slot_leases",
            sa.Column("lease_id", sa.String(length=64), primary_key=True),
            sa.Column("crawl_job_id", sa.String(length=64), nullable=False),
            sa.Column("source_site", sa.String(length=32), nullable=False),
            sa.Column(
                "worker_index",
                sa.Integer(),
                nullable=False,
                server_default=sa.text("1"),
            ),
            sa.Column(
                "status",
                sa.String(length=16),
                nullable=False,
                server_default=sa.text("'active'"),
            ),
            sa.Column("acquired_at", sa.DateTime(), nullable=False),
            sa.Column("heartbeat_at", sa.DateTime(), nullable=False),
            sa.Column("expires_at", sa.DateTime(), nullable=False),
            sa.CheckConstraint(
                "status IN ('active', 'queued')",
                name="ck_browser_worker_slot_leases_status",
            ),
            sa.CheckConstraint(
                "worker_index >= 1",
                name="ck_browser_worker_slot_leases_worker_index",
            ),
        )
        op.create_index(
            "ix_browser_worker_slot_leases_crawl_job_id",
            "browser_worker_slot_leases",
            ["crawl_job_id"],
        )
        op.create_index(
            "ix_browser_worker_slot_leases_source_site",
            "browser_worker_slot_leases",
            ["source_site"],
        )
        op.create_index(
            "ix_browser_worker_slot_leases_expires_at",
            "browser_worker_slot_leases",
            ["expires_at"],
        )
        op.create_index(
            "ix_browser_worker_slot_leases_status_expires",
            "browser_worker_slot_leases",
            ["status", "expires_at"],
        )


def downgrade() -> None:
    if context.is_offline_mode():
        op.execute(sa.text("DROP TABLE IF EXISTS browser_worker_slot_leases"))
        op.execute(
            sa.text(
                "ALTER TABLE app_runtime_settings "
                "DROP COLUMN IF EXISTS global_browser_worker_budget"
            )
        )
        op.execute(
            sa.text(
                "ALTER TABLE scraper_pacing_settings "
                "DROP COLUMN IF EXISTS lightweight_page_mode"
            )
        )
        return

    bind = op.get_bind()
    is_sqlite = bind.dialect.name == "sqlite"

    if _has_table("browser_worker_slot_leases"):
        op.drop_table("browser_worker_slot_leases")

    if _has_table("app_runtime_settings"):
        if not is_sqlite and _has_check_constraint(
            "app_runtime_settings",
            "ck_app_runtime_settings_global_browser_worker_budget",
        ):
            op.drop_constraint(
                "ck_app_runtime_settings_global_browser_worker_budget",
                "app_runtime_settings",
                type_="check",
            )
        if _has_column("app_runtime_settings", "global_browser_worker_budget"):
            op.drop_column("app_runtime_settings", "global_browser_worker_budget")

    if _has_table("scraper_pacing_settings") and _has_column(
        "scraper_pacing_settings", "lightweight_page_mode"
    ):
        op.drop_column("scraper_pacing_settings", "lightweight_page_mode")
