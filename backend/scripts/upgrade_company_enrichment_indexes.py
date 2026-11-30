"""Idempotently install indexes used by Company enrichment run reads."""

from sqlalchemy import text

from app.database import engine


INDEX_STATEMENTS = (
    "CREATE INDEX IF NOT EXISTS ix_company_enrichment_run_items_run_position "
    "ON company_enrichment_run_items (run_id, position, id) "
    "INCLUDE (company_id)",
    "CREATE INDEX IF NOT EXISTS ix_company_enrichment_run_items_running_identity "
    "ON company_enrichment_run_items "
    "(run_id, started_at DESC, position DESC, id DESC) "
    "INCLUDE (company_id) WHERE status = 'running'",
)


def upgrade_company_enrichment_indexes(db_engine=engine) -> None:
    """Install Company run read indexes on an existing PostgreSQL database."""
    with db_engine.begin() as connection:
        for statement in INDEX_STATEMENTS:
            connection.execute(text(statement))


if __name__ == "__main__":
    upgrade_company_enrichment_indexes()
    print("Company enrichment indexes are current.")
