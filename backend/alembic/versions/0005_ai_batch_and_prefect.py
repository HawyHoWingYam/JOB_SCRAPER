"""AI batch execution metadata, Prefect flow run linkage, and event_outbox retirement.

Revision ID: 0005_ai_batch_and_prefect
Revises: 0004_multi_region_employer
Create Date: 2026-11-29 15:00:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import context, op

revision = "0005_ai_batch_and_prefect"
down_revision = "0004_multi_region_employer"
branch_labels = None
depends_on = None

EXECUTION_MODE_CHECK_SQL = "execution_mode IN ('interactive', 'batch')"
ENRICHMENT_RUN_TABLES: tuple[str, ...] = (
    "enrichment_runs",
    "company_enrichment_runs",
)


def _index_names(inspector: sa.Inspector, table_name: str) -> set[str]:
    return {
        str(idx["name"])
        for idx in inspector.get_indexes(table_name)
        if idx.get("name")
    }


def _emit_offline_upgrade_sql() -> None:
    op.execute(
        sa.text(
            "ALTER TABLE crawl_jobs ADD COLUMN IF NOT EXISTS prefect_flow_run_id VARCHAR(64)"
        )
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_crawl_jobs_prefect_flow_run_id "
            "ON crawl_jobs (prefect_flow_run_id)"
        )
    )

    for table_name in ENRICHMENT_RUN_TABLES:
        constraint_name = f"ck_{table_name}_execution_mode"
        op.execute(
            sa.text(
                f"ALTER TABLE {table_name} "
                "ADD COLUMN IF NOT EXISTS execution_mode VARCHAR(20) NOT NULL DEFAULT 'interactive'"
            )
        )
        op.execute(
            sa.text(
                f"ALTER TABLE {table_name} DROP CONSTRAINT IF EXISTS {constraint_name}"
            )
        )
        op.execute(
            sa.text(
                f"ALTER TABLE {table_name} ADD CONSTRAINT {constraint_name} "
                f"CHECK ({EXECUTION_MODE_CHECK_SQL})"
            )
        )
        op.execute(
            sa.text(
                f"ALTER TABLE {table_name} "
                "ADD COLUMN IF NOT EXISTS provider_batch_id VARCHAR(255)"
            )
        )
        op.execute(
            sa.text(
                f"CREATE INDEX IF NOT EXISTS ix_{table_name}_provider_batch_id "
                f"ON {table_name} (provider_batch_id)"
            )
        )
        op.execute(
            sa.text(
                f"ALTER TABLE {table_name} "
                "ADD COLUMN IF NOT EXISTS prefect_flow_run_id VARCHAR(64)"
            )
        )
        op.execute(
            sa.text(
                f"CREATE INDEX IF NOT EXISTS ix_{table_name}_prefect_flow_run_id "
                f"ON {table_name} (prefect_flow_run_id)"
            )
        )

    op.execute(sa.text("DROP TABLE IF EXISTS event_outbox"))


def _emit_offline_downgrade_sql() -> None:
    op.execute(
        sa.text(
            "CREATE TABLE IF NOT EXISTS event_outbox ("
            "id SERIAL PRIMARY KEY, "
            "topic VARCHAR(100) NOT NULL, "
            "aggregate_type VARCHAR(100) NOT NULL, "
            "aggregate_id VARCHAR(100) NOT NULL, "
            "event_type VARCHAR(100) NOT NULL, "
            "source_service VARCHAR(100) NOT NULL DEFAULT 'outbox-publisher', "
            "payload JSON NOT NULL, "
            "status VARCHAR(32) NOT NULL DEFAULT 'pending', "
            "attempt_count INTEGER NOT NULL DEFAULT 0, "
            "available_at TIMESTAMPTZ NOT NULL DEFAULT now(), "
            "published_at TIMESTAMPTZ, "
            "last_error TEXT, "
            "created_at TIMESTAMPTZ NOT NULL DEFAULT now()"
            ")"
        )
    )
    for index_name, col_name in (
        ("ix_event_outbox_aggregate_id", "aggregate_id"),
        ("ix_event_outbox_status", "status"),
        ("ix_event_outbox_available_at", "available_at"),
        ("ix_event_outbox_created_at", "created_at"),
    ):
        op.execute(
            sa.text(
                f"CREATE INDEX IF NOT EXISTS {index_name} ON event_outbox ({col_name})"
            )
        )

    for table_name in reversed(ENRICHMENT_RUN_TABLES):
        constraint_name = f"ck_{table_name}_execution_mode"
        op.execute(
            sa.text(f"DROP INDEX IF EXISTS ix_{table_name}_prefect_flow_run_id")
        )
        op.execute(
            sa.text(f"DROP INDEX IF EXISTS ix_{table_name}_provider_batch_id")
        )
        op.execute(
            sa.text(
                f"ALTER TABLE {table_name} DROP CONSTRAINT IF EXISTS {constraint_name}"
            )
        )
        for col_name in ("prefect_flow_run_id", "provider_batch_id", "execution_mode"):
            op.execute(
                sa.text(
                    f"ALTER TABLE {table_name} DROP COLUMN IF EXISTS {col_name}"
                )
            )

    op.execute(sa.text("DROP INDEX IF EXISTS ix_crawl_jobs_prefect_flow_run_id"))
    op.execute(
        sa.text("ALTER TABLE crawl_jobs DROP COLUMN IF EXISTS prefect_flow_run_id")
    )


def upgrade() -> None:
    if context.is_offline_mode():
        _emit_offline_upgrade_sql()
        return

    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if inspector.has_table("crawl_jobs"):
        crawl_job_columns = {col["name"] for col in inspector.get_columns("crawl_jobs")}
        if "prefect_flow_run_id" not in crawl_job_columns:
            op.add_column(
                "crawl_jobs",
                sa.Column("prefect_flow_run_id", sa.String(length=64), nullable=True),
            )
        if "ix_crawl_jobs_prefect_flow_run_id" not in _index_names(
            inspector, "crawl_jobs"
        ):
            op.create_index(
                "ix_crawl_jobs_prefect_flow_run_id",
                "crawl_jobs",
                ["prefect_flow_run_id"],
            )

    for table_name in ENRICHMENT_RUN_TABLES:
        if not inspector.has_table(table_name):
            continue
        columns = {col["name"] for col in inspector.get_columns(table_name)}
        if "execution_mode" not in columns:
            op.add_column(
                table_name,
                sa.Column(
                    "execution_mode",
                    sa.String(length=20),
                    nullable=False,
                    server_default=sa.text("'interactive'"),
                ),
            )
        if "provider_batch_id" not in columns:
            op.add_column(
                table_name,
                sa.Column("provider_batch_id", sa.String(length=255), nullable=True),
            )
        if "prefect_flow_run_id" not in columns:
            op.add_column(
                table_name,
                sa.Column("prefect_flow_run_id", sa.String(length=64), nullable=True),
            )

        if bind.dialect.name == "postgresql":
            constraint_name = f"ck_{table_name}_execution_mode"
            op.execute(
                sa.text(
                    f"ALTER TABLE {table_name} DROP CONSTRAINT IF EXISTS {constraint_name}"
                )
            )
            op.create_check_constraint(
                constraint_name,
                table_name,
                EXECUTION_MODE_CHECK_SQL,
            )

        indexes = _index_names(inspector, table_name)
        for index_name, col_name in (
            (f"ix_{table_name}_provider_batch_id", "provider_batch_id"),
            (f"ix_{table_name}_prefect_flow_run_id", "prefect_flow_run_id"),
        ):
            if index_name not in indexes:
                op.create_index(index_name, table_name, [col_name])

    if inspector.has_table("event_outbox"):
        op.drop_table("event_outbox")


def downgrade() -> None:
    if context.is_offline_mode():
        _emit_offline_downgrade_sql()
        return

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    has_crawl_jobs = inspector.has_table("crawl_jobs")

    if has_crawl_jobs and not inspector.has_table("event_outbox"):
        op.create_table(
            "event_outbox",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("topic", sa.String(length=100), nullable=False),
            sa.Column("aggregate_type", sa.String(length=100), nullable=False),
            sa.Column("aggregate_id", sa.String(length=100), nullable=False),
            sa.Column("event_type", sa.String(length=100), nullable=False),
            sa.Column(
                "source_service",
                sa.String(length=100),
                nullable=False,
                server_default=sa.text("'outbox-publisher'"),
            ),
            sa.Column("payload", sa.JSON(), nullable=False),
            sa.Column(
                "status",
                sa.String(length=32),
                nullable=False,
                server_default=sa.text("'pending'"),
            ),
            sa.Column(
                "attempt_count",
                sa.Integer(),
                nullable=False,
                server_default=sa.text("0"),
            ),
            sa.Column(
                "available_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
            sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("last_error", sa.Text(), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
        )
        for index_name, col_name in (
            ("ix_event_outbox_aggregate_id", "aggregate_id"),
            ("ix_event_outbox_status", "status"),
            ("ix_event_outbox_available_at", "available_at"),
            ("ix_event_outbox_created_at", "created_at"),
        ):
            op.create_index(index_name, "event_outbox", [col_name])

    for table_name in reversed(ENRICHMENT_RUN_TABLES):
        if not inspector.has_table(table_name):
            continue
        indexes = _index_names(inspector, table_name)
        for index_name in (
            f"ix_{table_name}_prefect_flow_run_id",
            f"ix_{table_name}_provider_batch_id",
        ):
            if index_name in indexes:
                op.drop_index(index_name, table_name=table_name)
        if bind.dialect.name == "postgresql":
            constraint_name = f"ck_{table_name}_execution_mode"
            op.execute(
                sa.text(
                    f"ALTER TABLE {table_name} DROP CONSTRAINT IF EXISTS {constraint_name}"
                )
            )
        columns = {col["name"] for col in inspector.get_columns(table_name)}
        for col_name in ("prefect_flow_run_id", "provider_batch_id", "execution_mode"):
            if col_name in columns:
                op.drop_column(table_name, col_name)

    if has_crawl_jobs:
        indexes = _index_names(inspector, "crawl_jobs")
        if "ix_crawl_jobs_prefect_flow_run_id" in indexes:
            op.drop_index("ix_crawl_jobs_prefect_flow_run_id", table_name="crawl_jobs")
        columns = {col["name"] for col in inspector.get_columns("crawl_jobs")}
        if "prefect_flow_run_id" in columns:
            op.drop_column("crawl_jobs", "prefect_flow_run_id")
