"""Idempotently install PostgreSQL indexes used by AI run reads."""

from sqlalchemy import text

from app.database import engine


INDEX_STATEMENTS = (
    "CREATE INDEX IF NOT EXISTS ix_enrichment_runs_terminal_completed "
    "ON enrichment_runs (completed_at DESC, created_at DESC, id DESC) "
    "WHERE status IN ('completed', 'completed_with_failures', 'completed_with_exclusions')",
    "CREATE INDEX IF NOT EXISTS ix_enrichment_run_items_excluded_run_position "
    "ON enrichment_run_items (run_id, position, id) INCLUDE (job_id) "
    "WHERE status = 'excluded'",
    "CREATE INDEX IF NOT EXISTS ix_enrichment_run_items_run_status_position "
    "ON enrichment_run_items (run_id, status, position, id)",
)


def upgrade_ai_enrichment_indexes(db_engine=engine) -> None:
    """Install AI summary indexes on an existing PostgreSQL database."""
    with db_engine.begin() as connection:
        for statement in INDEX_STATEMENTS:
            connection.execute(text(statement))


if __name__ == "__main__":
    upgrade_ai_enrichment_indexes()
    print("AI enrichment indexes are current.")
