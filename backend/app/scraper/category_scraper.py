"""
Category List Scraper

Paginates through JobsDB categories to collect all job IDs.
Phase 1 of the two-phase scraping approach.
"""

import asyncio
import logging
import random
from collections.abc import Awaitable, Callable
from typing import Any

import httpx

from app.config import settings
from app.scraper.access_block import classify_public_access_evidence
from app.scraper.categories import JOBSDB_CATEGORIES, get_category_by_id, get_category_name
from app.scraper.log_events import build_scrape_log_event
from app.scraper.manual_action import build_session_recovery_manual_action
from app.sources.jobsdb.request import build_jobsdb_search_params
from app.sources.seek.config import SeekSiteConfig, get_seek_site_config
from app.sources.seek.request import build_seek_search_params
from app.utils.anti_detection import get_stealth_headers
from app.utils.time import utc_now

logger = logging.getLogger(__name__)

ListingPageSink = Callable[..., Awaitable[None]]
ListingPageStartSink = Callable[..., Awaitable[None]]
JOBSDB_RETRYABLE_TRANSPORT_ERRORS = (
    httpx.TimeoutException,
    httpx.NetworkError,
    httpx.RemoteProtocolError,
    httpx.ProxyError,
)


class JobsDBListingPaginationInconsistentError(RuntimeError):
    """JobsDB advertised listing work but yielded no Job identities."""

    def __init__(
        self,
        *,
        total_count: int,
        total_pages: int,
        pages_scraped: int,
    ) -> None:
        super().__init__(
            "JobsDB listing pagination inconsistent: "
            f"total_count={total_count} "
            f"total_pages={total_pages} "
            f"pages_scraped={pages_scraped}"
        )


class CategoryListScraper:
    """Scrapes job listings from SEEK APAC sites (JobsDB HK / JobStreet SG) by category."""

    BASE_URL = "https://hk.jobsdb.com/api/jobsearch/v5/search"
    PAGE_SIZE = 32  # Max allowed by API

    def __init__(
        self,
        *,
        source_site: str | SeekSiteConfig = "jobsdb",
        before_request=None,
        sleep=None,
    ):
        self.site_config: SeekSiteConfig = get_seek_site_config(source_site)
        self.source_site: str = self.site_config.source_site
        site_origin = (
            settings.jobsdb_base_url.rstrip("/")
            if self.source_site == "jobsdb"
            else self.site_config.base_url.rstrip("/")
        )
        self.base_url: str = site_origin
        self.search_api_url: str = self.site_config.search_api_url
        self.BASE_URL = self.search_api_url
        self.headers = get_stealth_headers(
            origin=site_origin,
            referer=f"{site_origin}/",
            accept="application/json, text/plain, */*",
            content_type=None,
        )
        self.min_delay = getattr(settings, "scraper_min_delay", 3.0)
        self.max_delay = getattr(settings, "scraper_max_delay", 6.0)
        self.before_request = before_request
        self.sleep = sleep or asyncio.sleep
        self.reuse_first_page = False

    async def fetch_page(
        self,
        classification_id: int,
        page: int = 1,
        client: httpx.AsyncClient | None = None,
    ) -> dict[str, Any]:
        """Fetch a single page of job listings for a category."""
        if self.source_site == "jobsdb":
            params = build_jobsdb_search_params(
                classification_id,
                page=page,
                page_size=self.PAGE_SIZE,
            )
        else:
            params = build_seek_search_params(
                classification_id,
                site_config=self.site_config,
                page=page,
                page_size=self.PAGE_SIZE,
            )

        should_close = client is None
        if client is None:
            client = httpx.AsyncClient(timeout=30.0)

        try:
            max_retries = max(int(settings.scraper_max_retries), 0)
            for attempt in range(1, max_retries + 2):
                try:
                    response = await client.get(
                        self.search_api_url,
                        params=params,
                        headers=self.headers,
                    )
                    break
                except JOBSDB_RETRYABLE_TRANSPORT_ERRORS as exc:
                    if attempt > max_retries:
                        raise
                    delay = float(2 ** (attempt - 1))
                    logger.warning(
                        build_scrape_log_event(
                            "SCRAPE_LISTING_PAGE_RETRY",
                            source=self.source_site,
                            category_id=classification_id,
                            current_page=page,
                            attempt=attempt,
                            max_attempts=max_retries + 1,
                            delay_seconds=delay,
                            error_type=type(exc).__name__,
                        )
                    )
                    await self.sleep(delay)
            content_type = str(response.headers.get("content-type") or "").lower()
            access_text = (
                ""
                if 200 <= response.status_code < 300
                and "application/json" in content_type
                else response.text[:65536]
            )
            access_evidence = classify_public_access_evidence(
                status_code=response.status_code,
                final_url=str(response.url),
                text=access_text,
                headers=response.headers,
            )
            if access_evidence is not None:
                raise build_session_recovery_manual_action(
                    source_site=self.source_site,
                    stage="category_page",
                    blocked_url=self._build_category_page_url(
                        classification_id,
                        page=page,
                    ),
                    referer=self.base_url,
                    classification=access_evidence.classification,
                    evidence=access_evidence.to_payload(),
                )
            response.raise_for_status()
            try:
                return response.json()
            except ValueError as exc:
                if self._looks_like_interstitial_response(response):
                    raise build_session_recovery_manual_action(
                        source_site=self.source_site,
                        stage="category_page",
                        blocked_url=self._build_category_page_url(classification_id, page=page),
                        referer=self.base_url,
                        classification="waf_challenge",
                        evidence={
                            "status_code": response.status_code,
                            "final_url": str(response.url),
                            "reason": "non_json_interstitial",
                        },
                    ) from exc
                raise
        finally:
            if should_close:
                await client.aclose()

    def _looks_like_interstitial_response(self, response: httpx.Response) -> bool:
        content_type = str(response.headers.get("content-type") or "").lower()
        if "application/json" in content_type:
            return False

        lowered = str(getattr(response, "text", "") or "").lower()
        return (
            "just a moment" in lowered
            or "cf-challenge" in lowered
            or "challenges.cloudflare.com" in lowered
        )

    def _build_category_page_url(self, classification_id: int, *, page: int) -> str:
        category = get_category_by_id(int(classification_id))
        if category is None:
            return self.base_url

        base_url = f"{self.base_url}/jobs-in-{category.slug}"
        if int(page or 1) > 1:
            return f"{base_url}?page={int(page)}"
        return base_url

    async def scrape_category(
        self,
        classification_id: int,
        max_pages: int | None = None,
        on_progress: Callable[[int, int, int], None] | None = None,
        page_sink: ListingPageSink | None = None,
        on_page_start: ListingPageStartSink | None = None,
    ) -> dict[str, Any]:
        """
        Scrape all job IDs from a category.

        Args:
            classification_id: The category ID to scrape
            max_pages: Optional limit on pages to scrape
            on_progress: Optional callback(current_page, total_pages, jobs_found)

        Returns:
            Dict with job_ids, total_count, pages_scraped, category info
        """
        job_ids: list[str] = []
        page = 1
        total_count = 0
        pages_scraped = 0
        category_name = get_category_name(classification_id) or f"Category {classification_id}"
        logger.info(
            build_scrape_log_event(
                "SCRAPE_LISTING_START",
                source=self.source_site,
                category_id=classification_id,
                max_pages=max_pages,
            )
        )

        before_request = self.before_request
        effective_sleep = self.sleep
        async with httpx.AsyncClient(timeout=30.0) as client:
            # First request to get total count
            if before_request is not None:
                before_request()
            result = await self.fetch_page(classification_id, page, client)
            first_page_result = result
            total_count = result.get("totalCount", 0)

            if total_count == 0:
                return {
                    "classification_id": classification_id,
                    "category_name": category_name,
                    "job_ids": [],
                    "total_count": 0,
                    "pages_scraped": 0,
                }

            # Calculate total pages
            total_pages = (total_count + self.PAGE_SIZE - 1) // self.PAGE_SIZE
            if max_pages:
                total_pages = min(total_pages, max_pages)

            # Start from last page and iterate backwards
            page = total_pages
            if on_page_start is not None:
                await on_page_start(
                    category_id=classification_id,
                    category_name=category_name,
                    page=page,
                    total_pages=total_pages,
                )
            if page == 1 and self.reuse_first_page:
                result = first_page_result
            else:
                if before_request is not None:
                    before_request()
                result = await self.fetch_page(classification_id, page, client)
            jobs = result.get("data", [])
            if page_sink is not None:
                await page_sink(
                    category_id=classification_id,
                    category_name=category_name,
                    page=page,
                    total_pages=total_pages,
                    jobs=list(jobs),
                )
            pages_scraped += 1
            job_ids.extend([job["id"] for job in jobs])

            if on_progress:
                on_progress(page, total_pages, len(job_ids))

            # Continue with remaining pages in reverse order
            while page > 1:
                page -= 1

                # Rate limiting
                delay = random.uniform(self.min_delay, self.max_delay)
                await effective_sleep(delay)

                if on_page_start is not None:
                    await on_page_start(
                        category_id=classification_id,
                        category_name=category_name,
                        page=page,
                        total_pages=total_pages,
                    )
                if page == 1 and self.reuse_first_page:
                    result = first_page_result
                else:
                    if before_request is not None:
                        before_request()
                    result = await self.fetch_page(classification_id, page, client)
                jobs = result.get("data", [])

                if page_sink is not None:
                    await page_sink(
                        category_id=classification_id,
                        category_name=category_name,
                        page=page,
                        total_pages=total_pages,
                        jobs=list(jobs),
                    )
                pages_scraped += 1

                if not jobs:
                    break

                job_ids.extend([job["id"] for job in jobs])

                if on_progress:
                    on_progress(page, total_pages, len(job_ids))

            # JobsDB's totalCount can drift between requests. When an inflated
            # tail becomes empty, the reverse walk exits before reaching the
            # already-fetched first page. Preserve that confirmed first-page
            # work without spending another request-budget claim.
            if page > 1 and self.reuse_first_page:
                page = 1
                if on_page_start is not None:
                    await on_page_start(
                        category_id=classification_id,
                        category_name=category_name,
                        page=page,
                        total_pages=total_pages,
                    )
                jobs = first_page_result.get("data", [])
                if page_sink is not None:
                    await page_sink(
                        category_id=classification_id,
                        category_name=category_name,
                        page=page,
                        total_pages=total_pages,
                        jobs=list(jobs),
                    )
                pages_scraped += 1
                job_ids.extend([job["id"] for job in jobs])
                if on_progress:
                    on_progress(page, total_pages, len(job_ids))

        if total_count > 0 and not job_ids:
            raise JobsDBListingPaginationInconsistentError(
                total_count=total_count,
                total_pages=total_pages,
                pages_scraped=pages_scraped,
            )

        return {
            "classification_id": classification_id,
            "category_name": category_name,
            "job_ids": job_ids,
            "total_count": total_count,
            "pages_scraped": pages_scraped,
            "scraped_at": utc_now().isoformat(),
        }

    async def get_category_stats(self, classification_id: int) -> dict[str, Any]:
        """Get job count for a category without full scraping."""
        result = await self.fetch_page(classification_id, page=1)
        return {
            "classification_id": classification_id,
            "category_name": get_category_name(classification_id),
            "total_count": result.get("totalCount", 0),
        }

    async def get_all_category_stats(self) -> list[dict[str, Any]]:
        """Get job counts for all categories."""
        stats = []
        for cat_id in JOBSDB_CATEGORIES:
            stat = await self.get_category_stats(cat_id)
            stats.append(stat)
            await asyncio.sleep(0.5)  # Brief delay between requests
        return stats
