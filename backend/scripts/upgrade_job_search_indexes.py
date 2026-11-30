"""Idempotently install the PostgreSQL indexes used by Job Browser search."""

from sqlalchemy import text

from app.database import engine


INDEX_STATEMENTS = (
    "CREATE EXTENSION IF NOT EXISTS pg_trgm",
    "CREATE INDEX IF NOT EXISTS ix_jobs_description_trgm "
    "ON jobs USING gin (description gin_trgm_ops)",
    "CREATE INDEX IF NOT EXISTS ix_jobs_posted_date_active "
    "ON jobs (posted_date) WHERE is_deleted IS FALSE",
)


def upgrade_job_search_indexes(db_engine=engine) -> None:
    with db_engine.begin() as connection:
        for statement in INDEX_STATEMENTS:
            connection.execute(text(statement))


if __name__ == "__main__":
    upgrade_job_search_indexes()
    print("Job Browser search indexes are current.")
