#!/usr/bin/env python3
"""Safe Alembic migration entrypoint with legacy-schema stamping guard."""

from __future__ import annotations

import argparse
import importlib.util
import io
import logging
import os
import sys
from pathlib import Path

from alembic.config import Config
from sqlalchemy import Connection, Engine, MetaData, create_engine, inspect, text
from sqlalchemy.exc import SQLAlchemyError

from alembic import command

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

import app.models  # noqa: F401  # Register all 44 ORM tables on Base.metadata.
from app.database import Base, engine

logger = logging.getLogger(__name__)

INITIAL_REVISION = "0001_initial"
ALEMBIC_VERSION_TABLE = "alembic_version"
MIGRATION_LOCK_KEY = 72639451028411732
ALEMBIC_INI_PATH = BACKEND_ROOT / "alembic.ini"


class DatabaseMigrationError(RuntimeError):
    """Raised when a target database cannot be safely stamped or migrated."""


def _normalize_postgres_driver_url(url: str) -> str:
    """Fall back to psycopg2 on SQLAlchemy 2.1+ when psycopg (v3) is not installed."""
    if (
        url.startswith("postgresql://")
        and importlib.util.find_spec("psycopg") is None
        and importlib.util.find_spec("psycopg2") is not None
    ):
        return url.replace("postgresql://", "postgresql+psycopg2://", 1)
    return url


def build_alembic_config(
    *,
    database_url: str | None = None,
    connection: Connection | None = None,
    metadata: MetaData | None = None,
    configure_logger: bool = False,
    output_buffer: io.TextIOBase | None = None,
) -> Config:
    """Build an Alembic Config anchored to backend/alembic.ini."""
    cfg = Config(str(ALEMBIC_INI_PATH), stdout=output_buffer)
    cfg.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))
    cfg.attributes["configure_logger"] = configure_logger
    if output_buffer is not None:
        cfg.attributes["output_buffer"] = output_buffer
    if database_url:
        cfg.attributes["database_url"] = _normalize_postgres_driver_url(database_url)
    if connection is not None:
        cfg.attributes["connection"] = connection
    if metadata is not None:
        cfg.attributes["target_metadata"] = metadata
    return cfg


def _read_alembic_versions(connection: Connection) -> list[str]:
    rows = connection.execute(text(f"SELECT version_num FROM {ALEMBIC_VERSION_TABLE}")).scalars()
    return [str(row) for row in rows if row]


def _format_table_mismatch(expected_tables: set[str], actual_tables: set[str]) -> str:
    details: list[str] = []
    missing = sorted(expected_tables - actual_tables)
    unexpected = sorted(actual_tables - expected_tables)
    if missing:
        details.append(f"missing tables: {', '.join(missing)}")
    if unexpected:
        details.append(f"unexpected tables: {', '.join(unexpected)}")
    return "; ".join(details)


def _acquire_advisory_lock(connection: Connection) -> None:
    if connection.dialect.name == "postgresql":
        connection.execute(text(f"SELECT pg_advisory_lock({MIGRATION_LOCK_KEY})"))
        connection.commit()


def _release_advisory_lock(connection: Connection) -> None:
    if connection.dialect.name != "postgresql":
        return
    try:
        if connection.in_transaction():
            connection.rollback()
        connection.execute(text(f"SELECT pg_advisory_unlock({MIGRATION_LOCK_KEY})"))
        connection.commit()
    except SQLAlchemyError as exc:
        logger.warning("Failed to release PostgreSQL migration advisory lock: %s", exc)


def migrate_database(
    *,
    db_engine: Engine | None = None,
    database_url: str | None = None,
    stamp_legacy_if_matching: bool = True,
    force_stamp: bool = False,
    target_revision: str = "head",
    metadata: MetaData | None = None,
) -> str:
    """Migrate a fresh, versioned, or legacy pre-Alembic database to target_revision."""
    expected_metadata = metadata if metadata is not None else Base.metadata
    expected_tables = set(expected_metadata.tables)

    owns_engine = False
    if db_engine is not None:
        active_engine = db_engine
    elif database_url:
        active_engine = create_engine(
            _normalize_postgres_driver_url(database_url),
            pool_pre_ping=True,
        )
        owns_engine = True
    else:
        env_url = os.environ.get("DATABASE_URL", "").strip()
        if env_url:
            active_engine = create_engine(
                _normalize_postgres_driver_url(env_url),
                pool_pre_ping=True,
            )
            owns_engine = True
        else:
            active_engine = engine

    try:
        with active_engine.connect() as connection:
            _acquire_advisory_lock(connection)
            try:
                all_tables = set(inspect(connection).get_table_names())
                has_version_table = ALEMBIC_VERSION_TABLE in all_tables
                recorded_versions = (
                    _read_alembic_versions(connection) if has_version_table else []
                )
                if connection.in_transaction():
                    connection.rollback()

                app_tables = all_tables - {ALEMBIC_VERSION_TABLE}
                alembic_cfg = build_alembic_config(
                    connection=connection,
                    metadata=expected_metadata,
                )

                if recorded_versions or not app_tables:
                    command.upgrade(alembic_cfg, target_revision)
                    return "upgraded"

                if app_tables == expected_tables:
                    if stamp_legacy_if_matching:
                        command.stamp(alembic_cfg, INITIAL_REVISION)
                        command.upgrade(alembic_cfg, target_revision)
                        return "stamped_and_upgraded"
                    if force_stamp:
                        command.stamp(alembic_cfg, INITIAL_REVISION)
                        command.upgrade(alembic_cfg, target_revision)
                        return "force_stamped_and_upgraded"
                    raise DatabaseMigrationError(
                        "Existing unversioned database matches the baseline schema, "
                        "but automatic legacy stamping is disabled. Run "
                        f"`alembic stamp {INITIAL_REVISION}` or pass --force-stamp."
                    )

                if force_stamp:
                    command.stamp(alembic_cfg, INITIAL_REVISION)
                    command.upgrade(alembic_cfg, target_revision)
                    return "force_stamped_and_upgraded"

                mismatch = _format_table_mismatch(expected_tables, app_tables)
                raise DatabaseMigrationError(
                    "Refusing to stamp an unversioned non-empty database whose tables "
                    f"do not match the {INITIAL_REVISION} baseline ({mismatch}). "
                    f"Inspect the schema or run `alembic stamp {INITIAL_REVISION}` / "
                    "re-run with --force-stamp if this database is known-good."
                )
            finally:
                _release_advisory_lock(connection)
    finally:
        if owns_engine:
            active_engine.dispose()


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Apply Alembic migrations with safe legacy-database stamping."
    )
    parser.add_argument(
        "--database-url",
        default=None,
        help="Override DATABASE_URL / settings.database_url.",
    )
    parser.add_argument(
        "--revision",
        default="head",
        help="Target Alembic revision (default: head).",
    )
    parser.add_argument(
        "--no-stamp-legacy",
        action="store_true",
        help="Fail instead of auto-stamping a matching pre-Alembic database.",
    )
    parser.add_argument(
        "--force-stamp",
        action="store_true",
        help=f"Stamp {INITIAL_REVISION} even if existing tables differ from baseline metadata.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    action = migrate_database(
        database_url=args.database_url,
        stamp_legacy_if_matching=not args.no_stamp_legacy,
        force_stamp=args.force_stamp,
        target_revision=args.revision,
    )
    print(f"Database migration completed ({action} -> {args.revision}).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
