from __future__ import annotations

import re
from dataclasses import dataclass

LINKEDIN_GEO_IDS: dict[str, str] = {
    "HK": "103291313",
    "SG": "102454443",
}
LINKEDIN_COUNTRY_BY_GEO_ID: dict[str, str] = {
    geo_id: country_code for country_code, geo_id in LINKEDIN_GEO_IDS.items()
}

LINKEDIN_TIME_RANGES: dict[str, str] = {
    "24h": "r86400",
    "7d": "r604800",
    "30d": "r2592000",
}

GUEST_SEARCH_URL = (
    "https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search"
)
GUEST_DETAIL_URL = "https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/{job_id}"
LINKEDIN_JOB_VIEW_BASE_URL = "https://www.linkedin.com/jobs/view"

LINKEDIN_MAX_START_OFFSET = 975
LINKEDIN_PAGE_SIZE = 25
LINKEDIN_STALLED_CONSECUTIVE_PAGES = 3

DEFAULT_LINKEDIN_HEADERS: dict[str, str] = {
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/124.0.0.0 Safari/537.36"
    ),
}


@dataclass(frozen=True, slots=True)
class LinkedInJobFunction:
    code: str
    label: str
    aliases: tuple[str, ...] = ()

    @property
    def classification_id(self) -> str:
        return f"linkedin:{self.code}"


# LinkedIn's 35 canonical native `f_F` Job Function codes.
LINKEDIN_JOB_FUNCTIONS: tuple[LinkedInJobFunction, ...] = (
    LinkedInJobFunction("acct", "Accounting", ("accounting/auditing",)),
    LinkedInJobFunction("adm", "Administrative"),
    LinkedInJobFunction("advr", "Advertising"),
    LinkedInJobFunction("anls", "Analyst"),
    LinkedInJobFunction(
        "art",
        "Art/Creative",
        ("art / creative", "art and creative"),
    ),
    LinkedInJobFunction("bd", "Business Development"),
    LinkedInJobFunction("cnsl", "Consulting"),
    LinkedInJobFunction("cust", "Customer Service"),
    LinkedInJobFunction("dist", "Distribution"),
    LinkedInJobFunction("dsgn", "Design"),
    LinkedInJobFunction("edu", "Education"),
    LinkedInJobFunction("eng", "Engineering"),
    LinkedInJobFunction("fin", "Finance"),
    LinkedInJobFunction("genb", "General Business"),
    LinkedInJobFunction(
        "hcpr",
        "Health Care Provider",
        ("healthcare provider", "healthcare"),
    ),
    LinkedInJobFunction("hr", "Human Resources"),
    LinkedInJobFunction("it", "Information Technology"),
    LinkedInJobFunction("lgl", "Legal"),
    LinkedInJobFunction("mgmt", "Management"),
    LinkedInJobFunction("mnfc", "Manufacturing"),
    LinkedInJobFunction("mrkt", "Marketing"),
    LinkedInJobFunction("othr", "Other"),
    LinkedInJobFunction("pr", "Public Relations"),
    LinkedInJobFunction("prch", "Purchasing"),
    LinkedInJobFunction("prdm", "Product Management"),
    LinkedInJobFunction("prjm", "Project Management"),
    LinkedInJobFunction("prod", "Production"),
    LinkedInJobFunction("qa", "Quality Assurance"),
    LinkedInJobFunction("re", "Real Estate"),
    LinkedInJobFunction("rsch", "Research"),
    LinkedInJobFunction("sale", "Sales"),
    LinkedInJobFunction("sci", "Science"),
    LinkedInJobFunction(
        "stra",
        "Strategy/Planning",
        ("strategy / planning", "strategy and planning"),
    ),
    LinkedInJobFunction("supl", "Supply Chain"),
    LinkedInJobFunction("trng", "Training"),
)

LINKEDIN_JOB_FUNCTION_BY_CODE: dict[str, LinkedInJobFunction] = {
    fn.code: fn for fn in LINKEDIN_JOB_FUNCTIONS
}


def _normalize_lookup_token(value: str) -> str:
    collapsed = " ".join(value.strip().lower().split())
    return re.sub(r"\s*/\s*", "/", collapsed)


LINKEDIN_JOB_FUNCTION_BY_LABEL: dict[str, LinkedInJobFunction] = {}
for _fn in LINKEDIN_JOB_FUNCTIONS:
    LINKEDIN_JOB_FUNCTION_BY_LABEL[_normalize_lookup_token(_fn.label)] = _fn
    for _alias in _fn.aliases:
        LINKEDIN_JOB_FUNCTION_BY_LABEL[_normalize_lookup_token(_alias)] = _fn


def resolve_linkedin_job_function(value: str | None) -> LinkedInJobFunction | None:
    """Resolve a LinkedIn f_F code, classification ID, or display label to its canonical definition."""
    if not isinstance(value, str):
        return None
    raw = value.strip()
    if not raw:
        return None
    lowered = raw.lower()
    if lowered.startswith("linkedin:"):
        lowered = lowered[len("linkedin:") :].strip()
    by_code = LINKEDIN_JOB_FUNCTION_BY_CODE.get(lowered)
    if by_code is not None:
        return by_code
    return LINKEDIN_JOB_FUNCTION_BY_LABEL.get(_normalize_lookup_token(lowered))
