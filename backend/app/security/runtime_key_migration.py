from __future__ import annotations

import logging
from typing import Any

import sqlalchemy as sa

from app.security.secret_cipher import SecretCipher

logger = logging.getLogger(__name__)

RUNTIME_SECRET_COLUMNS: tuple[str, ...] = (
    "anthropic_api_key",
    "gemini_api_key",
    "custom_api_key",
    "zhipu_api_key",
    "company_anthropic_api_key",
    "company_gemini_api_key",
    "company_custom_api_key",
    "company_zhipu_api_key",
)


def encrypt_existing_runtime_api_keys(
    connection: Any,
    secret_key: str | None = None,
) -> int:
    """Encrypt non-empty plaintext API key columns in app_runtime_settings idempotently.

    Returns the number of secret fields encrypted. Safe no-op when no encryption key
    is configured, when the table does not exist, or when all values are already
    encrypted with the `enc:v1:` prefix.
    """
    cipher = SecretCipher(secret_key=secret_key)
    if not cipher.is_configured:
        logger.info(
            "Skipping runtime API key encryption migration because "
            "APP_SECRET_KEY is not configured."
        )
        return 0

    bind = connection.get_bind() if hasattr(connection, "get_bind") else connection
    inspector = sa.inspect(bind)
    if not inspector.has_table("app_runtime_settings"):
        return 0

    existing_columns = {
        column["name"] for column in inspector.get_columns("app_runtime_settings")
    }
    target_columns = [
        column_name
        for column_name in RUNTIME_SECRET_COLUMNS
        if column_name in existing_columns
    ]
    if not target_columns or "id" not in existing_columns:
        return 0

    table = sa.table(
        "app_runtime_settings",
        sa.column("id", sa.Integer),
        *[sa.column(column_name, sa.Text) for column_name in target_columns],
    )

    rows = (
        connection.execute(
            sa.select(
                table.c.id,
                *[table.c[column_name] for column_name in target_columns],
            )
        )
        .mappings()
        .all()
    )

    encrypted_count = 0
    for row in rows:
        updates: dict[str, str] = {}
        for column_name in target_columns:
            raw_value = row[column_name]
            if raw_value is None:
                continue
            text_value = raw_value if isinstance(raw_value, str) else str(raw_value)
            stripped = text_value.strip()
            if not stripped or cipher.is_encrypted(stripped):
                continue
            encrypted = cipher.encrypt(stripped)
            if encrypted is not None and encrypted != raw_value:
                updates[column_name] = encrypted

        if updates:
            connection.execute(
                sa.update(table)
                .where(table.c.id == row["id"])
                .values(**updates)
            )
            encrypted_count += len(updates)

    return encrypted_count
