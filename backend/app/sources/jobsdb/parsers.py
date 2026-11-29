from __future__ import annotations

from typing import Any

from app.sources.seek.config import JOBSDB_HK_CONFIG
from app.sources.seek.parsers import (
    extract_seek_redux_data,
    parse_seek_detail_page,
    parse_seek_detail_redux_data,
    parse_seek_search_response,
    transform_seek_job,
)


def _transform_job(raw_job: dict[str, Any]) -> dict[str, Any]:
    return transform_seek_job(raw_job, site_config=JOBSDB_HK_CONFIG)


def parse_search_response(payload: dict[str, Any]) -> dict[str, Any]:
    return parse_seek_search_response(payload, site_config=JOBSDB_HK_CONFIG)


def _extract_redux_data(page_html: str) -> dict[str, Any] | None:
    return extract_seek_redux_data(page_html)


def parse_detail_redux_data(
    redux_data: dict[str, Any], job_id: str
) -> dict[str, Any] | None:
    return parse_seek_detail_redux_data(
        redux_data, job_id, site_config=JOBSDB_HK_CONFIG
    )


def parse_detail_page(page_html: str, *, job_id: str) -> dict[str, Any] | None:
    return parse_seek_detail_page(
        page_html, job_id=job_id, site_config=JOBSDB_HK_CONFIG
    )


__all__ = [
    "_extract_redux_data",
    "_transform_job",
    "parse_detail_page",
    "parse_detail_redux_data",
    "parse_search_response",
]
