"""Replace hardcoded source_site IN (...) CHECK constraints with slug-format CHECK constraints.

Revision ID: 0010_source_site_slug_checks
Revises: 0009_browser_budget_lightweight
Create Date: 2026-12-05 14:08:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import context, op

revision = "0010_source_site_slug_checks"
down_revision = "0009_browser_budget_lightweight"
branch_labels = None
depends_on = None

_TARGET_CONSTRAINTS: tuple[tuple[str, str], ...] = (
    ("crawl_dispatch_plans", "ck_crawl_dispatch_plans_source_site"),
    ("source_classifications", "ck_source_classification_source"),
    ("job_source_attribute_projections", "ck_job_source_attribute_projection_source"),
    ("job_source_classification_paths", "ck_job_source_classification_path_source"),
    ("job_source_employment_labels", "ck_job_source_employment_label_source"),
)

_PG_SLUG_CHECK_SQL = "source_site ~ '^[a-z][a-z0-9_]{1,31}$'"
_PORTABLE_SLUG_CHECK_SQL = (
    "source_site IS NOT NULL "
    "AND length(trim(source_site)) >= 2 "
    "AND length(source_site) <= 32 "
    "AND lower(source_site) = source_site"
)
_LEGACY_CHECK_SQL = (
    "source_site IN ('jobsdb', 'ctgoodjobs', 'offertoday', 'jobstreet_sg', 'linkedin')"
)


def _has_table(table_name: str) -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    return inspector.has_table(table_name)


def _has_check_constraint(table_name: str, constraint_name: str) -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table(table_name):
        return False
    return any(
        ck.get("name") == constraint_name
        for ck in inspector.get_check_constraints(table_name)
    )


def _is_offline_mode() -> bool:
    try:
        return bool(context.is_offline_mode())
    except AttributeError:
        return False


def upgrade() -> None:
    if _is_offline_mode():
        for table_name, constraint_name in _TARGET_CONSTRAINTS:
            op.execute(
                sa.text(
                    f"ALTER TABLE {table_name} "
                    f"DROP CONSTRAINT IF EXISTS {constraint_name}"
                )
            )
            op.execute(
                sa.text(
                    f"ALTER TABLE {table_name} "
                    f"ADD CONSTRAINT {constraint_name} CHECK ({_PG_SLUG_CHECK_SQL})"
                )
            )
        op.execute(
            sa.text(
                "ALTER TABLE crawl_job_listings "
                "ALTER COLUMN source_classification_id TYPE VARCHAR(255)"
            )
        )
        return

    bind = op.get_bind()
    dialect_name = bind.dialect.name
    check_sql = _PG_SLUG_CHECK_SQL if dialect_name == "postgresql" else _PORTABLE_SLUG_CHECK_SQL

    for table_name, constraint_name in _TARGET_CONSTRAINTS:
        if not _has_table(table_name):
            continue
        if dialect_name == "postgresql":
            if _has_check_constraint(table_name, constraint_name):
                op.drop_constraint(constraint_name, table_name, type_="check")
            op.create_check_constraint(constraint_name, table_name, check_sql)
        else:
            with op.batch_alter_table(table_name) as batch_op:
                if _has_check_constraint(table_name, constraint_name):
                    batch_op.drop_constraint(constraint_name, type_="check")
                batch_op.create_check_constraint(constraint_name, check_sql)

    if _has_table("crawl_job_listings"):
        if dialect_name == "postgresql":
            op.alter_column(
                "crawl_job_listings",
                "source_classification_id",
                existing_type=sa.String(length=50),
                type_=sa.String(length=255),
                existing_nullable=True,
            )
        else:
            with op.batch_alter_table("crawl_job_listings") as batch_op:
                batch_op.alter_column(
                    "source_classification_id",
                    existing_type=sa.String(length=50),
                    type_=sa.String(length=255),
                    existing_nullable=True,
                )


def downgrade() -> None:
    if _is_offline_mode():
        op.execute(
            sa.text(
                "ALTER TABLE crawl_job_listings "
                "ALTER COLUMN source_classification_id TYPE VARCHAR(50)"
            )
        )
        for table_name, constraint_name in _TARGET_CONSTRAINTS:
            op.execute(
                sa.text(
                    f"ALTER TABLE {table_name} "
                    f"DROP CONSTRAINT IF EXISTS {constraint_name}"
                )
            )
            op.execute(
                sa.text(
                    f"ALTER TABLE {table_name} "
                    f"ADD CONSTRAINT {constraint_name} CHECK ({_LEGACY_CHECK_SQL})"
                )
            )
        return

    bind = op.get_bind()
    dialect_name = bind.dialect.name
    if _has_table("crawl_job_listings"):
        if dialect_name == "postgresql":
            op.alter_column(
                "crawl_job_listings",
                "source_classification_id",
                existing_type=sa.String(length=255),
                type_=sa.String(length=50),
                existing_nullable=True,
            )
        else:
            with op.batch_alter_table("crawl_job_listings") as batch_op:
                batch_op.alter_column(
                    "source_classification_id",
                    existing_type=sa.String(length=255),
                    type_=sa.String(length=50),
                    existing_nullable=True,
                )
    for table_name, constraint_name in _TARGET_CONSTRAINTS:
        if not _has_table(table_name):
            continue
        if dialect_name == "postgresql":
            if _has_check_constraint(table_name, constraint_name):
                op.drop_constraint(constraint_name, table_name, type_="check")
            op.create_check_constraint(constraint_name, table_name, _LEGACY_CHECK_SQL)
        else:
            with op.batch_alter_table(table_name) as batch_op:
                if _has_check_constraint(table_name, constraint_name):
                    batch_op.drop_constraint(constraint_name, type_="check")
                batch_op.create_check_constraint(constraint_name, _LEGACY_CHECK_SQL)
