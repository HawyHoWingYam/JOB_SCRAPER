"""Public Job Detail evidence states on isolated PostgreSQL."""
import os
from uuid import UUID

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, inspect, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker

from app.api import jobs as jobs_api
from app.api.internal_recommendations import get_similar_jobs_internal
from app.database import Base, get_db
from app.job_intelligence.source_attributes import (
    reconcile_employment_type_registry,
    SourceJobAttributes,
)
from app.models.current_taxonomy import CurrentJobSkillMention
from app.models.source_job_attributes import JobSourceAttributeProjection
from e2e.job_detail_evidence_smoke_api import (
    evidence,
    evidence_snapshot,
    manual_command,
    seed_evidence_state,
)


@pytest.fixture()
def evidence_client():
    raw_url = os.getenv("JOB_INTELLIGENCE_TEST_DATABASE_URL")
    if not raw_url:
        pytest.skip("JOB_INTELLIGENCE_TEST_DATABASE_URL is not configured")
    url = make_url(raw_url)
    if not (url.database or "").endswith("_test"):
        raise RuntimeError("Evidence tests require a guarded *_test DB")
    engine = create_engine(url)
    assert inspect(engine).get_table_names() == [], "Expected an empty owned test DB"
    with engine.begin() as connection:
        connection.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        connection.execute(text("CREATE EXTENSION IF NOT EXISTS pg_trgm"))
    Base.metadata.create_all(engine)
    with engine.begin() as connection:
        reconcile_employment_type_registry(connection, allow_unknown_codes=False)
    factory = sessionmaker(bind=engine)
    with factory() as db:
        identities = seed_evidence_state(db)
        db.commit()

    def override_db():
        with factory() as db:
            yield db

    app = FastAPI()
    app.include_router(jobs_api.router, prefix="/api")
    app.add_api_route(
        "/api/jobs/{job_id}/similar", get_similar_jobs_internal, methods=["GET"]
    )
    app.dependency_overrides[get_db] = override_db
    try:
        with TestClient(app) as client:
            yield client, factory, identities
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


def test_manual_employment_types_survive_actual_create_read_and_edit_without_source_projection(
    evidence_client,
):
    client, factory, ids = evidence_client
    payload = manual_command(ids["manual_company"])
    payload["title"] = "New structured Manual role"
    created = client.post(
        "/api/jobs/manual",
        json=payload,
        headers={"Idempotency-Key": "evidence-manual-create"},
    )
    assert created.status_code == 200
    assert [x["code"] for x in created.json()["employment_types"]] == [
        "full_time",
        "permanent",
    ]
    identity = created.json()["id"]
    assert (
        client.get(f"/api/jobs/{identity}").json()["employment_types"]
        == created.json()["employment_types"]
    )
    payload["employment_type_codes"] = ["part_time"]
    edited = client.patch(
        f"/api/jobs/manual/{identity}",
        json=payload,
        headers={"Idempotency-Key": "evidence-manual-edit"},
    )
    assert edited.status_code == 200
    assert [x["code"] for x in edited.json()["employment_types"]] == ["part_time"]
    with factory() as db:
        assert db.get(JobSourceAttributeProjection, UUID(identity)) is None


def test_candidate_only_and_stale_detail_reads_retain_evidence_without_writes(
    evidence_client,
):
    client, factory, ids = evidence_client
    with factory() as db:
        before = evidence_snapshot(db)
    current = client.get(f"/api/jobs/{ids['current']}").json()
    assert current["job_intelligence_freshness"] == "current"
    assert current["skill_state"]["skills"] == []
    assert current["job_intelligence_availability"]["skills"]["available"] is True
    assert "candidate" not in current["skill_state"] and "Unmapped Toolkit" not in str(
        current
    )
    with factory() as db:
        assert (
            len(
                db.scalars(
                    select(CurrentJobSkillMention).where(
                        CurrentJobSkillMention.job_id == UUID(ids["current"])
                    )
                ).all()
            )
            == 1
        )
    stale = client.get(f"/api/jobs/{ids['stale']}").json()
    assert stale["job_intelligence_freshness"] == "stale"
    assert stale["ai_summary"] == "Saved stale interpretation"
    assert stale["skills"] == ["Python"]
    assert "Updated saved posting evidence" in stale["description"]
    assert (
        client.get(f"/api/jobs/{ids['current']}/similar").json()["result_source"]
        == "ai_ranked"
    )
    assert client.get("/api/jobs/search").status_code == 200
    with factory() as db:
        assert evidence_snapshot(db) == before


def test_unavailable_source_attributes_are_distinct_from_available_empty_and_get_does_not_repair(
    evidence_client,
):
    client, factory, ids = evidence_client
    missing = client.get(f"/api/jobs/{ids['unavailable']}").json()
    assert (
        missing["job_intelligence_availability"]["source_attributes"]["available"]
        is False
    )
    with factory() as db:
        assert db.get(JobSourceAttributeProjection, UUID(ids["unavailable"])) is None
        SourceJobAttributes(db).project(UUID(ids["unavailable"]), evidence())
        db.commit()
    restored = client.get(f"/api/jobs/{ids['unavailable']}").json()
    assert (
        restored["job_intelligence_availability"]["source_attributes"]["available"]
        is True
    )
    assert (
        restored["source_classification_paths"] == []
        and restored["source_employment_labels"] == []
    )
    assert restored["description"] is None


def test_manual_zero_salary_and_missing_description_are_not_ai_states(evidence_client):
    client, _factory, ids = evidence_client
    manual = client.get(f"/api/jobs/{ids['manual']}").json()
    assert (
        manual["salary_min"] == 0
        and manual["salary_max"] == 10000
        and manual["salary_currency"] == "HKD"
    )
    assert manual["ai_enriched_at"] is None and manual["description"] is None
    assert (
        manual["manual_editable"] is True
        and manual["enrichment_eligibility"] == "needs_job_description"
    )
    assert (
        manual["source_classification_paths"] == []
        and manual["source_employment_labels"] == []
    )
