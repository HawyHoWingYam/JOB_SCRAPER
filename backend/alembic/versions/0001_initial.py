"""Initial baseline schema covering all 44 ORM tables, PG extensions, and seeds.

Revision ID: 0001_initial
Revises:
Create Date: 2026-11-29 00:00:00.000000

"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.schema import CreateIndex, CreateTable, DropTable

import app.models  # noqa: F401  # Register all 44 ORM tables on Base.metadata.
from alembic import context, op
from app.database import Base
from app.job_intelligence.source_attributes import reconcile_employment_type_registry

# revision identifiers, used by Alembic.
revision: str = "0001_initial"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _resolve_metadata() -> sa.MetaData:
    configured = op.get_context().opts.get("target_metadata")
    if isinstance(configured, sa.MetaData):
        return configured
    return Base.metadata


def upgrade() -> None:
    """Create PostgreSQL extensions, all baseline tables/indexes, and canonical seeds."""
    migration_context = op.get_context()
    metadata = _resolve_metadata()

    if migration_context.dialect.name == "postgresql":
        op.execute(sa.text("CREATE EXTENSION IF NOT EXISTS vector"))
        op.execute(sa.text("CREATE EXTENSION IF NOT EXISTS pg_trgm"))

    if context.is_offline_mode():
        for table in metadata.sorted_tables:
            op.execute(CreateTable(table))
            for index in sorted(table.indexes, key=lambda idx: idx.name or ""):
                op.execute(CreateIndex(index))
        return

    bind = op.get_bind()
    metadata.create_all(bind=bind, checkfirst=True)

    if "employment_types" in metadata.tables:
        reconcile_employment_type_registry(bind, allow_unknown_codes=False)


def downgrade() -> None:
    """Drop all baseline tables cleanly in reverse dependency order."""
    metadata = _resolve_metadata()

    if context.is_offline_mode():
        for table in reversed(metadata.sorted_tables):
            op.execute(DropTable(table))
        return

    bind = op.get_bind()
    metadata.drop_all(bind=bind, checkfirst=True)
