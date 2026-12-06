"""Declarative single source of truth for all external job Sources (ADR-0017)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal

SourceGroup = Literal["boards", "ecosystems", "agencies"]
SourceTransport = Literal["http", "browser"]
SourceExecutionKind = Literal["legacy", "generic"]
CrawlModeLiteral = Literal["headless", "headed"]
ProxyModeLiteral = Literal[
    "direct",
    "sticky_session",
    "rotating_request",
    "direct_or_static_only",
]

SOURCE_GROUP_ORDER: tuple[SourceGroup, ...] = ("boards", "ecosystems", "agencies")

SOURCE_GROUP_LABELS: dict[SourceGroup, str] = {
    "boards": "Job Boards",
    "ecosystems": "HK Public & Tech Ecosystems",
    "agencies": "Recruitment Agencies",
}

PacingTuple = tuple[float, float, int, float]

# Reusable pacing profiles for generic sources.
_OPENDATA_POLITE_DETAIL: PacingTuple = (0.5, 1.0, 30, 10.0)
_OPENDATA_POLITE_LISTING: PacingTuple = (0.5, 1.0, 30, 10.0)
_OPENDATA_BALANCED_DETAIL: PacingTuple = (0.2, 0.5, 50, 5.0)
_OPENDATA_BALANCED_LISTING: PacingTuple = (0.2, 0.5, 50, 5.0)

_JOBSPY_POLITE_DETAIL: PacingTuple = (0.5, 1.0, 30, 10.0)
_JOBSPY_POLITE_LISTING: PacingTuple = (4.0, 8.0, 6, 60.0)
_JOBSPY_BALANCED_DETAIL: PacingTuple = (0.2, 0.5, 50, 5.0)
_JOBSPY_BALANCED_LISTING: PacingTuple = (2.5, 5.0, 8, 30.0)

_HTTP_BOARD_POLITE_DETAIL: PacingTuple = (1.5, 3.0, 15, 30.0)
_HTTP_BOARD_POLITE_LISTING: PacingTuple = (2.0, 4.0, 12, 30.0)
_HTTP_BOARD_BALANCED_DETAIL: PacingTuple = (0.8, 1.8, 25, 15.0)
_HTTP_BOARD_BALANCED_LISTING: PacingTuple = (1.2, 2.5, 18, 20.0)

_HTTP_AGENCY_POLITE_DETAIL: PacingTuple = (1.5, 3.0, 15, 30.0)
_HTTP_AGENCY_POLITE_LISTING: PacingTuple = (2.0, 4.0, 12, 30.0)
_HTTP_AGENCY_BALANCED_DETAIL: PacingTuple = (0.8, 1.8, 25, 15.0)
_HTTP_AGENCY_BALANCED_LISTING: PacingTuple = (1.2, 2.5, 18, 20.0)

_BROWSER_WAF_POLITE_DETAIL: PacingTuple = (3.5, 7.0, 10, 60.0)
_BROWSER_WAF_POLITE_LISTING: PacingTuple = (5.0, 10.0, 6, 60.0)
_BROWSER_WAF_BALANCED_DETAIL: PacingTuple = (2.0, 4.0, 15, 30.0)
_BROWSER_WAF_BALANCED_LISTING: PacingTuple = (3.0, 6.0, 10, 45.0)


@dataclass(frozen=True)
class SourceSpec:
    """Authoritative declarative metadata for one external Job Source."""

    key: str
    label: str
    group: SourceGroup
    country_code: str = "HK"
    transport: SourceTransport = "http"
    category_id_type: Literal["integer", "string"] = "string"
    default_max_pages: int = 5
    default_run_page_cap: int = 200
    headed_runtime_mode: str = "source_executor"
    default_crawl_mode: CrawlModeLiteral = "headless"
    supported_crawl_modes: tuple[CrawlModeLiteral, ...] | None = None
    allowed_proxy_modes: tuple[ProxyModeLiteral, ...] | None = None
    default_proxy_mode: ProxyModeLiteral = "direct"
    polite_detail_pacing: PacingTuple = _HTTP_BOARD_POLITE_DETAIL
    polite_listing_pacing: PacingTuple = _HTTP_BOARD_POLITE_LISTING
    balanced_detail_pacing: PacingTuple = _HTTP_BOARD_BALANCED_DETAIL
    balanced_listing_pacing: PacingTuple = _HTTP_BOARD_BALANCED_LISTING
    balanced_listing_concurrency: int = 2
    balanced_detail_concurrency: int = 4
    base_job_url: str | None = None
    default_blocked_url: str | None = None
    browser_profile_dir_name: str | None = None
    origin_label: str | None = None
    is_agency: bool = False
    canonical_agency_name: str | None = None
    payload_hydrates_detail: bool = False
    requires_single_classification: bool = False
    execution_kind: SourceExecutionKind = "generic"
    adapter_key: str | None = None

    @property
    def is_browser_backed(self) -> bool:
        return self.transport == "browser"

    @property
    def resolved_supported_crawl_modes(self) -> tuple[CrawlModeLiteral, ...]:
        if self.supported_crawl_modes is not None:
            return self.supported_crawl_modes
        return ("headless", "headed") if self.is_browser_backed else ("headless",)

    @property
    def resolved_allowed_proxy_modes(self) -> tuple[ProxyModeLiteral, ...]:
        if self.allowed_proxy_modes is not None:
            return self.allowed_proxy_modes
        return (
            ("direct", "sticky_session")
            if self.is_browser_backed
            else ("direct", "rotating_request")
        )

    @property
    def resolved_adapter_key(self) -> str:
        if self.adapter_key:
            return self.adapter_key
        return f"{self.key}.catalog"

    @property
    def resolved_browser_profile_dir_name(self) -> str | None:
        if self.browser_profile_dir_name:
            return self.browser_profile_dir_name
        if self.is_browser_backed:
            return f"{self.key.replace('_', '-')}-browser-profile"
        return None

    @property
    def resolved_origin_label(self) -> str:
        return self.origin_label or self.label

    @property
    def group_label(self) -> str:
        return SOURCE_GROUP_LABELS[self.group]

    def to_pacing_preset_dict(self, profile: Literal["polite", "balanced"]) -> dict[str, Any]:
        detail = (
            self.polite_detail_pacing
            if profile == "polite"
            else self.balanced_detail_pacing
        )
        listing = (
            self.polite_listing_pacing
            if profile == "polite"
            else self.balanced_listing_pacing
        )
        return {
            "interval_min_seconds": detail[0],
            "interval_max_seconds": detail[1],
            "burst_size": detail[2],
            "burst_pause_seconds": detail[3],
            "listing_interval_min_seconds": listing[0],
            "listing_interval_max_seconds": listing[1],
            "listing_burst_size": listing[2],
            "listing_burst_pause_seconds": listing[3],
            "listing_concurrency": (
                1 if profile == "polite" else self.balanced_listing_concurrency
            ),
            "detail_concurrency": (
                1 if profile == "polite" else self.balanced_detail_concurrency
            ),
            "lightweight_page_mode": False,
        }


ALL_SOURCE_SPECS: tuple[SourceSpec, ...] = (
    # ------------------------------------------------------------------
    # Legacy Sources (5) — preserved exact behavior & defaults
    # ------------------------------------------------------------------
    SourceSpec(
        key="jobsdb",
        label="JobsDB",
        group="boards",
        country_code="HK",
        transport="browser",
        category_id_type="integer",
        default_max_pages=3,
        default_run_page_cap=500,
        headed_runtime_mode="source_executor",
        default_crawl_mode="headless",
        supported_crawl_modes=("headless", "headed"),
        allowed_proxy_modes=("direct", "sticky_session"),
        default_proxy_mode="direct",
        polite_detail_pacing=(4.0, 8.0, 10, 60.0),
        polite_listing_pacing=(15.0, 25.0, 5, 60.0),
        balanced_detail_pacing=(2.0, 4.0, 25, 20.0),
        balanced_listing_pacing=(12.0, 20.0, 6, 45.0),
        balanced_listing_concurrency=2,
        balanced_detail_concurrency=3,
        base_job_url="https://hk.jobsdb.com/job",
        default_blocked_url="https://hk.jobsdb.com/jobs",
        browser_profile_dir_name="jobsdb-browser-profile",
        execution_kind="legacy",
        adapter_key="jobsdb.classification",
    ),
    SourceSpec(
        key="ctgoodjobs",
        label="CTgoodjobs",
        origin_label="CTGoodJobs",
        group="boards",
        country_code="HK",
        transport="browser",
        category_id_type="string",
        default_max_pages=3,
        default_run_page_cap=500,
        headed_runtime_mode="source_executor",
        default_crawl_mode="headless",
        supported_crawl_modes=("headless", "headed"),
        allowed_proxy_modes=("direct", "rotating_request"),
        default_proxy_mode="rotating_request",
        polite_detail_pacing=(3.5, 7.0, 12, 60.0),
        polite_listing_pacing=(4.0, 8.0, 10, 60.0),
        balanced_detail_pacing=(2.0, 4.0, 20, 30.0),
        balanced_listing_pacing=(3.0, 6.0, 12, 45.0),
        balanced_listing_concurrency=2,
        balanced_detail_concurrency=2,
        base_job_url="https://jobs.ctgoodjobs.hk/job",
        default_blocked_url="https://jobs.ctgoodjobs.hk/jobs",
        browser_profile_dir_name="ctgoodjobs-browser-profile",
        execution_kind="legacy",
        adapter_key="ctgoodjobs.category",
    ),
    SourceSpec(
        key="offertoday",
        label="OfferToday",
        group="boards",
        country_code="HK",
        transport="browser",
        category_id_type="integer",
        default_max_pages=100,
        default_run_page_cap=300,
        headed_runtime_mode="in_process",
        default_crawl_mode="headless",
        supported_crawl_modes=("headless", "headed"),
        allowed_proxy_modes=("direct", "direct_or_static_only"),
        default_proxy_mode="direct_or_static_only",
        polite_detail_pacing=(2.5, 5.0, 15, 45.0),
        polite_listing_pacing=(3.0, 6.0, 15, 45.0),
        balanced_detail_pacing=(2.0, 4.0, 20, 30.0),
        balanced_listing_pacing=(2.5, 5.0, 15, 45.0),
        balanced_listing_concurrency=1,
        balanced_detail_concurrency=2,
        base_job_url="https://www.offertoday.com/hk/job",
        default_blocked_url="https://www.offertoday.com/hk/search",
        browser_profile_dir_name="offertoday-browser-profile",
        requires_single_classification=True,
        execution_kind="legacy",
        adapter_key="offertoday.category",
    ),
    SourceSpec(
        key="jobstreet_sg",
        label="JobStreet SG",
        group="boards",
        country_code="SG",
        transport="browser",
        category_id_type="integer",
        default_max_pages=3,
        default_run_page_cap=500,
        headed_runtime_mode="source_executor",
        default_crawl_mode="headless",
        supported_crawl_modes=("headless", "headed"),
        allowed_proxy_modes=("direct", "sticky_session"),
        default_proxy_mode="direct",
        polite_detail_pacing=(4.0, 8.0, 10, 60.0),
        polite_listing_pacing=(15.0, 25.0, 5, 60.0),
        balanced_detail_pacing=(2.0, 4.0, 25, 20.0),
        balanced_listing_pacing=(12.0, 20.0, 6, 45.0),
        balanced_listing_concurrency=2,
        balanced_detail_concurrency=3,
        base_job_url="https://sg.jobstreet.com/job",
        default_blocked_url="https://sg.jobstreet.com/jobs",
        browser_profile_dir_name="jobstreet-sg-browser-profile",
        execution_kind="legacy",
        adapter_key="jobstreet_sg.classification",
    ),
    SourceSpec(
        key="linkedin",
        label="LinkedIn",
        group="boards",
        country_code="HK",
        transport="http",
        category_id_type="string",
        default_max_pages=39,
        default_run_page_cap=1500,
        headed_runtime_mode="source_executor",
        default_crawl_mode="headless",
        supported_crawl_modes=("headless",),
        allowed_proxy_modes=("direct", "rotating_request"),
        default_proxy_mode="rotating_request",
        polite_detail_pacing=(5.0, 10.0, 8, 90.0),
        polite_listing_pacing=(6.0, 12.0, 6, 90.0),
        balanced_detail_pacing=(3.0, 6.0, 12, 45.0),
        balanced_listing_pacing=(4.0, 8.0, 8, 60.0),
        balanced_listing_concurrency=2,
        balanced_detail_concurrency=4,
        base_job_url="https://www.linkedin.com/jobs/view",
        default_blocked_url="https://www.linkedin.com/jobs/search",
        browser_profile_dir_name="linkedin-browser-profile",
        execution_kind="legacy",
        adapter_key="linkedin.job_function",
    ),
    # ------------------------------------------------------------------
    # New Job Boards (10)
    # ------------------------------------------------------------------
    SourceSpec(
        key="indeed_hk",
        label="Indeed HK",
        group="boards",
        transport="http",
        default_max_pages=3,
        default_run_page_cap=120,
        polite_detail_pacing=_JOBSPY_POLITE_DETAIL,
        polite_listing_pacing=_JOBSPY_POLITE_LISTING,
        balanced_detail_pacing=_JOBSPY_BALANCED_DETAIL,
        balanced_listing_pacing=_JOBSPY_BALANCED_LISTING,
        balanced_listing_concurrency=2,
        balanced_detail_concurrency=4,
        base_job_url="https://hk.indeed.com/viewjob?jk=",
        default_blocked_url="https://hk.indeed.com/jobs?q=&l=Hong+Kong",
        payload_hydrates_detail=True,
    ),
    SourceSpec(
        key="glassdoor_hk",
        label="Glassdoor HK",
        group="boards",
        transport="http",
        default_max_pages=3,
        default_run_page_cap=120,
        polite_detail_pacing=_JOBSPY_POLITE_DETAIL,
        polite_listing_pacing=_JOBSPY_POLITE_LISTING,
        balanced_detail_pacing=_JOBSPY_BALANCED_DETAIL,
        balanced_listing_pacing=_JOBSPY_BALANCED_LISTING,
        balanced_listing_concurrency=2,
        balanced_detail_concurrency=4,
        base_job_url="https://www.glassdoor.com.hk/job-listing/j?jl=",
        default_blocked_url="https://www.glassdoor.com.hk/Job/hong-kong-jobs-SRCH_IL.0,9_IN106.htm",
        payload_hydrates_detail=True,
    ),
    SourceSpec(
        key="efinancialcareers",
        label="eFinancialCareers",
        group="boards",
        transport="http",
        default_max_pages=5,
        default_run_page_cap=200,
        base_job_url="https://www.efinancialcareers.hk",
        default_blocked_url="https://www.efinancialcareers.hk/jobs-Hong_Kong",
        payload_hydrates_detail=False,
    ),
    SourceSpec(
        key="cpjobs",
        label="cpjobs",
        group="boards",
        transport="http",
        default_max_pages=5,
        default_run_page_cap=250,
        base_job_url="https://www.cpjobs.com/hk/en/job",
        default_blocked_url="https://www.cpjobs.com/hk/en",
    ),
    SourceSpec(
        key="jobmarket_hk",
        label="JobMarket HK",
        group="boards",
        transport="http",
        default_max_pages=5,
        default_run_page_cap=200,
        base_job_url="https://www.jobmarket.com.hk/tc/job",
        default_blocked_url="https://www.jobmarket.com.hk/tc/jobs",
    ),
    SourceSpec(
        key="recruit_hk",
        label="Recruit.com.hk",
        group="boards",
        transport="http",
        default_max_pages=5,
        default_run_page_cap=200,
        base_job_url="https://www.recruit.com.hk/jobseeker/JobDetail.aspx?jobOrder=",
        default_blocked_url="https://www.recruit.com.hk/",
    ),
    SourceSpec(
        key="moovup",
        label="Moovup",
        group="boards",
        transport="http",
        default_max_pages=5,
        default_run_page_cap=200,
        base_job_url="https://moovup.com/hk/job",
        default_blocked_url="https://moovup.com/hk/find-jobs/",
    ),
    SourceSpec(
        key="wantedly",
        label="Wantedly HK",
        group="boards",
        transport="http",
        default_max_pages=5,
        default_run_page_cap=150,
        base_job_url="https://www.wantedly.com/projects",
        default_blocked_url="https://www.wantedly.com/projects?locations%5B%5D=hong_kong",
    ),
    SourceSpec(
        key="jump_mingpao",
        label="JUMP (Ming Pao)",
        group="boards",
        transport="browser",
        default_max_pages=5,
        default_run_page_cap=150,
        polite_detail_pacing=_BROWSER_WAF_POLITE_DETAIL,
        polite_listing_pacing=_BROWSER_WAF_POLITE_LISTING,
        balanced_detail_pacing=_BROWSER_WAF_BALANCED_DETAIL,
        balanced_listing_pacing=_BROWSER_WAF_BALANCED_LISTING,
        balanced_listing_concurrency=1,
        balanced_detail_concurrency=2,
        base_job_url="https://jump.mingpao.com/job/detail/Jobs",
        default_blocked_url="https://jump.mingpao.com/job/search/Jobs",
    ),
    SourceSpec(
        key="wellfound",
        label="Wellfound",
        group="boards",
        transport="browser",
        default_max_pages=5,
        default_run_page_cap=150,
        polite_detail_pacing=_BROWSER_WAF_POLITE_DETAIL,
        polite_listing_pacing=_BROWSER_WAF_POLITE_LISTING,
        balanced_detail_pacing=_BROWSER_WAF_BALANCED_DETAIL,
        balanced_listing_pacing=_BROWSER_WAF_BALANCED_LISTING,
        balanced_listing_concurrency=1,
        balanced_detail_concurrency=2,
        base_job_url="https://wellfound.com/jobs",
        default_blocked_url="https://wellfound.com/location/hong-kong",
    ),
    # ------------------------------------------------------------------
    # HK Public, Government & Tech Ecosystems (5)
    # ------------------------------------------------------------------
    SourceSpec(
        key="hkstp",
        label="HKSTP Park Companies",
        group="ecosystems",
        transport="http",
        default_max_pages=1,
        default_run_page_cap=50,
        polite_detail_pacing=_OPENDATA_POLITE_DETAIL,
        polite_listing_pacing=_OPENDATA_POLITE_LISTING,
        balanced_detail_pacing=_OPENDATA_BALANCED_DETAIL,
        balanced_listing_pacing=_OPENDATA_BALANCED_LISTING,
        balanced_listing_concurrency=2,
        balanced_detail_concurrency=4,
        base_job_url="https://www.hkstp.org/en/how-we-serve/talent/",
        default_blocked_url="https://opendata.hkstp.org/corporate/recruitment/v1/",
        payload_hydrates_detail=True,
    ),
    SourceSpec(
        key="hkstp_careers",
        label="HKSTP Corporate",
        group="ecosystems",
        transport="http",
        default_max_pages=5,
        default_run_page_cap=50,
        base_job_url="https://careers.hkstp.org/job",
        default_blocked_url="https://careers.hkstp.org/go/LATEST-JOB/7846910/",
    ),
    SourceSpec(
        key="jobs_gov_hk",
        label="Labour Dept (jobs.gov.hk)",
        group="ecosystems",
        transport="http",
        default_max_pages=5,
        default_run_page_cap=250,
        base_job_url="https://www1.jobs.gov.hk/0/en/jobseeker/jobsearch/jobdetail/",
        default_blocked_url="https://www1.jobs.gov.hk/0/en/jobseeker/jobsearch/joblist/",
    ),
    SourceSpec(
        key="gov_csb",
        label="HKSAR Civil Service (CSB)",
        group="ecosystems",
        transport="http",
        default_max_pages=1,
        default_run_page_cap=20,
        polite_detail_pacing=_OPENDATA_POLITE_DETAIL,
        polite_listing_pacing=_OPENDATA_POLITE_LISTING,
        balanced_detail_pacing=_OPENDATA_BALANCED_DETAIL,
        balanced_listing_pacing=_OPENDATA_BALANCED_LISTING,
        balanced_listing_concurrency=2,
        balanced_detail_concurrency=4,
        base_job_url="https://csboa2.csb.gov.hk/csboa/jve/JVE_003.action?jobid=",
        default_blocked_url="https://www.csb.gov.hk/datagovhk/gov-vacancies/gov-job-vacancies-en.json",
        payload_hydrates_detail=True,
    ),
    SourceSpec(
        key="cyberport",
        label="Cyberport Careers",
        group="ecosystems",
        transport="browser",
        default_max_pages=3,
        default_run_page_cap=50,
        polite_detail_pacing=_BROWSER_WAF_POLITE_DETAIL,
        polite_listing_pacing=_BROWSER_WAF_POLITE_LISTING,
        balanced_detail_pacing=_BROWSER_WAF_BALANCED_DETAIL,
        balanced_listing_pacing=_BROWSER_WAF_BALANCED_LISTING,
        balanced_listing_concurrency=1,
        balanced_detail_concurrency=2,
        base_job_url="https://www.cyberport.hk/en/news/career_opportunities/",
        default_blocked_url="https://www.cyberport.hk/en/news/career_opportunities/",
    ),
    # ------------------------------------------------------------------
    # Recruitment Agencies / Headhunters (10, ADR-0012 employer_kind=agency)
    # ------------------------------------------------------------------
    SourceSpec(
        key="michael_page",
        label="Michael Page HK",
        group="agencies",
        transport="http",
        default_max_pages=5,
        default_run_page_cap=200,
        polite_detail_pacing=_HTTP_AGENCY_POLITE_DETAIL,
        polite_listing_pacing=_HTTP_AGENCY_POLITE_LISTING,
        balanced_detail_pacing=_HTTP_AGENCY_BALANCED_DETAIL,
        balanced_listing_pacing=_HTTP_AGENCY_BALANCED_LISTING,
        base_job_url="https://www.michaelpage.com.hk/job-detail",
        default_blocked_url="https://www.michaelpage.com.hk/jobs",
        is_agency=True,
        canonical_agency_name="Michael Page",
    ),
    SourceSpec(
        key="hays",
        label="Hays HK",
        group="agencies",
        transport="http",
        default_max_pages=5,
        default_run_page_cap=200,
        polite_detail_pacing=_HTTP_AGENCY_POLITE_DETAIL,
        polite_listing_pacing=_HTTP_AGENCY_POLITE_LISTING,
        balanced_detail_pacing=_HTTP_AGENCY_BALANCED_DETAIL,
        balanced_listing_pacing=_HTTP_AGENCY_BALANCED_LISTING,
        base_job_url="https://www.hays.com.hk/job-detail",
        default_blocked_url="https://www.hays.com.hk/job-search",
        is_agency=True,
        canonical_agency_name="Hays",
    ),
    SourceSpec(
        key="randstad",
        label="Randstad HK",
        group="agencies",
        transport="http",
        default_max_pages=5,
        default_run_page_cap=200,
        polite_detail_pacing=_HTTP_AGENCY_POLITE_DETAIL,
        polite_listing_pacing=_HTTP_AGENCY_POLITE_LISTING,
        balanced_detail_pacing=_HTTP_AGENCY_BALANCED_DETAIL,
        balanced_listing_pacing=_HTTP_AGENCY_BALANCED_LISTING,
        base_job_url="https://www.randstad.com.hk/jobs",
        default_blocked_url="https://www.randstad.com.hk/jobs/",
        is_agency=True,
        canonical_agency_name="Randstad",
    ),
    SourceSpec(
        key="robert_half",
        label="Robert Half HK",
        group="agencies",
        transport="http",
        default_max_pages=5,
        default_run_page_cap=200,
        polite_detail_pacing=_HTTP_AGENCY_POLITE_DETAIL,
        polite_listing_pacing=_HTTP_AGENCY_POLITE_LISTING,
        balanced_detail_pacing=_HTTP_AGENCY_BALANCED_DETAIL,
        balanced_listing_pacing=_HTTP_AGENCY_BALANCED_LISTING,
        base_job_url="https://www.roberthalf.com/hk/en/job",
        default_blocked_url="https://www.roberthalf.com/hk/en/jobs",
        is_agency=True,
        canonical_agency_name="Robert Half",
    ),
    SourceSpec(
        key="robert_walters",
        label="Robert Walters HK",
        group="agencies",
        transport="browser",
        default_max_pages=5,
        default_run_page_cap=150,
        polite_detail_pacing=_BROWSER_WAF_POLITE_DETAIL,
        polite_listing_pacing=_BROWSER_WAF_POLITE_LISTING,
        balanced_detail_pacing=_BROWSER_WAF_BALANCED_DETAIL,
        balanced_listing_pacing=_BROWSER_WAF_BALANCED_LISTING,
        balanced_listing_concurrency=1,
        balanced_detail_concurrency=2,
        base_job_url="https://www.robertwalters.com.hk/jobs",
        default_blocked_url="https://www.robertwalters.com.hk/jobs.html",
        is_agency=True,
        canonical_agency_name="Robert Walters",
    ),
    SourceSpec(
        key="adecco_hk",
        label="Adecco HK",
        group="agencies",
        transport="http",
        default_max_pages=5,
        default_run_page_cap=200,
        polite_detail_pacing=_HTTP_AGENCY_POLITE_DETAIL,
        polite_listing_pacing=_HTTP_AGENCY_POLITE_LISTING,
        balanced_detail_pacing=_HTTP_AGENCY_BALANCED_DETAIL,
        balanced_listing_pacing=_HTTP_AGENCY_BALANCED_LISTING,
        base_job_url="https://www.adecco.com/en-hk/job",
        default_blocked_url="https://www.adecco.com/en-hk",
        is_agency=True,
        canonical_agency_name="Adecco",
    ),
    SourceSpec(
        key="ambition_hk",
        label="Ambition HK",
        group="agencies",
        transport="browser",
        default_max_pages=5,
        default_run_page_cap=150,
        polite_detail_pacing=_BROWSER_WAF_POLITE_DETAIL,
        polite_listing_pacing=_BROWSER_WAF_POLITE_LISTING,
        balanced_detail_pacing=_BROWSER_WAF_BALANCED_DETAIL,
        balanced_listing_pacing=_BROWSER_WAF_BALANCED_LISTING,
        balanced_listing_concurrency=1,
        balanced_detail_concurrency=2,
        base_job_url="https://www.ambition.com.hk/job",
        default_blocked_url="https://www.ambition.com.hk/jobs",
        is_agency=True,
        canonical_agency_name="Ambition",
    ),
    SourceSpec(
        key="morgan_mckinley",
        label="Morgan McKinley HK",
        group="agencies",
        transport="http",
        default_max_pages=5,
        default_run_page_cap=200,
        polite_detail_pacing=_HTTP_AGENCY_POLITE_DETAIL,
        polite_listing_pacing=_HTTP_AGENCY_POLITE_LISTING,
        balanced_detail_pacing=_HTTP_AGENCY_BALANCED_DETAIL,
        balanced_listing_pacing=_HTTP_AGENCY_BALANCED_LISTING,
        base_job_url="https://www.morganmckinley.com/hk/job",
        default_blocked_url="https://www.morganmckinley.com/hk/jobs",
        is_agency=True,
        canonical_agency_name="Morgan McKinley",
    ),
    SourceSpec(
        key="morgan_philips",
        label="Morgan Philips HK",
        group="agencies",
        transport="http",
        default_max_pages=5,
        default_run_page_cap=200,
        polite_detail_pacing=_HTTP_AGENCY_POLITE_DETAIL,
        polite_listing_pacing=_HTTP_AGENCY_POLITE_LISTING,
        balanced_detail_pacing=_HTTP_AGENCY_BALANCED_DETAIL,
        balanced_listing_pacing=_HTTP_AGENCY_BALANCED_LISTING,
        base_job_url="https://hk.morganphilips.com/job",
        default_blocked_url="https://hk.morganphilips.com/",
        is_agency=True,
        canonical_agency_name="Morgan Philips",
    ),
    SourceSpec(
        key="links_international",
        label="Links International",
        group="agencies",
        transport="http",
        default_max_pages=5,
        default_run_page_cap=200,
        polite_detail_pacing=_HTTP_AGENCY_POLITE_DETAIL,
        polite_listing_pacing=_HTTP_AGENCY_POLITE_LISTING,
        balanced_detail_pacing=_HTTP_AGENCY_BALANCED_DETAIL,
        balanced_listing_pacing=_HTTP_AGENCY_BALANCED_LISTING,
        base_job_url="https://jobs.linksinternational.com/job",
        default_blocked_url="https://jobs.linksinternational.com/",
        is_agency=True,
        canonical_agency_name="Links International",
    ),
)

SOURCE_SPEC_BY_KEY: dict[str, SourceSpec] = {spec.key: spec for spec in ALL_SOURCE_SPECS}

LEGACY_SOURCE_KEYS: tuple[str, ...] = tuple(
    spec.key for spec in ALL_SOURCE_SPECS if spec.execution_kind == "legacy"
)
GENERIC_SOURCE_KEYS: tuple[str, ...] = tuple(
    spec.key for spec in ALL_SOURCE_SPECS if spec.execution_kind == "generic"
)


def list_source_specs() -> tuple[SourceSpec, ...]:
    return ALL_SOURCE_SPECS


def get_source_spec(source_site: str | None) -> SourceSpec | None:
    normalized = str(source_site or "").strip().lower()
    return SOURCE_SPEC_BY_KEY.get(normalized)


def is_generic_source(source_site: str | None) -> bool:
    spec = get_source_spec(source_site)
    return spec is not None and spec.execution_kind == "generic"


def list_generic_source_keys() -> tuple[str, ...]:
    return GENERIC_SOURCE_KEYS


def list_browser_backed_source_keys() -> frozenset[str]:
    return frozenset(spec.key for spec in ALL_SOURCE_SPECS if spec.is_browser_backed)


def list_http_only_source_keys() -> frozenset[str]:
    return frozenset(spec.key for spec in ALL_SOURCE_SPECS if not spec.is_browser_backed)
