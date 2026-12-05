"""Shared contracts, parsing helpers, and base class for generic Source connectors (ADR-0017)."""

from __future__ import annotations

from abc import ABC, abstractmethod
from collections.abc import Mapping
from dataclasses import dataclass, field
import hashlib
import html as html_lib
import json
import re
from typing import Any, TYPE_CHECKING
from urllib.parse import urljoin

from bs4 import BeautifulSoup
import httpx

from app.scraper.access_block import classify_public_access_evidence

if TYPE_CHECKING:
    from app.sources.connectors.browser_runner import GenericBrowserSourceRunner

DEFAULT_HTTP_HEADERS: dict[str, str] = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-HK,en;q=0.9,zh-HK;q=0.8,zh-TW;q=0.7",
}

_WAF_TITLE_MARKERS = (
    "just a moment",
    "attention required",
    "access denied",
    "access to this page has been denied",
    "security check",
    "verify you are human",
    "are you a robot",
    "cloudflare",
    "ddos-guard",
    "perimeterx",
)

_WAF_BODY_MARKERS = (
    "cf-browser-verification",
    "cf_chl_opt",
    "challenge-platform",
    "px-captcha",
    "_cf_chl_tk",
    "please enable js and disable any ad blocker",
)


class SourceBlockedError(RuntimeError):
    """Raised when a Source presents a WAF/Cloudflare/Turnstile/403 access challenge."""

    def __init__(
        self,
        message: str,
        *,
        source_site: str,
        classification: str = "waf_challenge",
        blocked_url: str | None = None,
        http_status: int | None = None,
        evidence: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.source_site = source_site
        self.classification = classification
        self.blocked_url = blocked_url
        self.http_status = http_status
        self.evidence = dict(evidence or {})


@dataclass(frozen=True)
class ConnectorCategory:
    """One selectable top-level Source Classification owned by a connector."""

    native_id: str
    label: str
    query_kind: str = "category"
    url_path: str | None = None
    search_term: str | None = None
    country_code: str = "HK"


@dataclass(frozen=True)
class ListingCard:
    """One job listing row extracted from a listing/feed response."""

    source_job_id: str
    source_url: str
    title: str
    company_name: str | None = None
    location: str | None = None
    salary_range: str | None = None
    employment_type: str | None = None
    posted_date: str | None = None
    description: str | None = None
    source_classification_id: str | None = None
    source_classification_name: str | None = None
    work_arrangement: str | None = None
    source_industry_label: str | None = None
    raw_data: dict[str, Any] = field(default_factory=dict)
    has_full_detail: bool = False

    def to_listing_payload(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            **dict(self.raw_data),
            "source_job_id": self.source_job_id,
            "source_url": self.source_url,
            "canonical_job_url": self.source_url,
            "title": self.title,
            "company_name": self.company_name,
            "location": self.location,
            "salary_range": self.salary_range,
            "employment_type": self.employment_type,
            "posted_date": self.posted_date,
            "description": self.description,
            "source_classification_id": self.source_classification_id,
            "source_classification_name": self.source_classification_name,
            "work_arrangement": self.work_arrangement,
            "has_full_detail": self.has_full_detail,
        }
        if self.source_industry_label:
            payload["source_industry_label"] = self.source_industry_label
        return payload


@dataclass(frozen=True)
class ListingPageResult:
    """One page of listing cards returned by a SourceConnector."""

    cards: list[ListingCard]
    has_more: bool = False
    next_page: int | None = None
    total_count: int | None = None


@dataclass(frozen=True)
class JobDetailData:
    """Full job detail record ready for build_generic_canonical_job()."""

    source_job_id: str
    source_url: str
    title: str
    description: str | None = None
    company_name: str | None = None
    location: str | None = None
    salary_range: str | None = None
    employment_type: str | None = None
    posted_date: str | None = None
    source_classification_id: str | None = None
    source_classification_name: str | None = None
    work_arrangement: str | None = None
    source_industry_label: str | None = None
    raw_data: dict[str, Any] = field(default_factory=dict)

    def to_parsed_job(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            **dict(self.raw_data),
            "source_job_id": self.source_job_id,
            "source_url": self.source_url,
            "canonical_job_url": self.source_url,
            "title": self.title,
            "description": self.description,
            "company_name": self.company_name,
            "location": self.location,
            "salary_range": self.salary_range,
            "employment_type": self.employment_type,
            "posted_date": self.posted_date,
            "source_classification_id": self.source_classification_id,
            "source_classification_name": self.source_classification_name,
            "work_arrangement": self.work_arrangement,
        }
        if self.source_industry_label:
            payload["source_industry_label"] = self.source_industry_label
        return payload


def clean_text(value: Any) -> str | None:
    if value is None:
        return None
    text = html_lib.unescape(str(value))
    normalized = " ".join(text.split()).strip()
    return normalized or None


def html_to_text(raw_html: str | None) -> str | None:
    if not raw_html or not isinstance(raw_html, str):
        return None
    if "<" not in raw_html and ">" not in raw_html:
        return clean_text(raw_html)
    soup = BeautifulSoup(raw_html, "html.parser")
    for tag in soup(["script", "style", "noscript", "svg"]):
        tag.decompose()
    lines = [
        " ".join(line.split())
        for line in soup.get_text("\n").splitlines()
    ]
    cleaned = "\n".join(line for line in lines if line)
    return cleaned or None


def normalize_url(href: str | None, base_url: str) -> str:
    raw = str(href or "").strip()
    if not raw:
        return base_url
    return urljoin(base_url, raw)


def stable_slug_id(*parts: Any, prefix: str = "") -> str:
    joined = "|".join(str(part or "").strip().lower() for part in parts if str(part or "").strip())
    digest = hashlib.sha1(joined.encode("utf-8")).hexdigest()[:16]
    return f"{prefix}{digest}" if prefix else digest


def detect_waf_or_block(
    *,
    source_site: str,
    status_code: int,
    url: str,
    body: str,
    headers: Mapping[str, str] | None = None,
) -> SourceBlockedError | None:
    """Detect WAF / Cloudflare / Turnstile / 403 challenges without ever attempting bypass."""
    lower_headers = {str(k).lower(): str(v).lower() for k, v in (headers or {}).items()}
    snippet = (body or "")[:12000]
    lower_snippet = snippet.lower()
    title_match = re.search(r"<title[^>]*>(.*?)</title>", snippet, re.IGNORECASE | re.DOTALL)
    title = clean_text(title_match.group(1)).lower() if title_match and clean_text(title_match.group(1)) else ""

    if lower_headers.get("cf-mitigated") == "challenge":
        return SourceBlockedError(
            f"{source_site} returned Cloudflare challenge (HTTP {status_code})",
            source_site=source_site,
            classification="waf_challenge",
            blocked_url=url,
            http_status=status_code,
            evidence={"cf_mitigated": "challenge", "title": title},
        )

    if any(marker in title for marker in _WAF_TITLE_MARKERS):
        classification = "access_denied" if status_code == 403 and "denied" in title else "waf_challenge"
        return SourceBlockedError(
            f"{source_site} presented access challenge ({title or status_code})",
            source_site=source_site,
            classification=classification,
            blocked_url=url,
            http_status=status_code,
            evidence={"title": title, "http_status": status_code},
        )

    if status_code in {403, 429, 503} and (
        any(marker in lower_snippet for marker in _WAF_BODY_MARKERS)
        or len(body or "") < 25000
    ):
        evidence = classify_public_access_evidence(
            status_code=status_code,
            final_url=url,
            title=title,
            text=snippet[:4000],
            headers=headers,
        )
        classification = evidence.classification if evidence is not None else (
            "waf_challenge" if status_code == 403 else "source_blocked"
        )
        return SourceBlockedError(
            f"{source_site} blocked request with HTTP {status_code}",
            source_site=source_site,
            classification=classification,
            blocked_url=url,
            http_status=status_code,
            evidence={"http_status": status_code, "title": title},
        )

    # Challenge-only 200 pages (very short HTML dominated by challenge scripts)
    if len(body or "") < 15000 and any(marker in lower_snippet for marker in _WAF_BODY_MARKERS):
        return SourceBlockedError(
            f"{source_site} returned an interactive bot challenge page",
            source_site=source_site,
            classification="waf_challenge",
            blocked_url=url,
            http_status=status_code,
            evidence={"http_status": status_code, "title": title},
        )
    return None


def _collect_json_ld_objects(node: Any, out: list[dict[str, Any]]) -> None:
    if isinstance(node, list):
        for item in node:
            _collect_json_ld_objects(item, out)
    elif isinstance(node, dict):
        node_type = node.get("@type")
        types = node_type if isinstance(node_type, list) else [node_type]
        if any(str(t or "").strip().lower() == "jobposting" for t in types):
            out.append(node)
        if "@graph" in node:
            _collect_json_ld_objects(node["@graph"], out)
        if "itemListElement" in node:
            _collect_json_ld_objects(node["itemListElement"], out)
        if "item" in node:
            _collect_json_ld_objects(node["item"], out)


def extract_json_ld_job_postings(raw_html: str) -> list[dict[str, Any]]:
    """Extract all schema.org JobPosting dicts from JSON-LD <script> tags."""
    if not raw_html or "ld+json" not in raw_html.lower():
        return []
    soup = BeautifulSoup(raw_html, "html.parser")
    postings: list[dict[str, Any]] = []
    for script in soup.find_all("script", attrs={"type": re.compile(r"ld\+json", re.I)}):
        raw_text = script.string or script.get_text() or ""
        raw_text = raw_text.strip()
        if not raw_text:
            continue
        try:
            parsed = json.loads(raw_text)
        except json.JSONDecodeError:
            continue
        _collect_json_ld_objects(parsed, postings)
    return postings


def format_json_ld_salary(base_salary: Any) -> str | None:
    if isinstance(base_salary, str):
        return clean_text(base_salary)
    if not isinstance(base_salary, Mapping):
        return None
    currency = clean_text(base_salary.get("currency")) or ""
    value = base_salary.get("value")
    if isinstance(value, Mapping):
        min_v = value.get("minValue")
        max_v = value.get("maxValue")
        single_v = value.get("value")
        unit = clean_text(value.get("unitText")) or ""
        unit_suffix = f" per {unit.lower()}" if unit else ""
        if min_v is not None and max_v is not None:
            return clean_text(f"{currency} {min_v} - {max_v}{unit_suffix}")
        if min_v is not None:
            return clean_text(f"{currency} {min_v}+{unit_suffix}")
        if single_v is not None:
            return clean_text(f"{currency} {single_v}{unit_suffix}")
    elif value is not None:
        return clean_text(f"{currency} {value}")
    return None


def format_json_ld_location(job_location: Any) -> str | None:
    if isinstance(job_location, str):
        return clean_text(job_location)
    if isinstance(job_location, list) and job_location:
        return format_json_ld_location(job_location[0])
    if isinstance(job_location, Mapping):
        addr = job_location.get("address")
        if isinstance(addr, str):
            return clean_text(addr)
        if isinstance(addr, Mapping):
            parts = [
                clean_text(addr.get(k))
                for k in ("addressLocality", "addressRegion", "addressCountry")
            ]
            joined = ", ".join(p for p in parts if p)
            if joined:
                return joined
        return clean_text(job_location.get("name"))
    return None


def parse_json_ld_to_detail(
    posting: Mapping[str, Any],
    *,
    fallback_id: str,
    fallback_url: str,
    fallback_title: str = "",
) -> JobDetailData:
    raw_ident = posting.get("identifier")
    if isinstance(raw_ident, Mapping):
        ident = clean_text(raw_ident.get("value"))
    else:
        ident = clean_text(raw_ident)
    org = posting.get("hiringOrganization")
    company_name = (
        clean_text(org.get("name"))
        if isinstance(org, Mapping)
        else clean_text(org)
    )
    emp_type = posting.get("employmentType")
    if isinstance(emp_type, list):
        employment_type = ", ".join(str(x).strip() for x in emp_type if str(x).strip()) or None
    else:
        employment_type = clean_text(emp_type)

    work_arrangement = clean_text(posting.get("jobLocationType"))
    if work_arrangement and work_arrangement.upper() == "TELECOMMUTE":
        work_arrangement = "Remote"

    return JobDetailData(
        source_job_id=ident or fallback_id,
        source_url=clean_text(posting.get("url")) or fallback_url,
        title=clean_text(posting.get("title")) or fallback_title,
        description=html_to_text(str(posting.get("description") or "")),
        company_name=company_name,
        location=format_json_ld_location(posting.get("jobLocation")) or "Hong Kong",
        salary_range=format_json_ld_salary(posting.get("baseSalary")),
        employment_type=employment_type,
        posted_date=clean_text(posting.get("datePosted")),
        work_arrangement=work_arrangement,
        source_industry_label=clean_text(posting.get("industry")),
        raw_data={"json_ld": dict(posting)},
    )


def extract_next_data(raw_html: str) -> dict[str, Any] | None:
    if not raw_html or "__NEXT_DATA__" not in raw_html:
        return None
    soup = BeautifulSoup(raw_html, "html.parser")
    tag = soup.find("script", id="__NEXT_DATA__")
    if tag is None:
        return None
    raw = (tag.string or tag.get_text() or "").strip()
    if not raw:
        return None
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
        return None


def extract_nuxt_data(raw_html: str) -> Any:
    if not raw_html:
        return None
    soup = BeautifulSoup(raw_html, "html.parser")
    tag = soup.find("script", id="__NUXT_DATA__")
    if tag is not None:
        raw = (tag.string or tag.get_text() or "").strip()
        if raw:
            try:
                return json.loads(raw)
            except json.JSONDecodeError:
                pass
    return None


def extract_main_description(soup: BeautifulSoup, selectors: tuple[str, ...] = ()) -> str | None:
    for selector in selectors:
        node = soup.select_one(selector)
        if node is not None:
            text = html_to_text(str(node))
            if text and len(text) >= 40:
                return text
    for fallback in ("article", "main", "[role='main']"):
        node = soup.select_one(fallback)
        if node is not None:
            text = html_to_text(str(node))
            if text and len(text) >= 60:
                return text
    return None


class BaseSourceConnector(ABC):
    """Base contract for every generic external job Source connector (ADR-0017)."""

    source_site: str
    payload_hydrates_detail: bool = False

    @abstractmethod
    def categories(self) -> tuple[ConnectorCategory, ...]:
        """Return top-level selectable Source Classifications for this Source."""

    @abstractmethod
    async def fetch_listing_page(
        self,
        client: httpx.AsyncClient,
        target: Mapping[str, Any],
        page: int,
        *,
        browser_runner: GenericBrowserSourceRunner | None = None,
    ) -> ListingPageResult:
        """Fetch and parse one listing page for a frozen Query Target."""

    async def fetch_job_detail(
        self,
        client: httpx.AsyncClient,
        card: Mapping[str, Any],
        *,
        browser_runner: GenericBrowserSourceRunner | None = None,
    ) -> JobDetailData:
        """Fetch full job detail. Feed-complete connectors may rely on hydrate_detail_from_listing."""
        hydrated = self.hydrate_detail_from_listing(card)
        if hydrated is not None:
            return hydrated
        raise NotImplementedError(
            f"{self.source_site} requires fetch_job_detail implementation"
        )

    def hydrate_detail_from_listing(
        self,
        card: Mapping[str, Any],
    ) -> JobDetailData | None:
        """Hydrate JobDetailData directly from a feed-complete listing_payload with zero HTTP calls."""
        has_full = bool(card.get("has_full_detail")) or self.payload_hydrates_detail
        description = clean_text(card.get("description"))
        if not has_full and not description:
            return None
        source_job_id = str(card.get("source_job_id") or "").strip()
        source_url = str(
            card.get("source_url") or card.get("canonical_job_url") or ""
        ).strip()
        title = clean_text(card.get("title")) or ""
        if not source_job_id or not title:
            return None
        return JobDetailData(
            source_job_id=source_job_id,
            source_url=source_url,
            title=title,
            description=str(card.get("description") or "").strip() or None,
            company_name=clean_text(card.get("company_name")),
            location=clean_text(card.get("location")),
            salary_range=clean_text(card.get("salary_range")),
            employment_type=clean_text(card.get("employment_type")),
            posted_date=clean_text(card.get("posted_date")),
            source_classification_id=clean_text(card.get("source_classification_id")),
            source_classification_name=clean_text(card.get("source_classification_name")),
            work_arrangement=clean_text(card.get("work_arrangement")),
            source_industry_label=clean_text(card.get("source_industry_label")),
            raw_data=dict(card),
        )

    async def get_html(
        self,
        client: httpx.AsyncClient,
        url: str,
        *,
        params: Mapping[str, Any] | None = None,
        headers: Mapping[str, str] | None = None,
        browser_runner: GenericBrowserSourceRunner | None = None,
        wait_selector: str | None = None,
    ) -> tuple[str, str]:
        """Fetch HTML via browser_runner (if browser-backed) or httpx, raising SourceBlockedError on WAF."""
        if browser_runner is not None:
            result = await browser_runner.fetch_page(
                url,
                wait_selector=wait_selector,
            )
            blocked = detect_waf_or_block(
                source_site=self.source_site,
                status_code=result.status_code,
                url=result.final_url,
                body=result.html,
            )
            if blocked is not None:
                raise blocked
            return result.html, result.final_url

        merged_headers = {**DEFAULT_HTTP_HEADERS, **(dict(headers or {}))}
        response = await client.get(
            url,
            params=params,
            headers=merged_headers,
            follow_redirects=True,
        )
        blocked = detect_waf_or_block(
            source_site=self.source_site,
            status_code=response.status_code,
            url=str(response.url),
            body=response.text,
            headers=response.headers,
        )
        if blocked is not None:
            raise blocked
        response.raise_for_status()
        return response.text, str(response.url)

    async def get_json(
        self,
        client: httpx.AsyncClient,
        url: str,
        *,
        params: Mapping[str, Any] | None = None,
        headers: Mapping[str, str] | None = None,
    ) -> Any:
        merged_headers = {
            **DEFAULT_HTTP_HEADERS,
            "Accept": "application/json, text/plain, */*",
            **(dict(headers or {})),
        }
        response = await client.get(
            url,
            params=params,
            headers=merged_headers,
            follow_redirects=True,
        )
        blocked = detect_waf_or_block(
            source_site=self.source_site,
            status_code=response.status_code,
            url=str(response.url),
            body=response.text,
            headers=response.headers,
        )
        if blocked is not None:
            raise blocked
        response.raise_for_status()
        return response.json()

    async def smoke_target(
        self,
        client: httpx.AsyncClient,
        target: Mapping[str, Any],
        *,
        browser_runner: GenericBrowserSourceRunner | None = None,
    ) -> dict[str, Any]:
        try:
            page_result = await self.fetch_listing_page(
                client,
                target,
                page=1,
                browser_runner=browser_runner,
            )
            return {
                "status": "passed",
                "source_site": self.source_site,
                "cards_count": len(page_result.cards),
                "has_more": page_result.has_more,
            }
        except SourceBlockedError as exc:
            return {
                "status": "blocked",
                "source_site": self.source_site,
                "classification": exc.classification,
                "http_status": exc.http_status,
                "blocked_url": exc.blocked_url,
                "reason": str(exc),
            }
