from __future__ import annotations

import json
from typing import Any


_SOURCE_JOB_BASE_URLS = {
    "jobsdb": "https://hk.jobsdb.com/job",
    "ctgoodjobs": "https://jobs.ctgoodjobs.hk/job",
    "offertoday": "https://www.offertoday.com/hk/job",
    "jobstreet_sg": "https://sg.jobstreet.com/job",
    "linkedin": "https://www.linkedin.com/jobs/view",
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
        if source != "jobsdb" and job_id.lower().startswith(prefix)
        else job_id
    )
    return f"{_SOURCE_JOB_BASE_URLS.get(source, _SOURCE_JOB_BASE_URLS['jobsdb'])}/{identity}"
