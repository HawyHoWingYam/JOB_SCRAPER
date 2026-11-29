"""Actual salary search routes over an owned empty PostgreSQL test database."""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from sqlalchemy.engine import make_url


def create_app():
    from app.config import settings

    if not (make_url(settings.database_url).database or "").endswith("_test"):
        raise RuntimeError("Salary smoke API requires a dedicated *_test database")
    from app.api.jobs import router
    from app.api.internal_recommendations import get_similar_jobs_internal
    from app.database import SessionLocal, engine
    from tests.db_test_helpers import bootstrap_database
    from tests.test_salary_search_ranges import seed_salary_jobs, snapshot

    @asynccontextmanager
    async def lifespan(_app):
        bootstrap_database(db_engine=engine)
        with SessionLocal() as db:
            seed_salary_jobs(db)
            db.commit()
        try:
            yield
        finally:
            engine.dispose()

    app = FastAPI(lifespan=lifespan)
    app.include_router(router, prefix="/api")
    app.add_api_route("/api/jobs/{job_id}/similar", get_similar_jobs_internal, methods=["GET"])

    @app.get("/api/capabilities")
    def capabilities():
        return {"search": {"semantic": {"available": False}, "hybrid": {"available": False}},
                "recommendations": {"similar_jobs": {"available": True}}}

    @app.get("/api/test/salary-state")
    def state():
        with SessionLocal() as db:
            return snapshot(db)

    @app.get("/health")
    def health():
        return {"service": "salary-range-smoke-api"}

    return app
