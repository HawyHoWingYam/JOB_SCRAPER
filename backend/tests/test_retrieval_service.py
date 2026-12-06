from __future__ import annotations

from datetime import datetime
from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.schemas.job_search import (
    JobSearchFacetsSchema,
    JobSearchLayerSchema,
    JobSearchRequestSchema,
    JobSearchScopeSchema,
)
from app.search.embedding_contract import EMBEDDING_DOCUMENT_CONTRACT, RANKED_RESULT_LIMIT
from app.search.meilisearch_service import MeilisearchScopeSearchResult
from app.services import retrieval_service as retrieval_service_module
from app.services.embedding_document_builder import EmbeddingDocumentBuilder


class FakeEmbeddingModel:
    def encode(self, _text, *, normalize_embeddings):
        assert normalize_embeddings is True
        return [0.25, 0.75]


class FakeMeilisearchService:
    def __init__(self, *, hits=None, total=0, ranked_candidate_count=0):
        self.hits = list(hits or [])
        self.total = total
        self.ranked_candidate_count = ranked_candidate_count
        self.calls: list[dict] = []

    def search_scope(
        self,
        db,
        scope,
        *,
        retrieval_mode="lexical",
        page=1,
        page_size=20,
        include_facets=True,
        query_vector=None,
    ):
        self.calls.append(
            {
                "retrieval_mode": retrieval_mode,
                "page": page,
                "page_size": page_size,
                "include_facets": include_facets,
                "query_vector": list(query_vector) if query_vector is not None else None,
            }
        )
        return MeilisearchScopeSearchResult(
            hits=self.hits,
            total=self.total,
            ranked_candidate_count=(
                self.ranked_candidate_count if retrieval_mode != "lexical" else None
            ),
            facets=JobSearchFacetsSchema() if include_facets else None,
        )


def _ranked_request(mode: str) -> JobSearchRequestSchema:
    return JobSearchRequestSchema(
        scope=JobSearchScopeSchema(
            layers=[
                JobSearchLayerSchema(
                    client_id="root",
                    text_expression="platform engineer",
                )
            ]
        ),
        retrieval_mode=mode,
        include_facets=False,
        page=1,
        page_size=20,
    )


def test_embedding_document_builder_uses_current_meilisearch_contract():
    document = EmbeddingDocumentBuilder().build_for_job(
        SimpleNamespace(description="<p>Platform engineering &amp; C++</p>")
    )

    assert document.document_contract == EMBEDDING_DOCUMENT_CONTRACT
    assert document.document_text == "Platform engineering & C++"
    assert len(document.document_hash) == 64


def test_semantic_search_uses_meilisearch_bounded_ranked_results(monkeypatch):
    fake_meili = FakeMeilisearchService(hits=[], total=0, ranked_candidate_count=0)
    monkeypatch.setattr(
        "app.api.jobs._build_search_response_from_results",
        lambda _results, **kwargs: kwargs,
    )

    response = retrieval_service_module.RetrievalService(
        object(),
        meilisearch_service=fake_meili,
        query_embedding_model=FakeEmbeddingModel(),
    ).search(_ranked_request("semantic"))

    assert fake_meili.calls == [
        {
            "retrieval_mode": "semantic",
            "page": 1,
            "page_size": 20,
            "include_facets": False,
            "query_vector": [0.25, 0.75],
        }
    ]
    assert response["total"] == 0
    assert response["result_kind"] == "ranked"
    assert response["result_limit"] == RANKED_RESULT_LIMIT
    assert response["ranked_candidate_count"] == 0


def test_hybrid_search_delegates_to_meilisearch_with_hydrated_order(monkeypatch):
    first_id = uuid4()
    second_id = uuid4()
    hits = [
        {"id": "ctgoodjobs__2", "db_id": str(second_id), "job_id": "ctgoodjobs:2"},
        {"id": "jobsdb__1", "db_id": str(first_id), "job_id": "jobsdb:1"},
    ]
    fake_meili = FakeMeilisearchService(hits=hits, total=2, ranked_candidate_count=2)

    service = retrieval_service_module.RetrievalService(
        object(),
        meilisearch_service=fake_meili,
        query_embedding_model=FakeEmbeddingModel(),
    )
    fake_rows = [
        (
            SimpleNamespace(id=second_id, job_id="ctgoodjobs:2", posted_date=datetime(2026, 1, 2)),
            SimpleNamespace(name="Second Co"),
        ),
        (
            SimpleNamespace(id=first_id, job_id="jobsdb:1", posted_date=datetime(2026, 1, 1)),
            SimpleNamespace(name="First Co"),
        ),
    ]
    monkeypatch.setattr(
        service,
        "_hydrate_jobs_in_order",
        lambda _hits, *, for_export: fake_rows,
    )
    monkeypatch.setattr(
        "app.api.jobs._build_search_response_from_results",
        lambda results, **kwargs: {"results": results, **kwargs},
    )

    response = service.search(_ranked_request("hybrid"))

    assert fake_meili.calls[0]["retrieval_mode"] == "hybrid"
    assert fake_meili.calls[0]["query_vector"] == [0.25, 0.75]
    assert [job.job_id for job, _company in response["results"]] == [
        "ctgoodjobs:2",
        "jobsdb:1",
    ]
    assert response["total"] == 2
    assert response["result_kind"] == "ranked"
    assert response["result_limit"] == RANKED_RESULT_LIMIT
    assert response["ranked_candidate_count"] == 2


def test_retrieval_service_rejects_unsupported_mode():
    request = SimpleNamespace(
        scope=JobSearchScopeSchema(layers=[]),
        retrieval_mode="invalid_mode",
        include_facets=False,
        page=1,
        page_size=20,
    )
    with pytest.raises(ValueError, match="Unsupported retrieval_mode"):
        retrieval_service_module.RetrievalService(object()).search(request)


def test_sql_fallback_preserves_text_expression_when_meilisearch_unavailable():
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    from app.database import Base
    from app.models import Company, Job
    from app.models.current_taxonomy import CURRENT_TAXONOMY_TABLES
    from app.models.manual_job import ManualJobEvidence
    from app.models.related_jobs_snapshot import (
        JobRelatedJobsSnapshot,
        JobRelatedJobsSnapshotItem,
    )
    from app.models.source_job_attributes import SOURCE_JOB_ATTRIBUTE_TABLES
    from app.services.job_recommendation_service import JobRecommendationService

    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(
        engine,
        tables=[
            Company.__table__,
            Job.__table__,
            ManualJobEvidence.__table__,
            JobRelatedJobsSnapshot.__table__,
            JobRelatedJobsSnapshotItem.__table__,
            *SOURCE_JOB_ATTRIBUTE_TABLES,
            *CURRENT_TAXONOMY_TABLES,
        ],
    )
    db = sessionmaker(bind=engine)()
    try:
        company = Company(
            company_id="co-1",
            source_site="jobsdb",
            source_company_id="co-1",
            name="Acme Bank",
        )
        db.add(company)
        db.flush()

        matching = Job(
            job_id="jobsdb:match-1",
            source_site="jobsdb",
            source_job_id="match-1",
            company_id=company.id,
            title="Senior Python Data Engineer",
            description="Build banking data pipelines",
            posted_date=datetime(2026, 12, 1),
        )
        similar_role = Job(
            job_id="jobsdb:match-2",
            source_site="jobsdb",
            source_job_id="match-2",
            company_id=company.id,
            title="Python Data Platform Engineer",
            description="Build analytics platforms",
            posted_date=datetime(2026, 12, 2),
        )
        unrelated = Job(
            job_id="jobsdb:other-1",
            source_site="jobsdb",
            source_job_id="other-1",
            company_id=company.id,
            title="Executive Chef",
            description="Culinary operations",
            posted_date=datetime(2026, 12, 5),
        )
        db.add_all([matching, similar_role, unrelated])
        db.commit()

        for mode in ("hybrid", "semantic"):
            req = JobSearchRequestSchema(
                scope=JobSearchScopeSchema(
                    layers=[
                        JobSearchLayerSchema(
                            client_id="root",
                            text_expression="Python",
                        )
                    ]
                ),
                retrieval_mode=mode,
                include_facets=False,
                page=1,
                page_size=20,
            )
            res = retrieval_service_module.RetrievalService(db).search(req)
            returned_ids = {job.job_id for job in res.jobs}
            assert returned_ids == {"jobsdb:match-1", "jobsdb:match-2"}
            assert res.total == 2

        # JobRecommendationService falls back cleanly when embedder disabled or Meilisearch unavailable
        class DisabledEmbedderMeili:
            has_vector_support = False

            def search_documents(self, query, **_kwargs):
                assert "python" in query.lower()
                return {
                    "hits": [
                        {
                            "id": similar_role.job_id,
                            "db_id": str(similar_role.id),
                            "job_id": similar_role.job_id,
                        }
                    ]
                }

        recs_meili = JobRecommendationService(
            db, meilisearch_service=DisabledEmbedderMeili()
        ).recommend_for_job(matching.id, limit=5)
        assert [item["job_id"] for item in recs_meili] == ["jobsdb:match-2"]

        recs_sql = JobRecommendationService(db).recommend_for_job(matching.id, limit=5)
        assert [item["job_id"] for item in recs_sql] == ["jobsdb:match-2"]
    finally:
        db.close()
        engine.dispose()
