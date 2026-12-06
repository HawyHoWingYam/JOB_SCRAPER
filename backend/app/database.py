from typing import Any

from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker, declarative_base
from app.config import settings

DEFAULT_PG_POOL_RECYCLE_SECONDS = 1800
DEFAULT_PG_POOL_TIMEOUT_SECONDS = 10


def should_echo_sql(*, debug: bool, sqlalchemy_echo: bool) -> bool:
    """Keep auto-reload/debug separate from SQL trace logging."""
    return sqlalchemy_echo


def build_engine_kwargs(
    database_url: str,
    *,
    settings_obj=settings,
) -> dict[str, Any]:
    """Build SQLAlchemy create_engine kwargs with safe PostgreSQL pool timeouts."""
    kwargs: dict[str, Any] = {
        "echo": should_echo_sql(
            debug=settings_obj.debug,
            sqlalchemy_echo=settings_obj.sqlalchemy_echo,
        ),
        "pool_pre_ping": True,  # Verify connections before using them
    }
    try:
        backend_name = make_url(database_url).get_backend_name()
    except Exception:  # noqa: BLE001
        backend_name = ""

    if backend_name != "sqlite":
        kwargs["pool_size"] = settings_obj.db_pool_size
        kwargs["max_overflow"] = settings_obj.db_max_overflow
    if backend_name == "postgresql":
        kwargs["pool_recycle"] = DEFAULT_PG_POOL_RECYCLE_SECONDS
        kwargs["pool_timeout"] = DEFAULT_PG_POOL_TIMEOUT_SECONDS
    return kwargs


# Create database engine
engine = create_engine(
    settings.database_url,
    **build_engine_kwargs(settings.database_url, settings_obj=settings),
)

# Create session factory
SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine,
)

# Base class for ORM models
Base = declarative_base()


def get_db():
    """Dependency for FastAPI to inject database session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
