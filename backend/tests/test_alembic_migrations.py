"""Tests for Alembic baseline migration 0001_initial and scripts/migrate_db.py."""

from __future__ import annotations

import io
import os

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import (
    Column,
    Index,
    Integer,
    MetaData,
    String,
    Table,
    create_engine,
    inspect,
    text,
)
from sqlalchemy.engine import make_url

import app.models  # noqa: F401
from alembic import command
from app.database import Base
from app.job_intelligence.source_attributes import EMPLOYMENT_TYPE_SEEDS
from app.models.source_job_attributes import EmploymentType
from scripts.migrate_db import (
    ALEMBIC_VERSION_TABLE,
    INITIAL_REVISION,
    DatabaseMigrationError,
    build_alembic_config,
    migrate_database,
)
from tests.db_test_helpers import bootstrap_database, ensure_schema_indexes

HEAD_REVISION = "0011_linkedin_social_capture"
assert len(HEAD_REVISION) <= 32  # alembic_version.version_num is VARCHAR(32) on PostgreSQL

RETIRED_UPGRADE_INDEX_NAMES = (
    "ix_enrichment_runs_terminal_completed",
    "ix_enrichment_run_items_excluded_run_position",
    "ix_enrichment_run_items_run_status_position",
    "ix_company_enrichment_run_items_run_position",
    "ix_company_enrichment_run_items_running_identity",
    "ix_companies_pending_created",
    "ix_companies_ready_created",
    "ix_jobs_description_trgm",
    "ix_jobs_posted_date_active",
)


def _sqlite_migration_metadata() -> MetaData:
    metadata = MetaData()
    EmploymentType.__table__.to_metadata(metadata)
    probe = Table(
        "migration_probe",
        metadata,
        Column("id", Integer, primary_key=True),
        Column("label", String(64), nullable=False),
    )
    Index("ix_migration_probe_label", probe.c.label)
    return metadata


def _read_versions(engine) -> list[str]:
    with engine.connect() as connection:
        return list(
            connection.execute(
                text(f"SELECT version_num FROM {ALEMBIC_VERSION_TABLE}")
            ).scalars()
        )


def test_alembic_config_and_initial_revision_are_valid() -> None:
    cfg = build_alembic_config()
    scripts = ScriptDirectory.from_config(cfg)

    assert scripts.get_heads() == [HEAD_REVISION]
    assert scripts.get_bases() == [INITIAL_REVISION]
    initial = scripts.get_revision(INITIAL_REVISION)
    assert initial is not None
    assert initial.revision == INITIAL_REVISION
    assert initial.down_revision is None
    assert len(Base.metadata.tables) == 53
    assert "browser_worker_slot_leases" in Base.metadata.tables
    assert "job_embeddings" not in Base.metadata.tables
    assert "event_outbox" not in Base.metadata.tables
    assert "canonical_employers" in Base.metadata.tables
    assert "company_industries" in Base.metadata.tables
    assert "social_hiring_posts" in Base.metadata.tables
    assert "social_hiring_leads" in Base.metadata.tables
    assert "social_post_job_evidence" in Base.metadata.tables
    assert "social_capture_configs" in Base.metadata.tables
    assert "social_capture_runs" in Base.metadata.tables
    assert "linkedin_keyword_entries" in Base.metadata.tables
    assert "linkedin_keyword_csv_reviews" in Base.metadata.tables
    assert "linkedin_keyword_mutation_logs" in Base.metadata.tables


def test_initial_migration_offline_sql_covers_all_44_tables_extensions_and_indexes() -> None:
    upgrade_buffer = io.StringIO()
    upgrade_cfg = build_alembic_config(
        database_url="postgresql://admin:dev_password@localhost:5432/jobsdb",
        output_buffer=upgrade_buffer,
    )
    command.upgrade(upgrade_cfg, "head", sql=True)
    upgrade_sql = upgrade_buffer.getvalue()

    assert "CREATE EXTENSION IF NOT EXISTS vector" in upgrade_sql
    assert "CREATE EXTENSION IF NOT EXISTS pg_trgm" in upgrade_sql
    for table_name in Base.metadata.tables:
        assert f"CREATE TABLE {table_name}" in upgrade_sql
    for index_name in RETIRED_UPGRADE_INDEX_NAMES:
        assert index_name in upgrade_sql

    downgrade_buffer = io.StringIO()
    downgrade_cfg = build_alembic_config(
        database_url="postgresql://admin:dev_password@localhost:5432/jobsdb",
        output_buffer=downgrade_buffer,
    )
    command.downgrade(downgrade_cfg, f"{HEAD_REVISION}:base", sql=True)
    downgrade_sql = downgrade_buffer.getvalue()
    for table_name in Base.metadata.tables:
        assert f"DROP TABLE {table_name}" in downgrade_sql


def test_migrate_database_fresh_db_creates_tables_seeds_employment_types_and_downgrades() -> None:
    engine = create_engine("sqlite:///:memory:")
    metadata = _sqlite_migration_metadata()

    action = migrate_database(db_engine=engine, metadata=metadata)
    rerun_action = migrate_database(db_engine=engine, metadata=metadata)

    assert action == "upgraded"
    assert rerun_action == "upgraded"
    assert set(inspect(engine).get_table_names()) == {
        *metadata.tables.keys(),
        ALEMBIC_VERSION_TABLE,
    }
    assert _read_versions(engine) == [HEAD_REVISION]

    table = metadata.tables["employment_types"]
    with engine.connect() as connection:
        rows = [
            tuple(row)
            for row in connection.execute(
                table.select().order_by(table.c.sort_order)
            ).all()
        ]
    assert rows == list(EMPLOYMENT_TYPE_SEEDS)

    with engine.connect() as connection:
        downgrade_cfg = build_alembic_config(connection=connection, metadata=metadata)
        command.downgrade(downgrade_cfg, "base")

    remaining = set(inspect(engine).get_table_names()) - {ALEMBIC_VERSION_TABLE}
    assert remaining == set()
    assert _read_versions(engine) == []


def test_migrate_database_stamps_matching_legacy_schema_without_alembic_version() -> None:
    engine = create_engine("sqlite:///:memory:")
    metadata = _sqlite_migration_metadata()
    metadata.create_all(engine)
    probe = metadata.tables["migration_probe"]
    with engine.begin() as connection:
        connection.execute(probe.insert(), {"id": 1, "label": "preserved-legacy-row"})

    assert ALEMBIC_VERSION_TABLE not in inspect(engine).get_table_names()

    action = migrate_database(db_engine=engine, metadata=metadata)

    assert action == "stamped_and_upgraded"
    assert _read_versions(engine) == [HEAD_REVISION]
    with engine.connect() as connection:
        labels = list(
            connection.execute(probe.select().with_only_columns(probe.c.label)).scalars()
        )
    assert labels == ["preserved-legacy-row"]


def test_migrate_database_rejects_mismatched_legacy_schema_unless_force_stamp() -> None:
    engine = create_engine("sqlite:///:memory:")
    metadata = _sqlite_migration_metadata()
    with engine.begin() as connection:
        connection.execute(text('CREATE TABLE "stray_legacy_table" (id INTEGER PRIMARY KEY)'))

    with pytest.raises(DatabaseMigrationError, match="missing tables.*unexpected tables"):
        migrate_database(db_engine=engine, metadata=metadata)

    assert ALEMBIC_VERSION_TABLE not in inspect(engine).get_table_names()

    action = migrate_database(
        db_engine=engine,
        metadata=metadata,
        force_stamp=True,
    )
    assert action == "force_stamped_and_upgraded"
    assert _read_versions(engine) == [HEAD_REVISION]


def test_migrate_database_refuses_legacy_stamp_when_auto_stamp_disabled() -> None:
    engine = create_engine("sqlite:///:memory:")
    metadata = _sqlite_migration_metadata()
    metadata.create_all(engine)

    with pytest.raises(DatabaseMigrationError, match="automatic legacy stamping is disabled"):
        migrate_database(
            db_engine=engine,
            metadata=metadata,
            stamp_legacy_if_matching=False,
        )

    assert ALEMBIC_VERSION_TABLE not in inspect(engine).get_table_names()


def test_bootstrap_helper_ignores_alembic_version_and_ensure_schema_indexes_is_idempotent() -> None:
    engine = create_engine("sqlite:///:memory:")
    metadata = _sqlite_migration_metadata()

    migrate_database(db_engine=engine, metadata=metadata)
    bootstrap_database(db_engine=engine, metadata=metadata)

    with engine.begin() as connection:
        connection.execute(text("DROP INDEX IF EXISTS ix_migration_probe_label"))
    before_indexes = {idx["name"] for idx in inspect(engine).get_indexes("migration_probe")}
    assert "ix_migration_probe_label" not in before_indexes

    ensure_schema_indexes(engine, metadata=metadata)
    ensure_schema_indexes(engine, metadata=metadata)

    after_indexes = {idx["name"] for idx in inspect(engine).get_indexes("migration_probe")}
    assert "ix_migration_probe_label" in after_indexes


def test_disposable_postgres_migrate_fresh_and_legacy_stamp() -> None:
    database_url = (
        os.getenv("SCHEMA_BOOTSTRAP_POSTGRES_TEST_URL", "").strip()
        or os.getenv("JOB_INTELLIGENCE_TEST_DATABASE_URL", "").strip()
    )
    if not database_url:
        pytest.skip("No disposable *_test PostgreSQL URL is configured")
    database_name = make_url(database_url).database
    if database_name is None or not database_name.endswith("_test"):
        raise RuntimeError("PostgreSQL migration test requires a *_test database")

    engine = create_engine(database_url, pool_pre_ping=True)
    try:
        with engine.begin() as connection:
            connection.execute(text("DROP SCHEMA public CASCADE"))
            connection.execute(text("CREATE SCHEMA public"))

        action = migrate_database(db_engine=engine)
        assert action == "upgraded"
        assert set(inspect(engine).get_table_names()) == {
            *Base.metadata.tables.keys(),
            ALEMBIC_VERSION_TABLE,
        }
        assert _read_versions(engine) == [HEAD_REVISION]

        with engine.connect() as connection:
            extensions = set(
                connection.execute(
                    text(
                        "SELECT extname FROM pg_extension "
                        "WHERE extname IN ('vector', 'pg_trgm')"
                    )
                ).scalars()
            )
            employment_rows = [
                tuple(row)
                for row in connection.execute(
                    EmploymentType.__table__.select().order_by(
                        EmploymentType.__table__.c.sort_order
                    )
                ).all()
            ]
        assert extensions == {"vector", "pg_trgm"}
        assert employment_rows == list(EMPLOYMENT_TYPE_SEEDS)

        with engine.begin() as connection:
            connection.execute(text(f"DROP TABLE {ALEMBIC_VERSION_TABLE}"))

        legacy_action = migrate_database(db_engine=engine)
        assert legacy_action == "stamped_and_upgraded"
        assert _read_versions(engine) == [HEAD_REVISION]

        with engine.connect() as connection:
            downgrade_cfg = build_alembic_config(connection=connection)
            command.downgrade(downgrade_cfg, "base")
        assert set(inspect(engine).get_table_names()) - {ALEMBIC_VERSION_TABLE} == set()
    finally:
        with engine.begin() as connection:
            connection.execute(text("DROP SCHEMA public CASCADE"))
            connection.execute(text("CREATE SCHEMA public"))
        engine.dispose()
