from __future__ import annotations

import json
from typing import Any


_SOURCE_JOB_BASE_URLS = {
    "jobsdb": "https://hk.jobsdb.com/job",
    "ctgoodjobs": "https://jobs.ctgoodjobs.hk/job",
    "offertoday": "https://www.offertoday.com/hk/job",
}


def resolve_original_job_url(
    *,
    job_id: str | None,
    source_site: str | None,
    raw_data: Any = None,
) -> str | None:
    """Resolve a collected Job's URL; Manual Entry has no Source post."""
    source = (source_site or "jobsdb").strip().lower()
    if source == "manual" or not job_id:
        return None
    if isinstance(raw_data, str):
        try:
            raw_data = json.loads(raw_data)
        except json.JSONDecodeError:
            raw_data = None
    if isinstance(raw_data, dict):
        for key in ("canonical_job_url", "job_url", "url"):
            value = raw_data.get(key)
            if isinstance(value, str) and value.startswith(("http://", "https://")):
                return value
    prefix = f"{source}:"
    identity = (
        job_id[len(prefix) :]
        if source != "jobsdb" and job_id.startswith(prefix)
        else job_id
    )
    return f"{_SOURCE_JOB_BASE_URLS.get(source, _SOURCE_JOB_BASE_URLS['jobsdb'])}/{identity}"
