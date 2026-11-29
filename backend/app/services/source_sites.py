from __future__ import annotations

from typing import Any

SUPPORTED_SOURCE_SITES: tuple[str, ...] = (
    "jobsdb",
    "ctgoodjobs",
    "offertoday",
    "jobstreet_sg",
    "linkedin",
)

# Active crawlable external sources in the current stage (LinkedIn crawler is Stage 5).
ACTIVE_CRAWL_SOURCE_SITES: tuple[str, ...] = (
    "jobsdb",
    "ctgoodjobs",
    "offertoday",
    "jobstreet_sg",
)

SOURCE_SITE_CHECK_SQL: str = (
    "source_site IN ("
    + ", ".join(f"'{source_site}'" for source_site in SUPPORTED_SOURCE_SITES)
    + ")"
)

SOURCE_LABELS = {
    "jobsdb": "JobsDB",
    "ctgoodjobs": "CTgoodjobs",
    "offertoday": "OfferToday",
    "jobstreet_sg": "JobStreet SG",
    "linkedin": "LinkedIn",
}

SOURCE_CATEGORY_ID_TYPES = {
    "jobsdb": "integer",
    "ctgoodjobs": "string",
    "offertoday": "integer",
    "jobstreet_sg": "integer",
    "linkedin": "string",
}

SOURCE_DEFAULT_MAX_PAGES = {
    "jobsdb": 3,
    "ctgoodjobs": 3,
    "offertoday": 100,
    "jobstreet_sg": 3,
    "linkedin": 3,
}

SOURCE_HEADED_RUNTIME_MODES = {
    "jobsdb": "source_executor",
    "ctgoodjobs": "source_executor",
    "offertoday": "in_process",
    "jobstreet_sg": "source_executor",
    "linkedin": "source_executor",
}

SOURCE_DEFAULT_COUNTRY_CODES = {
    "jobsdb": "HK",
    "ctgoodjobs": "HK",
    "offertoday": "HK",
    "jobstreet_sg": "SG",
    "linkedin": "HK",
}


def list_supported_source_sites() -> tuple[str, ...]:
    return SUPPORTED_SOURCE_SITES


def list_active_crawl_source_sites() -> tuple[str, ...]:
    return ACTIVE_CRAWL_SOURCE_SITES


def is_supported_source_site(source_site: str | None) -> bool:
    return str(source_site or "").strip().lower() in SUPPORTED_SOURCE_SITES


def resolve_default_max_pages(source_site: str | None) -> int:
    normalized = str(source_site or "").strip().lower()
    return SOURCE_DEFAULT_MAX_PAGES.get(normalized, 3)


def resolve_default_country_code(source_site: str | None) -> str:
    normalized = str(source_site or "").strip().lower()
    return SOURCE_DEFAULT_COUNTRY_CODES.get(normalized, "HK")


def build_source_sites(*, include_inactive: bool = False) -> dict[str, dict[str, Any]]:
    from app.crawl_modes import get_supported_crawl_modes, resolve_crawl_mode

    sources = (
        list_supported_source_sites()
        if include_inactive
        else list_active_crawl_source_sites()
    )
    payload: dict[str, dict[str, Any]] = {}
    for source_site in sources:
        headed_runtime_mode = SOURCE_HEADED_RUNTIME_MODES.get(
            source_site, "source_executor"
        )
        payload[source_site] = {
            "key": source_site,
            "label": SOURCE_LABELS[source_site],
            "category_id_type": SOURCE_CATEGORY_ID_TYPES[source_site],
            "country_code": resolve_default_country_code(source_site),
            "supported_crawl_modes": list(get_supported_crawl_modes(source_site)),
            "default_crawl_mode": resolve_crawl_mode(source_site, None),
            "default_max_pages": resolve_default_max_pages(source_site),
            "headed_runtime_mode": headed_runtime_mode,
            "headed_runtime_requires_worker": headed_runtime_mode == "external_worker",
        }
    return payload
