from __future__ import annotations

import json
from typing import Any


from app.sources.registry import ALL_SOURCE_SPECS

_SOURCE_JOB_BASE_URLS: dict[str, str] = {
    spec.key: spec.base_job_url
    for spec in ALL_SOURCE_SPECS
    if spec.base_job_url
}


def build_job_url(source_site: str | None, job_id: str | None) -> str | None:
    """Build a canonical source job URL from ``source_site`` and compat/raw ``job_id``."""
    return resolve_original_job_url(
        job_id=job_id,
        source_site=source_site,
        raw_data=None,
    )


def resolve_original_job_url(
    *,
    job_id: str | None,
    source_site: str | None,
    raw_data: Any = None,
) -> str | None:
    """Resolve a collected Job's URL; Manual Entry has no Source post."""
    source = (source_site or "jobsdb").strip().lower()
    if source == "manual":
        return None
    if isinstance(raw_data, str):
        try:
            raw_data = json.loads(raw_data)
        except json.JSONDecodeError:
            raw_data = None
    if source == "social_post":
        if isinstance(raw_data, dict):
            post_url = raw_data.get("post_url")
            if isinstance(post_url, str) and post_url.startswith(
                ("http://", "https://")
            ):
                return post_url
        return None
    if not job_id:
        return None
    if isinstance(raw_data, dict):
        for key in ("canonical_job_url", "job_url", "url"):
            value = raw_data.get(key)
            if isinstance(value, str) and value.startswith(("http://", "https://")):
                return value
    prefix = f"{source}:"
    identity = (
        job_id[len(prefix) :]
        if source != "jobsdb" and job_id.lower().startswith(prefix)
        else job_id
    )
    base_url = _SOURCE_JOB_BASE_URLS.get(source)
    if base_url is None:
        return None
    if base_url.endswith("="):
        return f"{base_url}{identity}"
    return f"{base_url.rstrip('/')}/{identity}"
