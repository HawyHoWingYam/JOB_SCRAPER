from __future__ import annotations

import json
from html import unescape
from typing import Any

from app.job_intelligence.foundation import Provenance
from app.job_intelligence.source_attributes.adapters import SeekSourceEvidenceAdapter
from app.sources.seek.config import (
    JOBSDB_HK_CONFIG,
    SeekSiteConfig,
    get_seek_site_config,
)
from app.utils.time import utc_now


def transform_seek_job(
    raw_job: dict[str, Any],
    *,
    site_config: SeekSiteConfig | str = JOBSDB_HK_CONFIG,
) -> dict[str, Any]:
    """Transform one raw SEEK v5 search item into a normalized listing dict."""
    config = get_seek_site_config(site_config)
    advertiser = raw_job.get("advertiser") or {}
    if not isinstance(advertiser, dict):
        advertiser = {}
    raw_locations = raw_job.get("locations")
    locations = raw_locations if isinstance(raw_locations, list) and raw_locations else [{}]
    first_location = locations[0] if isinstance(locations[0], dict) else {}
    raw_classifications = raw_job.get("classifications")
    classifications = (
        raw_classifications
        if isinstance(raw_classifications, list) and raw_classifications
        else [{}]
    )
    first_classification = (
        classifications[0] if isinstance(classifications[0], dict) else {}
    )
    work_arrangements_container = raw_job.get("workArrangements") or {}
    work_arrangements = (
        work_arrangements_container.get("data", [])
        if isinstance(work_arrangements_container, dict)
        else []
    )
    branding = raw_job.get("branding") or {}
    if not isinstance(branding, dict):
        branding = {}

    source_attribute_evidence = SeekSourceEvidenceAdapter(
        source_site=config.source_site
    ).extract(
        raw_job,
        provenance=Provenance(
            method=f"{config.source_site}-listing-payload",
            source_site=config.source_site,
            evidence_refs=(
                {
                    "kind": "listing-payload",
                    "source_job_id": str(raw_job.get("id") or ""),
                },
            ),
            captured_at=utc_now(),
        ),
    )

    country_code = (
        str(first_location.get("countryCode") or "").strip().upper()
        or config.country_code
    )

    return {
        "source_site": config.source_site,
        "external_id": raw_job.get("id"),
        "title": raw_job.get("title"),
        "company_name": raw_job.get("companyName"),
        "advertiser_id": advertiser.get("id"),
        "advertiser_name": advertiser.get("description"),
        "bullet_points": raw_job.get("bulletPoints", []),
        "location": first_location.get("label"),
        "country_code": country_code,
        "salary_label": raw_job.get("salaryLabel"),
        "listing_date": raw_job.get("listingDate"),
        "listing_date_display": raw_job.get("listingDateDisplay"),
        "teaser": raw_job.get("teaser"),
        "work_types": raw_job.get("workTypes", []),
        "work_arrangements": [
            arr.get("label", {}).get("text")
            for arr in work_arrangements
            if isinstance(arr, dict)
            and isinstance(arr.get("label"), dict)
            and arr.get("label", {}).get("text")
        ],
        "classification_id": (
            first_classification.get("classification", {}).get("id")
            if isinstance(first_classification.get("classification"), dict)
            else None
        ),
        "classification_name": (
            first_classification.get("classification", {}).get("description")
            if isinstance(first_classification.get("classification"), dict)
            else None
        ),
        "logo_url": branding.get("serpLogoUrl"),
        "source_attribute_evidence": source_attribute_evidence.to_payload(),
    }


def parse_seek_search_response(
    payload: dict[str, Any],
    *,
    site_config: SeekSiteConfig | str = JOBSDB_HK_CONFIG,
) -> dict[str, Any]:
    """Parse one SEEK APAC v5 listing response payload."""
    config = get_seek_site_config(site_config)
    jobs = payload.get("data") or []
    transformed = [
        transform_seek_job(job, site_config=config)
        for job in jobs
        if isinstance(job, dict)
    ]
    return {
        "source_site": config.source_site,
        "total_count": payload.get("totalCount", 0),
        "jobs": transformed,
        "raw_data": payload,
    }


def extract_seek_redux_data(page_html: str) -> dict[str, Any] | None:
    """Extract the embedded `window.SEEK_REDUX_DATA` JSON object from detail HTML."""
    marker = "window.SEEK_REDUX_DATA"
    start_idx = page_html.find(marker)
    if start_idx == -1:
        return None

    brace_start = page_html.find("{", start_idx)
    if brace_start == -1:
        return None

    depth = 0
    in_string = False
    escape_next = False
    end_idx = brace_start

    for i, char in enumerate(page_html[brace_start:], brace_start):
        if escape_next:
            escape_next = False
            continue

        if char == "\\" and in_string:
            escape_next = True
            continue

        if char == '"' and not escape_next:
            in_string = not in_string
            continue

        if not in_string:
            if char == "{":
                depth += 1
            elif char == "}":
                depth -= 1
                if depth == 0:
                    end_idx = i + 1
                    break

    if depth != 0:
        return None

    try:
        return json.loads(page_html[brace_start:end_idx])
    except json.JSONDecodeError:
        return None


def parse_seek_detail_redux_data(
    redux_data: dict[str, Any],
    job_id: str,
    *,
    site_config: SeekSiteConfig | str = JOBSDB_HK_CONFIG,
) -> dict[str, Any] | None:
    """Parse one SEEK APAC `window.SEEK_REDUX_DATA` job detail payload."""
    config = get_seek_site_config(site_config)
    try:
        job_details_container = redux_data.get("jobdetails", {})
        result = job_details_container.get("result", {})
        job = result.get("job", {})

        if not job or not isinstance(job, dict):
            return None

        tracking = job.get("tracking", {})
        classification_info = (
            tracking.get("classificationInfo", {})
            if isinstance(tracking, dict)
            else {}
        )
        content_html = job.get("content", "")
        listed_at = job.get("listedAt", {})
        listing_date = (
            listed_at.get("dateTimeUtc") if isinstance(listed_at, dict) else None
        )
        expires_at = job.get("expiresAt", {})
        expiry_date = (
            expires_at.get("dateTimeUtc") if isinstance(expires_at, dict) else None
        )
        work_types = job.get("workTypes", {})
        work_type = (
            work_types.get("label", "") if isinstance(work_types, dict) else ""
        )
        location = job.get("location", {})
        location_label = (
            location.get("label", "") if isinstance(location, dict) else ""
        )
        raw_country_code = (
            location.get("countryCode") if isinstance(location, dict) else None
        )
        country_code = (
            str(raw_country_code or "").strip().upper() or config.country_code
        )
        advertiser = job.get("advertiser", {})
        advertiser_id = (
            advertiser.get("id", "") if isinstance(advertiser, dict) else ""
        )
        advertiser_name = (
            advertiser.get("name", "") if isinstance(advertiser, dict) else ""
        )

        source_attribute_evidence = SeekSourceEvidenceAdapter(
            source_site=config.source_site
        ).extract(
            {
                "classifications": [
                    {
                        "classification": {
                            "id": classification_info.get("classificationId"),
                            "description": classification_info.get("classification"),
                        },
                        "subclassification": {
                            "id": classification_info.get("subClassificationId"),
                            "description": classification_info.get("subClassification"),
                        },
                    }
                ],
                "workTypes": [work_type] if work_type else [],
            },
            provenance=Provenance(
                method=f"{config.source_site}-detail-payload",
                source_site=config.source_site,
                evidence_refs=(
                    {
                        "kind": "detail-payload",
                        "source_job_id": job_id,
                    },
                ),
                captured_at=utc_now(),
            ),
        )

        return {
            "source_site": config.source_site,
            "source_job_id": job_id,
            "jobsdb_id": job_id,
            "title": job.get("title", ""),
            "abstract": job.get("abstract", ""),
            "description_html": unescape(content_html) if content_html else "",
            "classification_id": classification_info.get("classificationId"),
            "classification": classification_info.get("classification"),
            "subclassification_id": classification_info.get("subClassificationId"),
            "subclassification": classification_info.get("subClassification"),
            "location": location_label,
            "country_code": country_code,
            "work_type": work_type,
            "salary": job.get("salary"),
            "listing_date": listing_date,
            "expiry_date": expiry_date,
            "is_expired": job.get("isExpired", False),
            "advertiser_id": advertiser_id,
            "advertiser_name": advertiser_name,
            "status": job.get("status", ""),
            "scraped_at": utc_now().isoformat(),
            "source_attribute_evidence": source_attribute_evidence.to_payload(),
        }
    except (KeyError, TypeError):
        return None


def parse_seek_detail_page(
    page_html: str,
    *,
    job_id: str,
    site_config: SeekSiteConfig | str = JOBSDB_HK_CONFIG,
) -> dict[str, Any] | None:
    """Extract and parse a SEEK APAC job detail page HTML."""
    redux_data = extract_seek_redux_data(page_html)
    if not redux_data:
        return None
    return parse_seek_detail_redux_data(redux_data, job_id, site_config=site_config)


__all__ = [
    "extract_seek_redux_data",
    "parse_seek_detail_page",
    "parse_seek_detail_redux_data",
    "parse_seek_search_response",
    "transform_seek_job",
]
