"""Owned Company workflow with controlled initial actual list delivery."""

import asyncio
from contextlib import asynccontextmanager

from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy.engine import make_url


def create_app():
    from app.config import settings

    if not (make_url(settings.database_url).database or "").endswith("_test"):
        raise RuntimeError("Company readiness requires a dedicated *_test database")
    from tests.e2e.company_description_smoke_api import create_app as base_app
    from tests.test_search_export_worker_ownership import snapshot
    from app.database import SessionLocal, engine
    from app.services.ai_runtime_settings_service import AIRuntimeSettingsService

    app = base_app()
    original_lifespan = app.router.lifespan_context

    @asynccontextmanager
    async def lifespan(application):
        async with original_lifespan(application):
            with SessionLocal() as db:
                AIRuntimeSettingsService(db).get_or_create()
                db.commit()
            yield

    app.router.lifespan_context = lifespan
    released = asyncio.Event()
    state = {"armed": False, "entered": False, "expired": False, "failed": False}
    commands = []

    @app.middleware("http")
    async def controlled_delivery(request, call_next):
        held = request.method == "GET" and request.url.path == "/api/companies" and state["armed"]
        if request.method == "POST" and request.url.path == "/api/companies/enrichment-runs":
            commands.append(await request.json())
        response = await call_next(request)
        if held:
            state["entered"] = True
            try:
                await asyncio.wait_for(released.wait(), 15)
            except TimeoutError:
                state["expired"] = True
            if state["failed"]:
                return JSONResponse(status_code=503, content={"detail": "Controlled initial Company delivery failure"})
        return response

    class Control(BaseModel):
        failed: bool = False

    @app.post("/api/test/company-readiness/hold")
    async def arm(control: Control):
        assert not state["entered"] or released.is_set()
        released.clear()
        state.update(armed=True, entered=False, expired=False, failed=control.failed)
        return state

    @app.post("/api/test/company-readiness/release")
    async def release():
        state["armed"] = False
        released.set()
        return {"released": True}

    @app.get("/api/test/company-readiness/state")
    async def held_state():
        return {**state, "released": released.is_set()}

    @app.get("/api/test/company-readiness/evidence")
    def evidence():
        return {"snapshot": snapshot(engine), "commands": commands}

    return app
