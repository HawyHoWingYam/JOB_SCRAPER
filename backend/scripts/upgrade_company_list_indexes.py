"""Idempotently install indexes used by Company status list reads."""

from sqlalchemy import text

from app.database import engine
from app.utils.company_descriptions import COMPANY_DESCRIPTION_WHITESPACE


_DESCRIPTION_EMPTY = (
    "length(trim(coalesce(ai_description, ''), "
    f"'{COMPANY_DESCRIPTION_WHITESPACE}')) <= 0"
)
_DESCRIPTION_PRESENT = (
    "length(trim(coalesce(ai_description, ''), "
    f"'{COMPANY_DESCRIPTION_WHITESPACE}')) > 0"
)

INDEX_STATEMENTS = (
    "CREATE INDEX IF NOT EXISTS ix_companies_pending_created "
    "ON companies (created_at DESC, id DESC) "
    "WHERE is_deleted IS FALSE AND "
    f"{_DESCRIPTION_EMPTY}",
    "CREATE INDEX IF NOT EXISTS ix_companies_ready_created "
    "ON companies (created_at DESC, id DESC) "
    "WHERE is_deleted IS FALSE AND "
    f"{_DESCRIPTION_PRESENT}",
)


def upgrade_company_list_indexes(db_engine=engine) -> None:
    """Install Company status-list indexes on an existing PostgreSQL database."""
    with db_engine.begin() as connection:
        for statement in INDEX_STATEMENTS:
            connection.execute(text(statement))


if __name__ == "__main__":
    upgrade_company_list_indexes()
    print("Company list indexes are current.")
