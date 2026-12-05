from __future__ import annotations

from typing import Any

from app.sources.registry import (
    ALL_SOURCE_SPECS,
    SOURCE_GROUP_LABELS,
    SOURCE_GROUP_ORDER,
    SOURCE_SPEC_BY_KEY,
    get_source_spec,
)

SUPPORTED_SOURCE_SITES: tuple[str, ...] = tuple(spec.key for spec in ALL_SOURCE_SPECS)

# Active crawlable external sources in the current stage.
ACTIVE_CRAWL_SOURCE_SITES: tuple[str, ...] = SUPPORTED_SOURCE_SITES

# Historical 5-source CHECK expression preserved strictly for immutable Alembic migration 0004.
SOURCE_SITE_CHECK_SQL: str = (
    "source_site IN ('jobsdb', 'ctgoodjobs', 'offertoday', 'jobstreet_sg', 'linkedin')"
)

# Portable SQL slug CHECK expression used by ORM metadata (ADR-0017; works on both
# PostgreSQL & SQLite). Alembic migration 0010 enforces PostgreSQL regex `^[a-z][a-z0-9_]{1,31}$`.
SOURCE_SITE_SLUG_CHECK_SQL: str = (
    "source_site IS NOT NULL "
    "AND length(trim(source_site)) >= 2 "
    "AND length(source_site) <= 32 "
    "AND lower(source_site) = source_site"
)

SOURCE_LABELS: dict[str, str] = {spec.key: spec.label for spec in ALL_SOURCE_SPECS}

SOURCE_CATEGORY_ID_TYPES: dict[str, str] = {
    spec.key: spec.category_id_type for spec in ALL_SOURCE_SPECS
}

SOURCE_DEFAULT_MAX_PAGES: dict[str, int] = {
    spec.key: spec.default_max_pages for spec in ALL_SOURCE_SPECS
}

SOURCE_HEADED_RUNTIME_MODES: dict[str, str] = {
    spec.key: spec.headed_runtime_mode for spec in ALL_SOURCE_SPECS
}

SOURCE_DEFAULT_COUNTRY_CODES: dict[str, str] = {
    spec.key: spec.country_code for spec in ALL_SOURCE_SPECS
}


def list_supported_source_sites() -> tuple[str, ...]:
    return SUPPORTED_SOURCE_SITES


def list_active_crawl_source_sites() -> tuple[str, ...]:
    return ACTIVE_CRAWL_SOURCE_SITES


def is_supported_source_site(source_site: str | None) -> bool:
    return str(source_site or "").strip().lower() in SOURCE_SPEC_BY_KEY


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
        spec = get_source_spec(source_site)
        if spec is None:
            continue
        headed_runtime_mode = spec.headed_runtime_mode
        payload[source_site] = {
            "key": source_site,
            "label": spec.label,
            "origin_label": spec.resolved_origin_label,
            "group": spec.group,
            "group_label": spec.group_label,
            "category_id_type": spec.category_id_type,
            "country_code": spec.country_code,
            "transport": spec.transport,
            "is_browser_backed": spec.is_browser_backed,
            "is_agency": spec.is_agency,
            "canonical_agency_name": spec.canonical_agency_name,
            "payload_hydrates_detail": spec.payload_hydrates_detail,
            "requires_single_classification": spec.requires_single_classification,
            "supported_crawl_modes": list(get_supported_crawl_modes(source_site)),
            "default_crawl_mode": resolve_crawl_mode(source_site, None),
            "default_max_pages": spec.default_max_pages,
            "default_run_page_cap": spec.default_run_page_cap,
            "headed_runtime_mode": headed_runtime_mode,
            "headed_runtime_requires_worker": headed_runtime_mode == "external_worker",
            "allowed_proxy_modes": list(spec.resolved_allowed_proxy_modes),
            "default_proxy_mode": spec.default_proxy_mode,
            "polite_pacing": spec.to_pacing_preset_dict("polite"),
            "balanced_pacing": spec.to_pacing_preset_dict("balanced"),
            "balanced_listing_concurrency": spec.balanced_listing_concurrency,
            "balanced_detail_concurrency": spec.balanced_detail_concurrency,
        }
    return payload


def build_source_groups() -> list[dict[str, str]]:
    return [
        {"key": group_key, "label": SOURCE_GROUP_LABELS[group_key]}
        for group_key in SOURCE_GROUP_ORDER
    ]
