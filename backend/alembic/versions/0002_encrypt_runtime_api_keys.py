"""Encrypt legacy plaintext LLM API keys in app_runtime_settings.

Revision ID: 0002_encrypt_runtime_api_keys
Revises: 0001_initial
Create Date: 2026-11-29 11:42:00.000000
"""

from __future__ import annotations

from alembic import context, op

from app.security.runtime_key_migration import encrypt_existing_runtime_api_keys

revision = "0002_encrypt_runtime_api_keys"
down_revision = "0001_initial"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if context.is_offline_mode():
        return
    encrypt_existing_runtime_api_keys(op.get_bind())


def downgrade() -> None:
    # Irreversible by design: never downgrade encrypted secrets back to plaintext.
    return
