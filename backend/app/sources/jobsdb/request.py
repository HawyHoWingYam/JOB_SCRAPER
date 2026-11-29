from __future__ import annotations

from app.sources.seek.config import JOBSDB_HK_CONFIG
from app.sources.seek.request import (
    SEEK_LISTING_PAGE_SIZE,
    build_seek_search_params,
    build_seek_search_url,
)

JOBSDB_LISTING_API_URL = JOBSDB_HK_CONFIG.listing_api_url
JOBSDB_LISTING_PAGE_SIZE = SEEK_LISTING_PAGE_SIZE


def build_jobsdb_search_params(
    classification_id: int | str,
    *,
    page: int = 1,
    page_size: int = JOBSDB_LISTING_PAGE_SIZE,
) -> dict[str, int | str]:
    """Build the one authoritative JobsDB listing constraint."""
    return build_seek_search_params(
        classification_id,
        site_config=JOBSDB_HK_CONFIG,
        page=page,
        page_size=page_size,
    )


def build_jobsdb_search_url(
    classification_id: int | str,
    *,
    page: int = 1,
    page_size: int = JOBSDB_LISTING_PAGE_SIZE,
) -> str:
    return build_seek_search_url(
        classification_id,
        site_config=JOBSDB_HK_CONFIG,
        page=page,
        page_size=page_size,
    )


__all__ = [
    "JOBSDB_LISTING_API_URL",
    "JOBSDB_LISTING_PAGE_SIZE",
    "build_jobsdb_search_params",
    "build_jobsdb_search_url",
]
