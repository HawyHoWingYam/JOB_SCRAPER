import asyncio

import httpx
import pytest

from app.api.jobs import _csv_export_response
from app.search.csv_export import JobSearchCsvExport
from app.services.retrieval_client import RetrievalClient, RetrievalClientResponseError


@pytest.mark.parametrize("count,expected", [("3", 3), ("0", 0), (None, None), ("bad", None), ("-1", None)])
def test_retrieval_export_keeps_body_and_actual_count_or_unknown(count, expected):
    def response(request):
        assert request.url.path == "/api/internal/jobs/search/export"
        return httpx.Response(200, content="title\n平台".encode(),
                              headers={"X-Export-Row-Count": count} if count is not None else {})
    result = asyncio.run(RetrievalClient(base_url="http://retrieval", transport=httpx.MockTransport(response)).export_jobs_csv({}))
    assert result == JobSearchCsvExport("title\n平台".encode(), expected)
    public = _csv_export_response(result)
    assert public.body == result.content
    assert public.headers.get("x-export-row-count") == (str(expected) if expected is not None else None)


def test_retrieval_export_keeps_structured_error_without_retry():
    calls = []
    payload = {"detail": {"code": "job_search_export_too_large", "message": "Narrow scope",
                          "details": {"max_rows": 10000, "total": 10001}}}
    def response(request):
        calls.append(request)
        return httpx.Response(422, json=payload)
    with pytest.raises(RetrievalClientResponseError) as error:
        asyncio.run(RetrievalClient(base_url="http://retrieval", transport=httpx.MockTransport(response)).export_jobs_csv({}))
    assert error.value.status_code == 422
    assert error.value.detail == payload
    assert len(calls) == 1


def test_retrieval_search_maps_invalid_success_json_to_structured_error():
    def response(request):
        assert request.url.path == "/api/internal/jobs/search"
        return httpx.Response(200, content=b"not-json")

    with pytest.raises(RetrievalClientResponseError) as error:
        asyncio.run(
            RetrievalClient(
                base_url="http://retrieval",
                transport=httpx.MockTransport(response),
            ).search_jobs({})
        )

    assert error.value.status_code == 502
    assert error.value.detail == {
        "code": "retrieval_api_invalid_response",
        "message": "Retrieval API returned an invalid search response",
    }
