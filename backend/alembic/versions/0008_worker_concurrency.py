"""Add isolated worker concurrency columns to scraper_pacing_settings.

Revision ID: 0008_worker_concurrency
Revises: 0007_listing_detail_pacing
Create Date: 2026-12-02 09:50:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import context, op

revision = "0008_worker_concurrency"
down_revision = "0007_listing_detail_pacing"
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
                "ADD COLUMN IF NOT EXISTS listing_concurrency INTEGER NOT NULL DEFAULT 1, "
                "ADD COLUMN IF NOT EXISTS detail_concurrency INTEGER NOT NULL DEFAULT 1"
            )
        )
        return

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table("scraper_pacing_settings"):
        return

    if not _has_column("scraper_pacing_settings", "listing_concurrency"):
        op.add_column(
            "scraper_pacing_settings",
            sa.Column(
                "listing_concurrency",
                sa.Integer(),
                nullable=False,
                server_default=sa.text("1"),
            ),
        )
    if not _has_column("scraper_pacing_settings", "detail_concurrency"):
        op.add_column(
            "scraper_pacing_settings",
            sa.Column(
                "detail_concurrency",
                sa.Integer(),
                nullable=False,
                server_default=sa.text("1"),
            ),
        )

    constraints = (
        (
            "ck_scraper_pacing_listing_concurrency",
            "listing_concurrency >= 1 AND listing_concurrency <= 10",
        ),
        (
            "ck_scraper_pacing_detail_concurrency",
            "detail_concurrency >= 1 AND detail_concurrency <= 10",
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
                "DROP COLUMN IF EXISTS listing_concurrency, "
                "DROP COLUMN IF EXISTS detail_concurrency"
            )
        )
        return

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table("scraper_pacing_settings"):
        return

    if bind.dialect.name != "sqlite":
        for name in (
            "ck_scraper_pacing_listing_concurrency",
            "ck_scraper_pacing_detail_concurrency",
        ):
            if _has_check_constraint("scraper_pacing_settings", name):
                op.drop_constraint(name, "scraper_pacing_settings", type_="check")

    for col in ("detail_concurrency", "listing_concurrency"):
        if _has_column("scraper_pacing_settings", col):
            op.drop_column("scraper_pacing_settings", col)
