"""Production reads over the ambiguous retained-path cohort in an empty *_test DB.

Bootstrap intentionally rejects a non-empty target. The caller owns creating
and removing this disposable database after the process stops; startup never
silently clears previous data.
"""

from contextlib import asynccontextmanager
from pathlib import Path
import sys

from fastapi import FastAPI
from sqlalchemy.engine import make_url
import uvicorn


def create_app():
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
    from app.config import settings

    if not (make_url(settings.database_url).database or "").endswith("_test"):
        raise RuntimeError("Classification smoke API requires a dedicated *_test database")
    from app.api.jobs import router
    from app.api.internal_recommendations import get_similar_jobs_internal
    from app.database import SessionLocal, engine
    from tests.db_test_helpers import bootstrap_database
    from tests.test_classification_facet_catalog import seed_catalog

    @asynccontextmanager
    async def lifespan(_app):
        bootstrap_database(db_engine=engine)
        with SessionLocal() as db:
            seed_catalog(db, repeats=60)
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

    @app.get("/health")
    def health():
        return {"status": "healthy", "service": "classification-facet-smoke-api"}

    return app


if __name__ == "__main__":
    uvicorn.run(create_app(), host="0.0.0.0", port=8011)
