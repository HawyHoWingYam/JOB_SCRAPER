from __future__ import annotations

from datetime import UTC, datetime, timedelta, timezone
import math
from uuid import UUID, uuid4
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
from app.models.job_embedding import JobEmbedding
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
from app.services.job_recommendation_service import (
    JobRecommendationService,
    _recommendation_sort_key,
)
from app.search.embedding_contract import EMBEDDING_DIMENSIONS, EMBEDDING_DOCUMENT_CONTRACT
from app.search.hybrid_ranker import rank_hybrid_rows
from app.search.semantic_query import fetch_embedding_rows
from app.utils.time import posted_date_sort_key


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
        connection.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
    tables = [
        Company.__table__,
        Job.__table__,
        JobEmbedding.__table__,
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


def test_similarity_candidate_window_keeps_preferred_side_of_large_distance_tie(
    monkeypatch, related_db
) -> None:
    db = related_db
    company = Company(
        company_id="candidate-window-tie-company",
        source_site="manual",
        source_company_id="candidate-window-tie-company",
        name="Candidate Window Co",
    )
    db.add(company)
    db.flush()
    source = Job(
        id=UUID(int=1),
        job_id="candidate-window-source",
        source_site="manual",
        source_job_id="candidate-window-source",
        company_id=company.id,
        title="Candidate window source",
        description="Source description",
    )
    candidates = [
        Job(
            id=UUID(int=2 + index),
            job_id=f"candidate-window-{index:03d}",
            source_site="manual",
            source_job_id=f"candidate-window-{index:03d}",
            company_id=company.id,
            title=f"Candidate {index:03d}",
            description="Candidate description",
        )
        for index in range(51)
    ]
    db.add_all([source, *candidates])
    db.flush()
    vector = [1.0] + [0.0] * (EMBEDDING_DIMENSIONS - 1)
    db.add_all(
        [
            JobEmbedding(
                job_id=job.id,
                document_text=job.description,
                document_hash=f"{index + 1:064d}"[-64:],
                document_contract=EMBEDDING_DOCUMENT_CONTRACT,
                embedding=vector,
            )
            for index, job in enumerate([source, *candidates])
        ]
    )
    db.commit()

    availability = {
        "available": False,
        "unavailable_code": "SOURCE_JOB_ATTRIBUTES_NOT_PROJECTED",
    }
    skills_availability = {
        "available": False,
        "unavailable_code": "JOB_INTELLIGENCE_NOT_COMPOSED",
    }
    monkeypatch.setattr(
        "app.job_intelligence.product_read_model.JobIntelligenceProductReadModel.get_employment_type_states",
        lambda _self, job_ids: {
            job_id: {
                "employment_types": [],
                "source_attributes_availability": availability,
            }
            for job_id in job_ids
        },
    )
    monkeypatch.setattr(
        "app.job_intelligence.product_read_model.JobIntelligenceProductReadModel.get_governed_skill_name_states",
        lambda _self, job_ids: {
            job_id: {
                "governed_skill_names": [],
                "skills_availability": skills_availability,
            }
            for job_id in job_ids
        },
    )

    before = [
        (str(job_id), contract)
        for job_id, contract in (
            db.query(JobEmbedding.job_id, JobEmbedding.document_contract)
            .order_by(JobEmbedding.job_id)
        )
    ]
    result = JobRecommendationService(db).recommend_for_job(source.id, limit=5)

    assert [item["job_id"] for item in result] == [
        "candidate-window-050",
        "candidate-window-049",
        "candidate-window-048",
        "candidate-window-047",
        "candidate-window-046",
    ]
    after = [
        (str(job_id), contract)
        for job_id, contract in (
            db.query(JobEmbedding.job_id, JobEmbedding.document_contract)
            .order_by(JobEmbedding.job_id)
        )
    ]
    assert after == before


def test_similarity_adapts_candidate_window_after_duplicate_title_saturation(
    monkeypatch, related_db
) -> None:
    db = related_db
    company = Company(
        company_id="adaptive-window-company",
        source_site="manual",
        source_company_id="adaptive-window-company",
        name="Adaptive Window Co",
    )
    db.add(company)
    db.flush()
    source = Job(
        id=UUID(int=1),
        job_id="adaptive-window-source",
        source_site="manual",
        source_job_id="adaptive-window-source",
        company_id=company.id,
        title="Adaptive window source",
        description="Source description",
    )
    duplicates = [
        Job(
            id=UUID(int=100 + index),
            job_id=f"adaptive-duplicate-{index:03d}",
            source_site="manual",
            source_job_id=f"adaptive-duplicate-{index:03d}",
            company_id=company.id,
            title="Adaptive duplicate",
            description="Duplicate description",
        )
        for index in range(50)
    ]
    unique = [
        Job(
            id=UUID(int=2 + index),
            job_id=f"adaptive-unique-{index}",
            source_site="manual",
            source_job_id=f"adaptive-unique-{index}",
            company_id=company.id,
            title=f"Adaptive unique {index}",
            description="Unique description",
        )
        for index in range(5)
    ]
    db.add_all([source, *duplicates, *unique])
    db.flush()

    duplicate_vector = [1.0] + [0.0] * (EMBEDDING_DIMENSIONS - 1)
    unique_vector = [0.99, math.sqrt(1 - (0.99**2))] + [
        0.0
    ] * (EMBEDDING_DIMENSIONS - 2)
    embeddings = [
        JobEmbedding(
            job_id=source.id,
            document_text=source.description,
            document_hash="a" * 64,
            document_contract=EMBEDDING_DOCUMENT_CONTRACT,
            embedding=duplicate_vector,
        )
    ]
    embeddings.extend(
        JobEmbedding(
            job_id=job.id,
            document_text=job.description,
            document_hash=f"{index + 1:064d}"[-64:],
            document_contract=EMBEDDING_DOCUMENT_CONTRACT,
            embedding=duplicate_vector,
        )
        for index, job in enumerate(duplicates)
    )
    embeddings.extend(
        JobEmbedding(
            job_id=job.id,
            document_text=job.description,
            document_hash=f"{index + 100:064d}"[-64:],
            document_contract=EMBEDDING_DOCUMENT_CONTRACT,
            embedding=unique_vector,
        )
        for index, job in enumerate(unique)
    )
    db.add_all(embeddings)
    db.commit()

    availability = {
        "available": False,
        "unavailable_code": "SOURCE_JOB_ATTRIBUTES_NOT_PROJECTED",
    }
    skills_availability = {
        "available": False,
        "unavailable_code": "JOB_INTELLIGENCE_NOT_COMPOSED",
    }
    monkeypatch.setattr(
        "app.job_intelligence.product_read_model.JobIntelligenceProductReadModel.get_employment_type_states",
        lambda _self, job_ids: {
            job_id: {
                "employment_types": [],
                "source_attributes_availability": availability,
            }
            for job_id in job_ids
        },
    )
    monkeypatch.setattr(
        "app.job_intelligence.product_read_model.JobIntelligenceProductReadModel.get_governed_skill_name_states",
        lambda _self, job_ids: {
            job_id: {
                "governed_skill_names": [],
                "skills_availability": skills_availability,
            }
            for job_id in job_ids
        },
    )

    result = JobRecommendationService(db).recommend_for_job(source.id, limit=5)

    assert len(result) == 5
    assert sum(item["job_id"].startswith("adaptive-unique-") for item in result) == 4
    assert sum(item["title"] == "Adaptive duplicate" for item in result) == 1


def test_ranked_candidate_window_keeps_preferred_side_of_large_distance_tie(
    related_db,
) -> None:
    db = related_db
    company = Company(
        company_id="ranked-window-tie-company",
        source_site="manual",
        source_company_id="ranked-window-tie-company",
        name="Ranked Window Co",
    )
    db.add(company)
    db.flush()
    candidates = [
        Job(
            id=UUID(int=100 + index),
            job_id=f"ranked-window-{index:02d}",
            source_site="manual",
            source_job_id=f"ranked-window-{index:02d}",
            company_id=company.id,
            title=f"Ranked candidate {index:02d}",
            description="Ranked candidate description",
        )
        for index in range(21)
    ]
    db.add_all(candidates)
    db.flush()
    vector = [1.0] + [0.0] * (EMBEDDING_DIMENSIONS - 1)
    db.add_all(
        [
            JobEmbedding(
                job_id=job.id,
                document_text=job.description,
                document_hash=f"{index + 101:064d}"[-64:],
                document_contract=EMBEDDING_DOCUMENT_CONTRACT,
                embedding=vector,
            )
            for index, job in enumerate(candidates)
        ]
    )
    db.commit()

    before = [
        (str(job_id), contract)
        for job_id, contract in (
            db.query(JobEmbedding.job_id, JobEmbedding.document_contract)
            .order_by(JobEmbedding.job_id)
        )
    ]
    rows = fetch_embedding_rows(
        db.query(Job).filter(Job.is_deleted.is_(False)),
        query_vector=vector,
        limit=20,
    )

    assert [str(row[0].id) for row in rows] == [
        str(UUID(int=120 - index)) for index in range(20)
    ]
    after = [
        (str(job_id), contract)
        for job_id, contract in (
            db.query(JobEmbedding.job_id, JobEmbedding.document_contract)
            .order_by(JobEmbedding.job_id)
        )
    ]
    assert after == before


def test_hybrid_ranking_uses_job_id_as_the_final_stable_tie_breaker() -> None:
    lower_id = uuid4()
    higher_id = uuid4()
    if str(lower_id) > str(higher_id):
        lower_id, higher_id = higher_id, lower_id
    embedding = SimpleNamespace(embedding=[1.0, 0.0])
    rows = [
        (
            SimpleNamespace(
                id=lower_id,
                job_id="lower",
                posted_date=datetime(2020, 1, 1),
                title="Same",
                description="",
            ),
            None,
            embedding,
        ),
        (
            SimpleNamespace(
                id=higher_id,
                job_id="higher",
                posted_date=datetime(2020, 1, 1),
                title="Same",
                description="",
            ),
            None,
            embedding,
        ),
    ]

    assert [job.id for job, _company in rank_hybrid_rows(
        rows, query_text="", query_vector=[1.0, 0.0]
    )] == [higher_id, lower_id]


def test_similarity_ranking_keeps_missing_posting_dates_after_stored_dates() -> None:
    common = (0.9, 0.9, 0.0)
    dated = SimpleNamespace(
        id=uuid4(), posted_date=datetime(2020, 1, 1), title="Same"
    )
    undated = SimpleNamespace(id=uuid4(), posted_date=None, title="Same")
    entries = [(*common, undated, None), (*common, dated, None)]

    assert [entry[3] for entry in sorted(entries, key=_recommendation_sort_key, reverse=True)] == [
        dated,
        undated,
    ]


def test_posted_date_sort_key_preserves_minimum_and_offset_evidence() -> None:
    offset_value = datetime(2020, 1, 2, 8, tzinfo=timezone(timedelta(hours=8)))
    utc_value = datetime(2020, 1, 2, tzinfo=UTC)
    naive_value = datetime(2020, 1, 2)

    assert posted_date_sort_key(offset_value) == posted_date_sort_key(utc_value)
    assert posted_date_sort_key(naive_value) == posted_date_sort_key(utc_value)
    assert posted_date_sort_key(datetime.min) > posted_date_sort_key(None)
    assert offset_value.isoformat() == "2020-01-02T08:00:00+08:00"
    assert naive_value.tzinfo is None


def test_similarity_fallback_orders_mixed_dates_through_related_http(
    monkeypatch, related_db
) -> None:
    db = related_db
    company = Company(
        company_id="similarity-date-company",
        source_site="jobsdb",
        source_company_id="similarity-date-company",
        name="Similarity Date Co",
    )
    db.add(company)
    db.flush()
    source = Job(
        id=uuid4(),
        job_id="similarity-date-source",
        source_site="jobsdb",
        source_job_id="similarity-date-source",
        company_id=company.id,
        title="Source role",
        description="Python source",
        posted_date=datetime(2020, 1, 1),
    )
    dated = Job(
        id=uuid4(),
        job_id="similarity-date-dated",
        source_site="jobsdb",
        source_job_id="similarity-date-dated",
        company_id=company.id,
        title="Dated candidate",
        description="Python dated",
        posted_date=datetime(2020, 1, 2),
    )
    undated = Job(
        id=uuid4(),
        job_id="similarity-date-undated",
        source_site="jobsdb",
        source_job_id="similarity-date-undated",
        company_id=company.id,
        title="Undated candidate",
        description="Python undated",
        posted_date=None,
    )
    db.add_all((source, dated, undated))
    db.flush()
    vector = [1.0] + [0.0] * (EMBEDDING_DIMENSIONS - 1)
    db.add_all(
        JobEmbedding(
            job_id=job.id,
            document_text=job.description,
            document_hash="c" * 64,
            document_contract=EMBEDDING_DOCUMENT_CONTRACT,
            embedding=vector,
        )
        for job in (source, dated, undated)
    )
    db.commit()

    availability = {
        "available": False,
        "unavailable_code": "SOURCE_JOB_ATTRIBUTES_NOT_PROJECTED",
    }
    skills_availability = {
        "available": False,
        "unavailable_code": "JOB_INTELLIGENCE_NOT_COMPOSED",
    }
    monkeypatch.setattr(
        "app.job_intelligence.product_read_model.JobIntelligenceProductReadModel.get_employment_type_states",
        lambda _self, job_ids: {
            job_id: {
                "employment_types": [],
                "source_attributes_availability": availability,
            }
            for job_id in job_ids
        },
    )
    monkeypatch.setattr(
        "app.job_intelligence.product_read_model.JobIntelligenceProductReadModel.get_governed_skill_name_states",
        lambda _self, job_ids: {
            job_id: {
                "governed_skill_names": [],
                "skills_availability": skills_availability,
            }
            for job_id in job_ids
        },
    )

    result = JobRecommendationService(db).recommend_for_job(source.id, limit=2)
    assert [item["job_id"] for item in result] == [
        "similarity-date-dated",
        "similarity-date-undated",
    ]

    app = FastAPI()
    app.include_router(recommendations_router, prefix="/api")

    def existing_session():
        yield db

    app.dependency_overrides[get_db] = existing_session
    with TestClient(app) as client:
        response = client.get(f"/api/internal/jobs/{source.id}/similar?limit=2")
    assert response.status_code == 200, response.text
    assert [
        item["job_id"] for item in response.json()["recommendations"]
    ] == ["similarity-date-dated", "similarity-date-undated"]


def test_similarity_reads_only_current_embedding_contract_through_related_http(
    monkeypatch, related_db
) -> None:
    db = related_db
    company = Company(
        company_id="embedding-contract-company",
        source_site="manual",
        source_company_id="embedding-contract-company",
        name="Embedding Contract Co",
    )
    db.add(company)
    db.flush()

    source = Job(
        id=uuid4(),
        job_id="embedding-contract-source",
        source_site="manual",
        source_job_id="embedding-contract-source",
        company_id=company.id,
        title="Current source",
        description="Python current source",
    )
    legacy_source = Job(
        id=uuid4(),
        job_id="embedding-contract-legacy-source",
        source_site="manual",
        source_job_id="embedding-contract-legacy-source",
        company_id=company.id,
        title="Legacy source",
        description="Python legacy source",
    )
    current_candidate = Job(
        id=uuid4(),
        job_id="embedding-contract-current-candidate",
        source_site="manual",
        source_job_id="embedding-contract-current-candidate",
        company_id=company.id,
        title="Current candidate",
        description="Python current candidate",
    )
    legacy_candidate = Job(
        id=uuid4(),
        job_id="embedding-contract-legacy-candidate",
        source_site="manual",
        source_job_id="embedding-contract-legacy-candidate",
        company_id=company.id,
        title="Legacy candidate",
        description="Python legacy candidate",
    )
    db.add_all((source, legacy_source, current_candidate, legacy_candidate))
    db.flush()
    vector = [1.0] + [0.0] * (EMBEDDING_DIMENSIONS - 1)
    legacy_contract = "job-description-legacy"
    db.add_all(
        (
            JobEmbedding(
                job_id=source.id,
                document_text=source.description,
                document_hash="d" * 64,
                document_contract=EMBEDDING_DOCUMENT_CONTRACT,
                embedding=vector,
            ),
            JobEmbedding(
                job_id=legacy_source.id,
                document_text=legacy_source.description,
                document_hash="e" * 64,
                document_contract=legacy_contract,
                embedding=vector,
            ),
            JobEmbedding(
                job_id=current_candidate.id,
                document_text=current_candidate.description,
                document_hash="f" * 64,
                document_contract=EMBEDDING_DOCUMENT_CONTRACT,
                embedding=vector,
            ),
            JobEmbedding(
                job_id=legacy_candidate.id,
                document_text=legacy_candidate.description,
                document_hash="1" * 64,
                document_contract=legacy_contract,
                embedding=vector,
            ),
        )
    )
    db.commit()

    availability = {
        "available": False,
        "unavailable_code": "SOURCE_JOB_ATTRIBUTES_NOT_PROJECTED",
    }
    skills_availability = {
        "available": False,
        "unavailable_code": "JOB_INTELLIGENCE_NOT_COMPOSED",
    }
    monkeypatch.setattr(
        "app.job_intelligence.product_read_model.JobIntelligenceProductReadModel.get_employment_type_states",
        lambda _self, job_ids: {
            job_id: {
                "employment_types": [],
                "source_attributes_availability": availability,
            }
            for job_id in job_ids
        },
    )
    monkeypatch.setattr(
        "app.job_intelligence.product_read_model.JobIntelligenceProductReadModel.get_governed_skill_name_states",
        lambda _self, job_ids: {
            job_id: {
                "governed_skill_names": [],
                "skills_availability": skills_availability,
            }
            for job_id in job_ids
        },
    )

    before_contracts = dict(
        db.query(JobEmbedding.job_id, JobEmbedding.document_contract).all()
    )
    assert JobRecommendationService(db).recommend_for_job(legacy_source.id) == []
    assert [item["job_id"] for item in JobRecommendationService(db).recommend_for_job(source.id)] == [
        "embedding-contract-current-candidate"
    ]

    app = FastAPI()
    app.include_router(recommendations_router, prefix="/api")

    def existing_session():
        yield db

    app.dependency_overrides[get_db] = existing_session
    with TestClient(app) as client:
        legacy_response = client.get(
            f"/api/internal/jobs/{legacy_source.id}/similar?limit=5"
        )
        mixed_response = client.get(f"/api/internal/jobs/{source.id}/similar?limit=5")

    assert legacy_response.status_code == 200, legacy_response.text
    assert legacy_response.json()["result_source"] == "similarity"
    assert legacy_response.json()["recommendations"] == []
    assert mixed_response.status_code == 200, mixed_response.text
    assert mixed_response.json()["result_source"] == "similarity"
    assert [
        item["job_id"] for item in mixed_response.json()["recommendations"]
    ] == ["embedding-contract-current-candidate"]
    assert dict(
        db.query(JobEmbedding.job_id, JobEmbedding.document_contract).all()
    ) == before_contracts
