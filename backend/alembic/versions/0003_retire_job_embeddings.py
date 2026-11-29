"""Retire PostgreSQL job_embeddings table after Meilisearch vector cutover (ADR-0006).

Revision ID: 0003_retire_job_embeddings
Revises: 0002_encrypt_runtime_api_keys
Create Date: 2026-11-29 12:00:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import context, op

revision = "0003_retire_job_embeddings"
down_revision = "0002_encrypt_runtime_api_keys"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if context.is_offline_mode():
        op.execute(sa.text("DROP TABLE IF EXISTS job_embeddings"))
        return

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if inspector.has_table("job_embeddings"):
        op.drop_table("job_embeddings")


def downgrade() -> None:
    # Irreversible retirement by design (ADR-0006): search & similarity vectors
    # live in Meilisearch and can be rebuilt via `python -m scripts.reindex_meilisearch`.
    return
