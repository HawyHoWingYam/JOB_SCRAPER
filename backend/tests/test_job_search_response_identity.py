"""Search page identities distinguish cards even with equal display metadata."""
from uuid import UUID

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest
from pydantic import ValidationError

from app.api import jobs as jobs_api
from app.database import get_db
from app.schemas.job_search import JobSearchResponse


def payload(duplicate=False):
    return {
        "jobs": [
            {"id": str(UUID(int=1)), "job_id": "first", "title": "Shared title", "company_name": "Shared company"},
            {"id": str(UUID(int=1 if duplicate else 2)), "job_id": "second", "title": "Shared title", "company_name": "Shared company"},
        ],
        "total": 2, "page": 1, "page_size": 24, "total_pages": 1, "result_kind": "ranked",
    }


def test_response_rejects_duplicate_internal_uuid_not_legacy_ids():
    with pytest.raises(ValidationError, match="Search results contain duplicate job IDs"):
        JobSearchResponse.model_validate(payload(duplicate=True))


def test_response_compares_parsed_uuid_identity():
    supplied = payload()
    supplied["jobs"][0]["id"] = "abcdef00-0000-0000-0000-000000000001"
    supplied["jobs"][1]["id"] = "ABCDEF00-0000-0000-0000-000000000001"
    with pytest.raises(ValidationError, match="Search results contain duplicate job IDs"):
        JobSearchResponse.model_validate(supplied)


def test_response_allows_equal_legacy_ids_with_distinct_internal_identity():
    supplied = payload()
    supplied["jobs"][1]["job_id"] = supplied["jobs"][0]["job_id"]
    result = JobSearchResponse.model_validate(supplied)
    assert [job.id for job in result.jobs] == [UUID(int=1), UUID(int=2)]


@pytest.mark.parametrize("mode", ["semantic", "hybrid"])
@pytest.mark.parametrize("duplicate", [False, True])
def test_proxy_preserves_distinct_equal_labels_and_rejects_duplicate_identity(monkeypatch, mode, duplicate):
    supplied = payload(duplicate)

    class Client:
        def __init__(self, **_kwargs):
            pass

        async def search_jobs(self, _payload):
            return supplied

    monkeypatch.setattr(jobs_api, "RetrievalClient", Client)
    app = FastAPI()
    app.include_router(jobs_api.router, prefix="/api")
    app.dependency_overrides[get_db] = lambda: object()
    response = TestClient(app).post("/api/jobs/search", json={"scope": {"layers": []}, "retrieval_mode": mode})
    if duplicate:
        assert response.status_code == 502
        assert response.json()["detail"] == {"code": "retrieval_api_invalid_response", "message": "Retrieval API returned an invalid search response"}
    else:
        assert response.status_code == 200
        assert [row["id"] for row in response.json()["jobs"]] == [row["id"] for row in supplied["jobs"]]
        assert [row["job_id"] for row in response.json()["jobs"]] == ["first", "second"]
