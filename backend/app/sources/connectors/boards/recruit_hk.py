"""Recruit.com.hk connector (HTML category listings + ASP.NET postback + lenient JSON-LD)."""

from __future__ import annotations

from collections.abc import Mapping
import json
import re
from typing import Any

from bs4 import BeautifulSoup
import httpx

from app.sources.connectors.base import (
    DEFAULT_HTTP_HEADERS,
    BaseSourceConnector,
    ConnectorCategory,
    JobDetailData,
    ListingCard,
    ListingPageResult,
    clean_text,
    detect_waf_or_block,
    extract_main_description,
    normalize_url,
    parse_json_ld_to_detail,
    stable_slug_id,
)

RECRUIT_HK_BASE_URL = "https://www.recruit.com.hk"

# Verified top-level categories from homepage #JobCatFuncList
RECRUIT_HK_CATEGORIES: tuple[tuple[str, str, str], ...] = (
    ("26000", "Information Technology (IT)", "/job-category/資訊科技-it/26000"),
    ("11000", "Accounting / Auditing", "/job-category/會計-審計-accounting-auditing/11000"),
    (
        "13000",
        "Banking / Finance / Securities",
        "/job-category/銀行-金融-證券-banking-finance-securities/13000",
    ),
    (
        "12000",
        "Administration / Secretary",
        "/job-category/行政-秘書-administration-secretary/12000",
    ),
    ("20000", "Engineering", "/job-category/工程-engineering/20000"),
    ("14000", "Building / Architectural", "/job-category/樓宇-建築-building-architectural/14000"),
    ("41000", "Marketing / Public Relations", "/job-category/市場營銷-公共關係-marketing-public-relations/41000"),
    ("44000", "Sales", "/job-category/銷售-sales/44000"),
    ("43000", "Retail", "/job-category/零售-retail/43000"),
    ("17000", "Customer Service", "/job-category/客戶服務-customer-service/17000"),
    ("18000", "Design", "/job-category/設計-design/18000"),
    ("19000", "Education", "/job-category/教育-education/19000"),
    ("23000", "Catering", "/job-category/餐飲-catering/23000"),
    ("53460", "Hospitality / Hotel", "/job-category/款待-酒店-hospitality-hotel/53460"),
    ("24000", "Human Resources", "/job-category/人力資源-human-resources/24000"),
    ("25000", "Insurance", "/job-category/保險-insurance/25000"),
    (
        "28000",
        "Logistics / Transportation / Shipping",
        "/job-category/物流-運輸-船務-logistics-transportation-shipping/28000",
    ),
    ("29000", "Manufacturing", "/job-category/製造-manufacturing/29000"),
    (
        "30000",
        "Hospital / Medical / Pharmaceutical",
        "/job-category/醫院-醫療-醫藥-hospital-medical-pharmaceutical/30000",
    ),
    (
        "31000",
        "Merchandising / Purchasing",
        "/job-category/採購-merchandising-purchasing/31000",
    ),
    (
        "32000",
        "Property / Estate Management / Security",
        "/job-category/物業-物業管理-保安-property-estate-management-security/32000",
    ),
    ("27000", "Professional Services", "/job-category/專業服務-professional-services/27000"),
    ("53600", "NGO / Social Services", "/job-category/非政府組織-社會服務-ngo-social-services/53600"),
    ("53700", "Government", "/job-category/政府-government/53700"),
    ("54000", "Sciences / Lab / R&D", "/job-category/科學-實驗室-研究及開發-sciences-lab-r-d/54000"),
)

_POSTBACK_RE = re.compile(r"__doPostBack\('([^']+)','([^']*)'\)")
_JOB_ID_RE = re.compile(r"/job-detail/[^/]+/[^/]+/([A-Za-z0-9_-]+)")
_MISSING_SALARY_TOKENS = {"--", "-", "n/a", "na", "negotiable", "hkd n/a per month"}


def _clean_recruit_salary(value: str | None) -> str | None:
    cleaned = clean_text(value)
    if not cleaned:
        return None
    lower = cleaned.lower()
    if lower in _MISSING_SALARY_TOKENS or "n/a" in lower:
        return None
    return cleaned


def extract_recruit_job_id(href: str, row_id: str | None = None) -> str:
    if row_id and str(row_id).strip():
        return str(row_id).strip()
    match = _JOB_ID_RE.search(href or "")
    if match:
        return match.group(1)
    return stable_slug_id("recruit_hk", href)


def extract_recruit_postback_payload(
    raw_html: str,
    *,
    target_page: int | None = None,
) -> dict[str, str] | None:
    """Extract ASP.NET WebForms postback fields to navigate to target_page or Next."""
    soup = BeautifulSoup(raw_html or "", "html.parser")
    form = soup.find("form")
    if form is None:
        return None

    pager = soup.find(id=re.compile(r"pagerBottom|pagerTop", re.I)) or soup
    chosen_href: str | None = None
    if target_page is not None:
        target_str = str(target_page)
        for anchor in pager.find_all("a", href=_POSTBACK_RE):
            if clean_text(anchor.get_text(" ", strip=True)) == target_str:
                chosen_href = str(anchor.get("href") or "")
                break
    if not chosen_href:
        next_anchor = pager.find(
            "a",
            class_=re.compile(r"next-page", re.I),
            href=_POSTBACK_RE,
        )
        if next_anchor is not None and not next_anchor.has_attr("disabled"):
            chosen_href = str(next_anchor.get("href") or "")
    if not chosen_href:
        return None

    match = _POSTBACK_RE.search(chosen_href)
    if not match:
        return None

    data: dict[str, str] = {}
    for inp in form.find_all("input"):
        name = inp.get("name")
        if not name:
            continue
        inp_type = str(inp.get("type") or "").lower()
        if inp_type in {"submit", "button", "image", "reset", "file"}:
            continue
        if inp_type in {"checkbox", "radio"} and not inp.has_attr("checked"):
            continue
        data[name] = str(inp.get("value") or "")

    data["__EVENTTARGET"] = match.group(1)
    data["__EVENTARGUMENT"] = match.group(2)
    return data


def parse_recruit_hk_listing_html(
    raw_html: str,
    *,
    base_url: str = RECRUIT_HK_BASE_URL,
    page: int = 1,
    classification_id: str | None = None,
    classification_name: str | None = None,
) -> ListingPageResult:
    """Parse Recruit.com.hk category listing HTML into ListingPageResult."""
    soup = BeautifulSoup(raw_html or "", "html.parser")
    cards: list[ListingCard] = []
    seen_ids: set[str] = set()

    rows = soup.select("tr.JobGrid, tr.box.JobGrid")
    for row in rows:
        title_link = row.select_one("a.title[href]") or row.find(
            "a", href=re.compile(r"^/job-detail/", re.I)
        )
        if title_link is None:
            continue
        href = str(title_link.get("href") or "").strip()
        title = clean_text(title_link.get_text(" ", strip=True))
        if not href or not title:
            continue
        source_job_id = extract_recruit_job_id(href, row_id=row.get("id"))
        if source_job_id in seen_ids:
            continue
        seen_ids.add(source_job_id)

        company_link = row.select_one("a.company")
        company_name = (
            clean_text(company_link.get_text(" ", strip=True))
            if company_link is not None
            else None
        )
        salary_node = row.select_one("td.salary-col")
        salary_range = (
            _clean_recruit_salary(salary_node.get_text(" ", strip=True))
            if salary_node is not None
            else None
        )
        date_node = row.select_one("td.post-date-col") or row.select_one("li.post-date")
        posted_date = (
            clean_text(date_node.get_text(" ", strip=True))
            if date_node is not None
            else None
        )
        exp_node = row.select_one("td.exp-col") or row.select_one("li.work-exp")
        edu_node = row.select_one("td.edu-col") or row.select_one("li.edu-level")

        cards.append(
            ListingCard(
                source_job_id=source_job_id,
                source_url=normalize_url(href, base_url),
                title=title,
                company_name=company_name,
                location="Hong Kong",
                salary_range=salary_range,
                posted_date=posted_date,
                source_classification_id=classification_id,
                source_classification_name=classification_name,
                raw_data={
                    "work_exp": (
                        clean_text(exp_node.get_text(" ", strip=True))
                        if exp_node is not None
                        else None
                    ),
                    "edu_level": (
                        clean_text(edu_node.get_text(" ", strip=True))
                        if edu_node is not None
                        else None
                    ),
                },
                has_full_detail=False,
            )
        )

    # Fallback if rows use non-table markup.
    if not cards:
        for anchor in soup.find_all("a", href=re.compile(r"^/job-detail/", re.I)):
            href = str(anchor.get("href") or "").strip()
            title = clean_text(anchor.get_text(" ", strip=True))
            if not href or not title:
                continue
            source_job_id = extract_recruit_job_id(href)
            if source_job_id in seen_ids:
                continue
            seen_ids.add(source_job_id)
            cards.append(
                ListingCard(
                    source_job_id=source_job_id,
                    source_url=normalize_url(href, base_url),
                    title=title,
                    location="Hong Kong",
                    source_classification_id=classification_id,
                    source_classification_name=classification_name,
                    has_full_detail=False,
                )
            )

    total_count: int | None = None
    count_node = soup.select_one(".result-count, .result-summary")
    if count_node is not None:
        digits = re.search(r"(\d[\d,]*)", count_node.get_text(" ", strip=True))
        if digits:
            total_count = int(digits.group(1).replace(",", ""))

    pager = soup.find(id=re.compile(r"pagerBottom|pagerTop", re.I))
    has_next = False
    if pager is not None:
        next_link = pager.find("a", class_=re.compile(r"next-page", re.I))
        if (
            next_link is not None
            and not next_link.has_attr("disabled")
            and next_link.get("href")
        ):
            has_next = True
    has_more = bool(cards) and has_next

    return ListingPageResult(
        cards=cards,
        has_more=has_more,
        next_page=(page + 1) if has_more else None,
        total_count=total_count,
    )


def _extract_lenient_json_ld_postings(raw_html: str) -> list[dict[str, Any]]:
    """Extract schema.org JobPosting JSON-LD allowing unescaped newlines (strict=False)."""
    if not raw_html or "ld+json" not in raw_html.lower():
        return []
    soup = BeautifulSoup(raw_html, "html.parser")
    postings: list[dict[str, Any]] = []
    for script in soup.find_all("script", attrs={"type": re.compile(r"ld\+json", re.I)}):
        raw_text = (script.string or script.get_text() or "").strip()
        if not raw_text:
            continue
        try:
            parsed = json.loads(raw_text, strict=False)
        except json.JSONDecodeError:
            continue
        nodes = parsed if isinstance(parsed, list) else [parsed]
        for node in nodes:
            if not isinstance(node, dict):
                continue
            node_type = node.get("@type")
            types = node_type if isinstance(node_type, list) else [node_type]
            if any(str(t or "").strip().lower() == "jobposting" for t in types):
                postings.append(node)
    return postings


def parse_recruit_hk_detail_html(
    raw_html: str,
    *,
    source_url: str,
    fallback_card: Mapping[str, Any] | None = None,
) -> JobDetailData:
    """Parse Recruit.com.hk detail HTML (lenient JSON-LD primary + HTML fallback)."""
    card = fallback_card or {}
    fallback_id = str(card.get("source_job_id") or "").strip() or extract_recruit_job_id(
        source_url
    )
    fallback_title = clean_text(card.get("title")) or ""

    postings = _extract_lenient_json_ld_postings(raw_html)
    if postings:
        detail = parse_json_ld_to_detail(
            postings[0],
            fallback_id=fallback_id,
            fallback_url=source_url,
            fallback_title=fallback_title,
        )
        location = detail.location
        # Prefer streetAddress (e.g. "Central") if present in JSON-LD PostalAddress.
        raw_loc = postings[0].get("jobLocation")
        first_loc = raw_loc[0] if isinstance(raw_loc, list) and raw_loc else raw_loc
        if isinstance(first_loc, Mapping):
            addr = first_loc.get("address")
            if isinstance(addr, Mapping):
                street = clean_text(addr.get("streetAddress"))
                locality = clean_text(addr.get("addressLocality"))
                if street and locality and street.lower() != locality.lower():
                    location = f"{street}, {locality}"
                elif street:
                    location = street

        return JobDetailData(
            source_job_id=fallback_id or detail.source_job_id,
            source_url=detail.source_url or source_url,
            title=detail.title or fallback_title,
            description=detail.description,
            company_name=detail.company_name or clean_text(card.get("company_name")),
            location=location or clean_text(card.get("location")) or "Hong Kong",
            salary_range=(
                _clean_recruit_salary(detail.salary_range)
                or _clean_recruit_salary(card.get("salary_range"))
            ),
            employment_type=detail.employment_type or clean_text(card.get("employment_type")),
            posted_date=detail.posted_date or clean_text(card.get("posted_date")),
            source_classification_id=clean_text(card.get("source_classification_id")),
            source_classification_name=clean_text(card.get("source_classification_name")),
            work_arrangement=detail.work_arrangement or clean_text(card.get("work_arrangement")),
            source_industry_label=(
                detail.source_industry_label or clean_text(card.get("source_industry_label"))
            ),
            raw_data={
                **dict(card),
                **detail.raw_data,
                "occupational_category": clean_text(postings[0].get("occupationalCategory")),
            },
        )

    soup = BeautifulSoup(raw_html or "", "html.parser")
    h1 = soup.find(["h1", "h2"])
    title = clean_text(h1.get_text(" ", strip=True)) if h1 else fallback_title
    description = extract_main_description(
        soup,
        selectors=(
            ".jobad_job_description",
            ".job-description",
            "#jobDetailContent",
            ".jobad_company_description",
        ),
    )
    return JobDetailData(
        source_job_id=fallback_id,
        source_url=source_url,
        title=title or fallback_title,
        description=description,
        company_name=clean_text(card.get("company_name")),
        location=clean_text(card.get("location")) or "Hong Kong",
        salary_range=_clean_recruit_salary(card.get("salary_range")),
        employment_type=clean_text(card.get("employment_type")),
        posted_date=clean_text(card.get("posted_date")),
        source_classification_id=clean_text(card.get("source_classification_id")),
        source_classification_name=clean_text(card.get("source_classification_name")),
        work_arrangement=clean_text(card.get("work_arrangement")),
        source_industry_label=clean_text(card.get("source_industry_label")),
        raw_data=dict(card),
    )


class RecruitHKConnector(BaseSourceConnector):
    """Direct HTTP connector for Recruit.com.hk."""

    source_site = "recruit_hk"

    def __init__(self) -> None:
        # Maps category listing URL -> (current_page, final_url, html) for WebForms postback.
        self._pager_state: dict[str, tuple[int, str, str]] = {}

    def categories(self) -> tuple[ConnectorCategory, ...]:
        return tuple(
            ConnectorCategory(
                native_id=native_id,
                label=label,
                query_kind="job_category",
                url_path=url_path,
                country_code="HK",
            )
            for native_id, label, url_path in RECRUIT_HK_CATEGORIES
        )

    def _resolve_listing_url(self, target: Mapping[str, Any]) -> str:
        url_path = str(target.get("url_path") or "").strip()
        if url_path:
            return normalize_url(url_path, RECRUIT_HK_BASE_URL)
        native_id = str(target.get("native_id") or "26000").strip()
        for cat in self.categories():
            if cat.native_id == native_id and cat.url_path:
                return normalize_url(cat.url_path, RECRUIT_HK_BASE_URL)
        return normalize_url(RECRUIT_HK_CATEGORIES[0][2], RECRUIT_HK_BASE_URL)

    async def _post_webforms(
        self,
        client: httpx.AsyncClient,
        url: str,
        form_data: Mapping[str, str],
    ) -> tuple[str, str]:
        headers = {
            **DEFAULT_HTTP_HEADERS,
            "Content-Type": "application/x-www-form-urlencoded",
            "Referer": url,
        }
        response = await client.post(
            url,
            data=dict(form_data),
            headers=headers,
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

    async def fetch_listing_page(
        self,
        client: httpx.AsyncClient,
        target: Mapping[str, Any],
        page: int,
        *,
        browser_runner: Any = None,
    ) -> ListingPageResult:
        del browser_runner
        native_id = str(target.get("native_id") or "26000").strip()
        classification_id = str(
            target.get("classification_id") or f"{self.source_site}:{native_id}"
        )
        classification_name = str(target.get("classification_name") or native_id)
        page_num = max(1, int(page))
        url = self._resolve_listing_url(target)

        if page_num == 1:
            raw_html, final_url = await self.get_html(client, url)
            self._pager_state[url] = (1, final_url, raw_html)
            return parse_recruit_hk_listing_html(
                raw_html,
                base_url=RECRUIT_HK_BASE_URL,
                page=1,
                classification_id=classification_id,
                classification_name=classification_name,
            )

        state = self._pager_state.get(url)
        if state is None or state[0] >= page_num:
            raw_html, final_url = await self.get_html(client, url)
            current_page = 1
        else:
            current_page, final_url, raw_html = state

        # Step via ASP.NET WebForms __doPostBack until reaching target page_num.
        max_hops = min(page_num - current_page, 10)
        for _ in range(max_hops):
            next_target = page_num if (page_num - current_page) <= 4 else None
            payload = extract_recruit_postback_payload(raw_html, target_page=next_target)
            if payload is None:
                return ListingPageResult(cards=[], has_more=False, next_page=None)
            raw_html, final_url = await self._post_webforms(client, final_url, payload)
            current_page = page_num if next_target == page_num else current_page + 1
            self._pager_state[url] = (current_page, final_url, raw_html)
            if current_page >= page_num:
                break

        return parse_recruit_hk_listing_html(
            raw_html,
            base_url=RECRUIT_HK_BASE_URL,
            page=page_num,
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
            raise ValueError("recruit_hk card is missing source_url")
        raw_html, final_url = await self.get_html(client, source_url)
        return parse_recruit_hk_detail_html(
            raw_html,
            source_url=final_url or source_url,
            fallback_card=card,
        )
