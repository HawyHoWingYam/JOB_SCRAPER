"""Shared SEEK APAC platform adapter (JobsDB HK + JobStreet SG)."""

from app.sources.seek.config import (
    JOBSDB_HK_CONFIG,
    JOBSTREET_SG_CONFIG,
    SEEK_SITES,
    SeekSiteConfig,
    get_seek_site_config,
)
from app.sources.seek.parsers import (
    extract_seek_redux_data,
    parse_seek_detail_page,
    parse_seek_detail_redux_data,
    parse_seek_search_response,
    transform_seek_job,
)
from app.sources.seek.request import (
    SEEK_LISTING_PAGE_SIZE,
    build_seek_request_headers,
    build_seek_search_params,
    build_seek_search_url,
    fetch_seek_detail_html,
    fetch_seek_listing_page,
    raise_if_seek_access_blocked,
)

__all__ = [
    "JOBSDB_HK_CONFIG",
    "JOBSTREET_SG_CONFIG",
    "SEEK_LISTING_PAGE_SIZE",
    "SEEK_SITES",
    "SeekSiteConfig",
    "build_seek_request_headers",
    "build_seek_search_params",
    "build_seek_search_url",
    "extract_seek_redux_data",
    "fetch_seek_detail_html",
    "fetch_seek_listing_page",
    "get_seek_site_config",
    "parse_seek_detail_page",
    "parse_seek_detail_redux_data",
    "parse_seek_search_response",
    "raise_if_seek_access_blocked",
    "transform_seek_job",
]
