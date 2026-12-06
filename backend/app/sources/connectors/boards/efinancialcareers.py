"""eFinancialCareers Hong Kong connector (JSON search API + HTML JSON-LD detail)."""

from __future__ import annotations

from collections.abc import Mapping
import re
from typing import Any

from bs4 import BeautifulSoup
import httpx

from app.sources.connectors.base import (
    BaseSourceConnector,
    ConnectorCategory,
    JobDetailData,
    ListingCard,
    ListingPageResult,
    clean_text,
    extract_json_ld_job_postings,
    extract_main_description,
    html_to_text,
    normalize_url,
    parse_json_ld_to_detail,
    stable_slug_id,
)

EFINANCIALCAREERS_SEARCH_URL = (
    "https://job-search-api.efinancialcareers.com/v1/efc/jobs/search"
)
EFINANCIALCAREERS_WEB_BASE = "https://www.efinancialcareers.hk"
EFINANCIALCAREERS_PAGE_SIZE = 20

# Verified against live https://job-search-api.efinancialcareers.com/v1/efc/jobs/search
# using filters.sectors=<CODE> with location=Hong Kong & countryCode=HK.
EFINANCIALCAREERS_HK_SECTORS: tuple[tuple[str, str], ...] = (
    ("INFORMATION_TECHNOLOGY", "Technology"),
    ("ACCOUNTING_FINANCE", "Accounting & Finance"),
    ("OPERATIONS", "Operations"),
    ("PRIVATE_BANKING_WEALTH_MANAGEMENT", "Private Banking & Wealth Management"),
    ("ASSET_MANAGEMENT", "Asset Management"),
    ("INSURANCE", "Insurance"),
    ("CORPORATE_BANKING", "Corporate Banking"),
    ("RISK_MANAGEMENT", "Risk Management"),
    ("FINTECH", "Fintech"),
    ("QUANTITATIVE_ANALYTICS", "Quantitative Analytics"),
    ("TRADING", "Trading"),
    ("HEDGE_FUNDS", "Hedge Funds"),
    ("RETAIL_BANKING", "Retail Banking"),
    ("all_hk", "All Hong Kong Financial & Tech Roles"),
)

_EFC_TITLE_SUFFIX_RE = re.compile(
    r"\s*\|\s*Hong Kong.*$",
    re.IGNORECASE,
)

_EFC_MAINTENANCE_OR_BANNER_RE = re.compile(
    r"\b(?:"
    r"scheduled\s+maintenance"
    r"|under\s+maintenance"
    r"|site\s+maintenance"
    r"|access\s+denied"
    r"|just\s+a\s+moment"
    r"|attention\s+required"
    r"|service\s+unavailable"
    r"|temporarily\s+unavailable"
    r"|403\s+forbidden"
    r"|404\s+not\s+found"
    r"|page\s+not\s+found"
    r")\b",
    re.IGNORECASE,
)

_EFC_JOB_TITLE_SELECTORS: tuple[str, ...] = (
    "[data-testid='job-title']",
    "[data-cy='job-title']",
    "h1[data-testid*='title']",
    "h1[class*='job']",
    "main h1",
    "article h1",
    ".job-header h1",
    ".job-details h1",
    "h1",
)


def is_efc_maintenance_or_banner_title(title: str | None) -> bool:
    """Return True if title is empty or a site-wide maintenance/WAF/error heading."""
    cleaned = clean_text(title)
    if not cleaned:
        return False
    if cleaned.casefold() in {"error", "maintenance"}:
        return True
    return bool(_EFC_MAINTENANCE_OR_BANNER_RE.search(cleaned))


def _extract_efc_html_job_title(soup: BeautifulSoup, fallback_title: str) -> str:
    """Prefer job-scoped heading selectors and reject site-wide maintenance/banner headings."""
    for selector in _EFC_JOB_TITLE_SELECTORS:
        for node in soup.select(selector):
            candidate = clean_text(
                _EFC_TITLE_SUFFIX_RE.sub("", node.get_text(" ", strip=True))
            )
            if candidate and not is_efc_maintenance_or_banner_title(candidate):
                return candidate
    return fallback_title


def _format_efc_salary(item: Mapping[str, Any]) -> str | None:
    direct = clean_text(item.get("salary"))
    if direct:
        return direct
    min_sal = item.get("minSalary")
    max_sal = item.get("maxSalary")
    currency = clean_text(item.get("salaryCurrency")) or ""
    payment_type = clean_text(item.get("jobPaymentType")) or ""
    period_map = {
        "ANNUAL": "per annum",
        "YEARLY": "per annum",
        "MONTHLY": "per month",
        "DAILY": "per day",
        "HOURLY": "per hour",
    }
    period = period_map.get(payment_type.upper(), payment_type.lower())
    prefix = f"{currency} " if currency else ""
    suffix = f" {period}" if period else ""
    if min_sal is not None and max_sal is not None:
        return clean_text(f"{prefix}{min_sal} - {max_sal}{suffix}")
    if min_sal is not None:
        return clean_text(f"{prefix}{min_sal}+{suffix}")
    if max_sal is not None:
        return clean_text(f"{prefix}{max_sal}{suffix}")
    return None


def _format_efc_location(item: Mapping[str, Any]) -> str:
    loc = item.get("jobLocation")
    if isinstance(loc, Mapping):
        display = clean_text(loc.get("displayName"))
        if display:
            return display
        parts = [clean_text(loc.get(k)) for k in ("city", "state", "country")]
        deduped = list(dict.fromkeys(p for p in parts if p))
        if deduped:
            return ", ".join(deduped)
    elif isinstance(loc, str) and clean_text(loc):
        return clean_text(loc) or "Hong Kong"
    return "Hong Kong"


def _format_efc_sectors(raw_sectors: Any) -> str | None:
    if not isinstance(raw_sectors, list):
        return None
    roots: list[str] = []
    for entry in raw_sectors:
        text = str(entry or "").strip()
        if not text:
            continue
        root = text.split("/")[0].replace("_", " ").title()
        if root and root not in roots:
            roots.append(root)
    return ", ".join(roots) or None


def parse_efinancialcareers_search_payload(
    payload: Mapping[str, Any],
    *,
    page: int = 1,
    classification_id: str | None = None,
    classification_name: str | None = None,
) -> ListingPageResult:
    """Parse JSON from eFinancialCareers /v1/efc/jobs/search into a ListingPageResult."""
    items = payload.get("data")
    if not isinstance(items, list):
        items = []
    meta = payload.get("meta") if isinstance(payload.get("meta"), Mapping) else {}

    cards: list[ListingCard] = []
    seen_ids: set[str] = set()
    for item in items:
        if not isinstance(item, Mapping):
            continue
        title = clean_text(item.get("title"))
        if not title:
            continue
        raw_job_id = clean_text(item.get("jobId")) or clean_text(item.get("id"))
        details_path = str(item.get("detailsPageUrl") or "").strip()
        source_url = (
            normalize_url(details_path, EFINANCIALCAREERS_WEB_BASE)
            if details_path
            else f"{EFINANCIALCAREERS_WEB_BASE}/jobs-Hong_Kong"
        )
        source_job_id = raw_job_id or stable_slug_id("efinancialcareers", title, source_url)
        if source_job_id in seen_ids:
            continue
        seen_ids.add(source_job_id)

        company_name = (
            clean_text(item.get("companyName"))
            or clean_text(item.get("fullCompanyName"))
            or clean_text(item.get("clientBrandName"))
        )
        employment_parts = [
            clean_text(item.get("employmentType")),
            clean_text(item.get("positionType")),
        ]
        employment_type = (
            ", ".join(dict.fromkeys(p for p in employment_parts if p)) or None
        )
        work_arrangement = clean_text(item.get("workArrangementType"))
        description = html_to_text(
            str(item.get("description") or item.get("summary") or "")
        )
        sectors = item.get("sectors") if isinstance(item.get("sectors"), list) else []
        industry_label = _format_efc_sectors(sectors)

        cards.append(
            ListingCard(
                source_job_id=source_job_id,
                source_url=source_url,
                title=title,
                company_name=company_name,
                location=_format_efc_location(item),
                salary_range=_format_efc_salary(item),
                employment_type=employment_type,
                posted_date=clean_text(item.get("postedDate")),
                description=description,
                source_classification_id=classification_id,
                source_classification_name=classification_name,
                work_arrangement=work_arrangement,
                source_industry_label=industry_label,
                raw_data={
                    "efc_internal_id": clean_text(item.get("id")),
                    "efc_job_id": clean_text(item.get("jobId")),
                    "client_brand_id": clean_text(item.get("clientBrandId")),
                    "sectors": list(sectors),
                    "expiration_date": clean_text(item.get("expirationDate")),
                },
                has_full_detail=False,
            )
        )

    current_page = int(meta.get("currentPage") or page)
    page_count = int(meta.get("pageCount") or 0)
    total_results = meta.get("totalResults")
    total_count = int(total_results) if isinstance(total_results, (int, float)) else None
    has_more = (
        current_page < page_count
        if page_count > 0
        else len(cards) >= EFINANCIALCAREERS_PAGE_SIZE
    )
    return ListingPageResult(
        cards=cards,
        has_more=has_more,
        next_page=(page + 1) if has_more else None,
        total_count=total_count,
    )


def parse_efinancialcareers_detail_html(
    raw_html: str,
    *,
    source_url: str,
    fallback_card: Mapping[str, Any] | None = None,
) -> JobDetailData:
    """Parse an eFinancialCareers job detail HTML page (JSON-LD primary + HTML fallback)."""
    card = fallback_card or {}
    fallback_id = str(card.get("source_job_id") or "").strip()
    if not fallback_id:
        match = re.search(r"\.id(\d+)(?:[/?#]|$)", source_url)
        fallback_id = (
            match.group(1) if match else stable_slug_id("efinancialcareers", source_url)
        )
    fallback_title = clean_text(card.get("title")) or ""

    postings = extract_json_ld_job_postings(raw_html)
    if postings:
        detail = parse_json_ld_to_detail(
            postings[0],
            fallback_id=fallback_id,
            fallback_url=source_url,
            fallback_title=fallback_title,
        )
        # Prefer clean title without trailing "| Hong Kong, HK | In-Office" suffix.
        cleaned_jsonld_title = clean_text(
            _EFC_TITLE_SUFFIX_RE.sub("", detail.title)
        )
        if is_efc_maintenance_or_banner_title(cleaned_jsonld_title):
            cleaned_jsonld_title = ""
        resolved_title = fallback_title or cleaned_jsonld_title or (
            "" if is_efc_maintenance_or_banner_title(detail.title) else detail.title
        )
        return JobDetailData(
            source_job_id=fallback_id or detail.source_job_id,
            source_url=detail.source_url or source_url,
            title=resolved_title,
            description=detail.description or html_to_text(card.get("description")),
            company_name=detail.company_name or clean_text(card.get("company_name")),
            location=detail.location or clean_text(card.get("location")) or "Hong Kong",
            salary_range=detail.salary_range or clean_text(card.get("salary_range")),
            employment_type=detail.employment_type or clean_text(card.get("employment_type")),
            posted_date=detail.posted_date or clean_text(card.get("posted_date")),
            source_classification_id=clean_text(card.get("source_classification_id")),
            source_classification_name=clean_text(card.get("source_classification_name")),
            work_arrangement=detail.work_arrangement or clean_text(card.get("work_arrangement")),
            source_industry_label=(
                detail.source_industry_label or clean_text(card.get("source_industry_label"))
            ),
            raw_data={**dict(card), **detail.raw_data},
        )

    soup = BeautifulSoup(raw_html or "", "html.parser")
    title = _extract_efc_html_job_title(soup, fallback_title)
    description = extract_main_description(
        soup,
        selectors=(
            "[data-testid='job-description']",
            ".job-description",
            ".description-content",
        ),
    ) or html_to_text(card.get("description"))
    return JobDetailData(
        source_job_id=fallback_id,
        source_url=source_url,
        title=title or fallback_title,
        description=description,
        company_name=clean_text(card.get("company_name")),
        location=clean_text(card.get("location")) or "Hong Kong",
        salary_range=clean_text(card.get("salary_range")),
        employment_type=clean_text(card.get("employment_type")),
        posted_date=clean_text(card.get("posted_date")),
        source_classification_id=clean_text(card.get("source_classification_id")),
        source_classification_name=clean_text(card.get("source_classification_name")),
        work_arrangement=clean_text(card.get("work_arrangement")),
        source_industry_label=clean_text(card.get("source_industry_label")),
        raw_data=dict(card),
    )


class EFinancialCareersConnector(BaseSourceConnector):
    """Direct HTTP connector for eFinancialCareers Hong Kong."""

    source_site = "efinancialcareers"
    payload_hydrates_detail = False

    def categories(self) -> tuple[ConnectorCategory, ...]:
        return tuple(
            ConnectorCategory(
                native_id=native_id,
                label=label,
                query_kind="sector",
                country_code="HK",
            )
            for native_id, label in EFINANCIALCAREERS_HK_SECTORS
        )

    async def fetch_listing_page(
        self,
        client: httpx.AsyncClient,
        target: Mapping[str, Any],
        page: int,
        *,
        browser_runner: Any = None,
    ) -> ListingPageResult:
        del browser_runner
        native_id = str(target.get("native_id") or "all_hk").strip()
        classification_id = str(
            target.get("classification_id") or f"{self.source_site}:{native_id}"
        )
        classification_name = str(target.get("classification_name") or native_id)

        params: dict[str, Any] = {
            "location": "Hong Kong",
            "countryCode": "HK",
            "page": max(1, int(page)),
            "pageSize": EFINANCIALCAREERS_PAGE_SIZE,
            "culture": "en",
        }
        if native_id and native_id != "all_hk":
            params["filters.sectors"] = native_id
        search_term = str(target.get("search_term") or "").strip()
        if search_term:
            params["q"] = search_term

        payload = await self.get_json(client, EFINANCIALCAREERS_SEARCH_URL, params=params)
        if not isinstance(payload, Mapping):
            return ListingPageResult(cards=[], has_more=False, next_page=None)
        return parse_efinancialcareers_search_payload(
            payload,
            page=max(1, int(page)),
            classification_id=classification_id,
            classification_name=classification_name,
        )

    async def fetch_job_detail(
        self,
        client: httpx.AsyncClient,
        card: Mapping[str, Any],
        *,
        browser_runner: Any = None,
    ) -> JobDetailData:
        del browser_runner
        source_url = str(
            card.get("source_url") or card.get("canonical_job_url") or ""
        ).strip()
        if not source_url:
            hydrated = self.hydrate_detail_from_listing(card)
            if hydrated is not None:
                return hydrated
            raise ValueError("efinancialcareers card is missing source_url")

        raw_html, final_url = await self.get_html(client, source_url)
        return parse_efinancialcareers_detail_html(
            raw_html,
            source_url=final_url or source_url,
            fallback_card=card,
        )
