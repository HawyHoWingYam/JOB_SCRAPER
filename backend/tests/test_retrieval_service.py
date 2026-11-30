from datetime import datetime
from types import SimpleNamespace

from app.schemas.job_search import (
    JobSearchLayerSchema,
    JobSearchRequestSchema,
    JobSearchScopeSchema,
)
from app.services import retrieval_service as retrieval_service_module
from app.services.embedding_document_builder import EmbeddingDocumentBuilder
from app.services.embedding_indexer import EmbeddingIndexer
from app.search.hybrid_ranker import rank_hybrid_rows


class FakeEmbeddingModel:
    def encode(self, _text, *, normalize_embeddings):
        assert normalize_embeddings is True
        return [0.25, 0.75]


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


def test_embedding_indexer_rejects_legacy_document_contract():
    document = EmbeddingDocumentBuilder().build_for_job(
        SimpleNamespace(description="Platform engineering")
    )
    current = SimpleNamespace(
        document_hash=document.document_hash,
        document_contract=document.document_contract,
        embedding_dimensions=384,
    )
    legacy = SimpleNamespace(
        document_hash=document.document_hash,
        document_contract="legacy",
        embedding_dimensions=384,
    )
    indexer = EmbeddingIndexer(embedding_model=FakeEmbeddingModel())

    assert indexer.is_current(current, document) is True
    assert indexer.is_current(legacy, document) is False


def test_hybrid_text_score_uses_description_not_job_or_company_metadata():
    description_match = SimpleNamespace(
        job_id="description-match",
        title="Ordinary role",
        description="Build reliable Python backend services",
        ai_summary=None,
        source_classification_name=None,
        source_subclassification_name=None,
        posted_date=None,
    )
    metadata_only = SimpleNamespace(
        job_id="metadata-only",
        title="Python Backend Engineer",
        description="Unrelated duties",
        ai_summary="Python backend",
        source_classification_name="Python backend",
        source_subclassification_name=None,
        posted_date=None,
    )
    embedding = SimpleNamespace(embedding=[1.0, 0.0])
    rows = [
        (
            metadata_only,
            SimpleNamespace(name="Python Backend Company", ai_description="Python"),
            embedding,
        ),
        (description_match, SimpleNamespace(name="Ordinary Company"), embedding),
    ]

    ranked = rank_hybrid_rows(
        rows,
        query_text="python backend",
        query_vector=[1.0, 0.0],
    )

    assert [job.job_id for job, _company in ranked] == [
        "description-match",
        "metadata-only",
    ]


def test_hybrid_ranking_orders_naive_and_missing_posting_dates_without_type_error():
    dated = SimpleNamespace(
        id="dated-id",
        job_id="dated",
        title="Same role",
        description="",
        posted_date=datetime(2020, 1, 1),
    )
    undated = SimpleNamespace(
        id="undated-id",
        job_id="undated",
        title="Same role",
        description="",
        posted_date=None,
    )
    rows = [
        (undated, SimpleNamespace(name="Company"), SimpleNamespace(embedding=[1.0, 0.0])),
        (dated, SimpleNamespace(name="Company"), SimpleNamespace(embedding=[1.0, 0.0])),
    ]

    ranked = rank_hybrid_rows(rows, query_text="", query_vector=[1.0, 0.0])

    assert [job.job_id for job, _company in ranked] == ["dated", "undated"]


def test_hybrid_ranking_uses_job_identity_for_equal_date_and_score_ties():
    lower = SimpleNamespace(
        id="job-a",
        job_id="job-a",
        title="Same role",
        description="",
        posted_date=datetime(2020, 1, 1),
    )
    higher = SimpleNamespace(
        id="job-b",
        job_id="job-b",
        title="Same role",
        description="",
        posted_date=datetime(2020, 1, 1),
    )
    rows = [
        (higher, SimpleNamespace(name="Company"), SimpleNamespace(embedding=[1.0, 0.0])),
        (lower, SimpleNamespace(name="Company"), SimpleNamespace(embedding=[1.0, 0.0])),
    ]

    ranked = rank_hybrid_rows(rows, query_text="", query_vector=[1.0, 0.0])

    assert [job.job_id for job, _company in ranked] == ["job-b", "job-a"]


def test_semantic_search_uses_bounded_ranked_results(monkeypatch):
    captured = {}

    monkeypatch.setattr(
        retrieval_service_module,
        "build_lexical_query",
        lambda _db, scope: scope,
    )

    def fake_fetch(_query, *, query_vector, limit):
        captured.update(query_vector=list(query_vector), limit=limit)
        return []

    monkeypatch.setattr(retrieval_service_module, "fetch_embedding_rows", fake_fetch)
    monkeypatch.setattr(
        "app.api.jobs._build_search_response_from_results",
        lambda _results, **kwargs: kwargs,
    )

    response = retrieval_service_module.RetrievalService(
        object(), query_embedding_model=FakeEmbeddingModel()
    ).search(_ranked_request("semantic"))

    assert captured == {"query_vector": [0.25, 0.75], "limit": 1000}
    assert response["total"] == 0
    assert response["result_kind"] == "ranked"
    assert response["result_limit"] == 1000
    assert response["ranked_candidate_count"] == 0


def test_hybrid_search_bounds_candidates_and_ranked_results(monkeypatch):
    captured = {}

    monkeypatch.setattr(
        retrieval_service_module,
        "build_lexical_query",
        lambda _db, scope: scope,
    )

    def fake_fetch(_query, *, query_vector, limit):
        captured.update(query_vector=list(query_vector), limit=limit)
        return []

    monkeypatch.setattr(retrieval_service_module, "fetch_embedding_rows", fake_fetch)
    monkeypatch.setattr(
        "app.api.jobs._build_search_response_from_results",
        lambda _results, **kwargs: kwargs,
    )

    response = retrieval_service_module.RetrievalService(
        object(), query_embedding_model=FakeEmbeddingModel()
    ).search(_ranked_request("hybrid"))

    assert captured == {"query_vector": [0.25, 0.75], "limit": 2000}
    assert response["total"] == 0
    assert response["result_kind"] == "ranked"
    assert response["result_limit"] == 1000
    assert response["ranked_candidate_count"] == 0
