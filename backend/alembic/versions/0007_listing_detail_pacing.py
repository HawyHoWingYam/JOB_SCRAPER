"""Separate listing and detail scraper pacing columns on scraper_pacing_settings.

Revision ID: 0007_listing_detail_pacing
Revises: 0006_linkedin_social_leads
Create Date: 2026-12-02 09:00:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import context, op

revision = "0007_listing_detail_pacing"
down_revision = "0006_linkedin_social_leads"
branch_labels = None
depends_on = None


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
                "ADD COLUMN IF NOT EXISTS listing_interval_min_seconds DOUBLE PRECISION NOT NULL DEFAULT 3.0, "
                "ADD COLUMN IF NOT EXISTS listing_interval_max_seconds DOUBLE PRECISION NOT NULL DEFAULT 6.0, "
                "ADD COLUMN IF NOT EXISTS listing_burst_size INTEGER NOT NULL DEFAULT 15, "
                "ADD COLUMN IF NOT EXISTS listing_burst_pause_seconds DOUBLE PRECISION NOT NULL DEFAULT 30.0"
            )
        )
        return

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table("scraper_pacing_settings"):
        return

    added_any = False
    if not _has_column("scraper_pacing_settings", "listing_interval_min_seconds"):
        op.add_column(
            "scraper_pacing_settings",
            sa.Column(
                "listing_interval_min_seconds",
                sa.Float(),
                nullable=False,
                server_default=sa.text("3.0"),
            ),
        )
        added_any = True
    if not _has_column("scraper_pacing_settings", "listing_interval_max_seconds"):
        op.add_column(
            "scraper_pacing_settings",
            sa.Column(
                "listing_interval_max_seconds",
                sa.Float(),
                nullable=False,
                server_default=sa.text("6.0"),
            ),
        )
        added_any = True
    if not _has_column("scraper_pacing_settings", "listing_burst_size"):
        op.add_column(
            "scraper_pacing_settings",
            sa.Column(
                "listing_burst_size",
                sa.Integer(),
                nullable=False,
                server_default=sa.text("15"),
            ),
        )
        added_any = True
    if not _has_column("scraper_pacing_settings", "listing_burst_pause_seconds"):
        op.add_column(
            "scraper_pacing_settings",
            sa.Column(
                "listing_burst_pause_seconds",
                sa.Float(),
                nullable=False,
                server_default=sa.text("30.0"),
            ),
        )
        added_any = True

    if added_any:
        # Preserve each existing source's current customized pacing as its initial listing pacing
        # so existing listing behavior does not unexpectedly speed up on upgrade.
        op.execute(
            sa.text(
                "UPDATE scraper_pacing_settings SET "
                "listing_interval_min_seconds = interval_min_seconds, "
                "listing_interval_max_seconds = interval_max_seconds, "
                "listing_burst_size = burst_size, "
                "listing_burst_pause_seconds = burst_pause_seconds"
            )
        )

    constraints = (
        (
            "ck_scraper_pacing_listing_interval_min",
            "listing_interval_min_seconds >= 0.1 AND listing_interval_min_seconds <= 120",
        ),
        (
            "ck_scraper_pacing_listing_interval_max",
            "listing_interval_max_seconds >= 0.1 AND listing_interval_max_seconds <= 120",
        ),
        (
            "ck_scraper_pacing_listing_interval_order",
            "listing_interval_min_seconds <= listing_interval_max_seconds",
        ),
        (
            "ck_scraper_pacing_listing_burst_size",
            "listing_burst_size >= 1 AND listing_burst_size <= 1000",
        ),
        (
            "ck_scraper_pacing_listing_burst_pause",
            "listing_burst_pause_seconds >= 0 AND listing_burst_pause_seconds <= 3600",
        ),
    )
    if bind.dialect.name != "sqlite":
        for name, expr in constraints:
            if not _has_check_constraint("scraper_pacing_settings", name):
                op.create_check_constraint(name, "scraper_pacing_settings", expr)


def downgrade() -> None:
    if context.is_offline_mode():
        op.execute(
            sa.text(
                "ALTER TABLE scraper_pacing_settings "
                "DROP COLUMN IF EXISTS listing_interval_min_seconds, "
                "DROP COLUMN IF EXISTS listing_interval_max_seconds, "
                "DROP COLUMN IF EXISTS listing_burst_size, "
                "DROP COLUMN IF EXISTS listing_burst_pause_seconds"
            )
        )
        return

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table("scraper_pacing_settings"):
        return

    if bind.dialect.name != "sqlite":
        for name in (
            "ck_scraper_pacing_listing_interval_min",
            "ck_scraper_pacing_listing_interval_max",
            "ck_scraper_pacing_listing_interval_order",
            "ck_scraper_pacing_listing_burst_size",
            "ck_scraper_pacing_listing_burst_pause",
        ):
            if _has_check_constraint("scraper_pacing_settings", name):
                op.drop_constraint(name, "scraper_pacing_settings", type_="check")

    for col in (
        "listing_burst_pause_seconds",
        "listing_burst_size",
        "listing_interval_max_seconds",
        "listing_interval_min_seconds",
    ):
        if _has_column("scraper_pacing_settings", col):
            op.drop_column("scraper_pacing_settings", col)
