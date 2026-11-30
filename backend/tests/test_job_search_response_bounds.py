"""Self-consistent metadata protects paging and the reported ranked set."""

from copy import deepcopy
from uuid import UUID

from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError
import pytest

from app.api import jobs as jobs_api
from app.database import get_db
from app.schemas.job_search import JobSearchResponse


def payload():
    return dict(
        jobs=[dict(id=str(UUID(int=1)), job_id="one", title="One")],
        total=25,
        page=1,
        page_size=24,
        total_pages=2,
        result_kind="ranked",
        result_limit=1000,
        ranked_candidate_count=25,
    )


DAMAGE = [
    {"total": -1},
    {"total_pages": -1},
    {"page": 0},
    {"page_size": 0},
    {"total": 0, "total_pages": 0},
    {"total_pages": 1},
    {"total_pages": 3},
    {
        "page_size": 1,
        "total_pages": 25,
        "jobs": [
            dict(id=str(UUID(int=1)), job_id="one", title="One"),
            dict(id=str(UUID(int=2)), job_id="two", title="Two"),
        ],
    },
    {"page": 3},
    {"result_limit": 0},
    {"result_limit": 24},
    {"ranked_candidate_count": -1},
    {"ranked_candidate_count": 24},
]


@pytest.mark.parametrize("damage", DAMAGE)
def test_response_rejects_contradictory_domains_and_bounds(damage):
    supplied = payload() | damage
    before = deepcopy(supplied)
    with pytest.raises(ValidationError):
        JobSearchResponse.model_validate(supplied)
    assert supplied == before


@pytest.mark.parametrize(
    "patch",
    [
        {},
        {"jobs": [], "page": 3},
        {
            "jobs": [],
            "total": 0,
            "total_pages": 0,
            "page": 3,
            "ranked_candidate_count": 0,
        },
        {"result_kind": "exhaustive", "result_limit": 1, "ranked_candidate_count": 0},
        {"result_limit": None, "ranked_candidate_count": None},
        {
            "total": 2**63 - 1,
            "page_size": 3,
            "total_pages": ((2**63 - 1) + 2) // 3,
            "result_kind": "exhaustive",
        },
    ],
)
def test_response_preserves_sparse_optional_fallback_and_correctable_pages(patch):
    supplied = payload() | patch
    parsed = JobSearchResponse.model_validate(supplied)
    assert parsed.total == supplied["total"]
    assert parsed.page == supplied["page"]
    assert parsed.total_pages == supplied["total_pages"]


@pytest.mark.parametrize("mode", ["semantic", "hybrid"])
@pytest.mark.parametrize("damage", [{}, *DAMAGE])
def test_actual_public_gateway_maps_invalid_metadata_to_existing_502(
    monkeypatch, mode, damage
):
    supplied = payload() | damage

    class Client:
        def __init__(self, **_kwargs):
            pass

        async def search_jobs(self, _payload):
            return supplied

    monkeypatch.setattr(jobs_api, "RetrievalClient", Client)
    app = FastAPI()
    app.include_router(jobs_api.router, prefix="/api")
    app.dependency_overrides[get_db] = lambda: object()
    response = TestClient(app).post(
        "/api/jobs/search", json={"scope": {"layers": []}, "retrieval_mode": mode}
    )
    if damage:
        assert response.status_code == 502
        assert response.json()["detail"] == {
            "code": "retrieval_api_invalid_response",
            "message": "Retrieval API returned an invalid search response",
        }
    else:
        assert response.status_code == 200
        assert response.json()["total_pages"] == 2
