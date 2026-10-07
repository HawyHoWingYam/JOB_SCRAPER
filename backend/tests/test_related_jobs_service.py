from __future__ import annotations

from uuid import uuid4
import os
import pytest
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from app.api.internal_recommendations import router as recommendations_router
from app.database import Base, get_db
from sqlalchemy.orm import sessionmaker

from app.models.company import Company
from app.models.job import Job
from app.models.manual_job import ManualJobEvidence
from app.models.source_job_attributes import (
    JobSourceAttributeProjection,
    EmploymentType,
    JobEmploymentType,
)
from app.models.related_jobs_snapshot import (
    JobRelatedJobsSnapshot,
    JobRelatedJobsSnapshotItem,
)
from app.services.related_jobs_service import RelatedJobsService
from app.services.job_recommendation_service import _recommendation_sort_key


@pytest.fixture()
def related_db():
    database_url = os.getenv("JOB_INTELLIGENCE_TEST_DATABASE_URL")
    if not database_url:
        pytest.skip("JOB_INTELLIGENCE_TEST_DATABASE_URL is not configured")
    if not (make_url(database_url).database or "").endswith("_test"):
        pytest.fail("Related Jobs tests require a dedicated *_test database")
    engine = create_engine(database_url)
    with engine.begin() as connection:
        connection.execute(text("CREATE EXTENSION IF NOT EXISTS pg_trgm"))
    tables = [
        Company.__table__,
        Job.__table__,
        ManualJobEvidence.__table__,
        JobSourceAttributeProjection.__table__,
        JobRelatedJobsSnapshot.__table__,
        JobRelatedJobsSnapshotItem.__table__,
        EmploymentType.__table__,
        JobEmploymentType.__table__,
    ]
    Base.metadata.create_all(engine, tables=tables)
    db = sessionmaker(bind=engine, expire_on_commit=False)()
    try:
        yield db
    finally:
        db.close()
        Base.metadata.drop_all(engine, tables=list(reversed(tables)))
        engine.dispose()


def test_latest_enrichment_snapshot_returns_live_jobs_in_saved_order(
    monkeypatch, related_db
) -> None:
    db = related_db
    try:
        company = Company(
            company_id="related-company",
            source_site="manual",
            source_company_id="related-company",
            name="Related Co",
        )
        db.add(company)
        db.flush()
        source = Job(
            id=uuid4(),
            job_id="source-job",
            source_site="manual",
            source_job_id="source-job",
            company_id=company.id,
            title="Backend Engineer",
        )
        first = Job(
            id=uuid4(),
            job_id="first-job",
            source_site="manual",
            source_job_id="first-job",
            company_id=company.id,
            title="Platform Engineer",
        )
        second = Job(
            id=uuid4(),
            job_id="second-job",
            source_site="manual",
            source_job_id="second-job",
            company_id=company.id,
            title="API Engineer",
        )
        db.add_all((source, first, second))
        db.flush()
        db.add(ManualJobEvidence(job_id=source.id, evidence_hash="a" * 64))
        db.flush()

        service = RelatedJobsService(db)
        service.replace_snapshot(
            source_job_id=source.id,
            source_evidence_hash="a" * 64,
            model_provenance={"provider": "test", "name": "model"},
            selections=[
                {"job_id": str(second.id), "reason": "Closest API ownership."},
                {"job_id": str(first.id), "reason": "Similar platform work."},
            ],
        )
        db.commit()

        result = service.recommend_for_job(source.id, limit=5)

        assert result == {
            "result_source": "ai_ranked",
            "recommendations": [
                {
                    "id": second.id,
                    "origin": "manual_entry",
                    "employment_types": [],
                    "job_intelligence_availability": {
                        "source_attributes": {
                            "available": False,
                            "unavailable_code": "SOURCE_JOB_ATTRIBUTES_NOT_PROJECTED",
                        },
                        "skills": {
                            "available": False,
                            "unavailable_code": "JOB_INTELLIGENCE_NOT_COMPOSED",
                        },
                    },
                    "job_id": "second-job",
                    "title": "API Engineer",
                    "company_name": "Related Co",
                    "location": None,
                    "posted_date": None,
                    "reason": "Closest API ownership.",
                },
                {
                    "id": first.id,
                    "origin": "manual_entry",
                    "employment_types": [],
                    "job_intelligence_availability": {
                        "source_attributes": {
                            "available": False,
                            "unavailable_code": "SOURCE_JOB_ATTRIBUTES_NOT_PROJECTED",
                        },
                        "skills": {
                            "available": False,
                            "unavailable_code": "JOB_INTELLIGENCE_NOT_COMPOSED",
                        },
                    },
                    "job_id": "first-job",
                    "title": "Platform Engineer",
                    "company_name": "Related Co",
                    "location": None,
                    "posted_date": None,
                    "reason": "Similar platform work.",
                },
            ],
        }

        # Serialize the same saved snapshot through the real HTTP response schema.
        # Omitted service scores become null, never an invented numeric zero.
        app = FastAPI()
        app.include_router(recommendations_router, prefix="/api")

        def existing_session():
            yield db

        app.dependency_overrides[get_db] = existing_session
        with TestClient(app) as client:
            response = client.get(f"/api/internal/jobs/{source.id}/similar")
        assert response.status_code == 200, response.text
        payload = response.json()
        assert payload["result_source"] == "ai_ranked"
        assert [item["id"] for item in payload["recommendations"]] == [
            str(second.id),
            str(first.id),
        ]
        assert [item["reason"] for item in payload["recommendations"]] == [
            "Closest API ownership.",
            "Similar platform work.",
        ]
        for item in payload["recommendations"]:
            assert item["combined_score"] is None
            assert item["semantic_score"] is None
            assert item["skill_overlap_score"] is None
            assert item["freshness_score"] is None

        first.is_deleted = True
        second.is_deleted = True
        db.commit()
        fallback = [{"id": uuid4(), "title": "Similarity fallback"}]
        monkeypatch.setattr(
            "app.services.related_jobs_service.JobRecommendationService.recommend_for_job",
            lambda _self, _job_id, *, limit: fallback[:limit],
        )
        assert service.recommend_for_job(source.id) == {
            "result_source": "similarity",
            "recommendations": fallback,
        }

        service.replace_snapshot(
            source_job_id=source.id,
            source_evidence_hash="b" * 64,
            model_provenance={"provider": "test", "name": "model"},
            selections=[],
        )
        db.commit()
        assert service.recommend_for_job(source.id) == {
            "result_source": "similarity",
            "recommendations": fallback,
        }
    finally:
        db.rollback()


def test_similarity_ranking_uses_job_id_as_the_final_stable_tie_breaker() -> None:
    lower_id = uuid4()
    higher_id = uuid4()
    if str(lower_id) > str(higher_id):
        lower_id, higher_id = higher_id, lower_id
    common = (0.9, 0.9, 0.7)
    entries = [
        (*common, SimpleNamespace(id=lower_id, posted_date=None, title="Same"), None),
        (*common, SimpleNamespace(id=higher_id, posted_date=None, title="Same"), None),
    ]

    assert [
        entry[3].id
        for entry in sorted(entries, key=_recommendation_sort_key, reverse=True)
    ] == [higher_id, lower_id]
