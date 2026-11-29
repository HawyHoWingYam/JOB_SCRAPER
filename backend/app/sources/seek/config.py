from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class SeekSiteConfig:
    """Immutable configuration for one SEEK APAC site (JobsDB HK, JobStreet SG, etc.)."""

    source_site: str
    base_url: str
    listing_api_url: str
    site_key: str
    locale: str
    accept_language: str
    country_code: str
    default_currency: str
    adapter_key: str
    profile_dir: str

    @property
    def search_api_url(self) -> str:
        return self.listing_api_url

    def job_detail_url(self, job_id: str | int) -> str:
        raw_id = str(job_id or "").strip()
        prefix = f"{self.source_site}:"
        raw_id = raw_id.removeprefix(prefix)
        return f"{self.base_url.rstrip('/')}/job/{raw_id}"


JOBSDB_HK_CONFIG = SeekSiteConfig(
    source_site="jobsdb",
    base_url="https://hk.jobsdb.com",
    listing_api_url="https://hk.jobsdb.com/api/jobsearch/v5/search",
    site_key="HK-Main",
    locale="en-HK",
    accept_language="en-HK,en;q=0.9,zh-HK;q=0.8",
    country_code="HK",
    default_currency="HKD",
    adapter_key="jobsdb.classification",
    profile_dir="jobsdb",
)

JOBSTREET_SG_CONFIG = SeekSiteConfig(
    source_site="jobstreet_sg",
    base_url="https://sg.jobstreet.com",
    listing_api_url="https://sg.jobstreet.com/api/jobsearch/v5/search",
    site_key="SG-Main",
    locale="en-SG",
    accept_language="en-SG,en;q=0.9",
    country_code="SG",
    default_currency="SGD",
    adapter_key="jobstreet_sg.classification",
    profile_dir="jobstreet_sg",
)

SEEK_SITES: dict[str, SeekSiteConfig] = {
    JOBSDB_HK_CONFIG.source_site: JOBSDB_HK_CONFIG,
    JOBSTREET_SG_CONFIG.source_site: JOBSTREET_SG_CONFIG,
}


def get_seek_site_config(site: SeekSiteConfig | str) -> SeekSiteConfig:
    """Resolve a SeekSiteConfig instance or registered source_site key."""
    if isinstance(site, SeekSiteConfig):
        return site
    normalized = str(site or "").strip().lower()
    if normalized not in SEEK_SITES:
        raise KeyError(f"Unknown SEEK source site: {site!r}")
    return SEEK_SITES[normalized]


__all__ = [
    "JOBSDB_HK_CONFIG",
    "JOBSTREET_SG_CONFIG",
    "SEEK_SITES",
    "SeekSiteConfig",
    "get_seek_site_config",
]
