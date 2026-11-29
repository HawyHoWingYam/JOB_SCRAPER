"""
Job Detail Scraper

Fetches complete job details from JobsDB job pages.
Phase 2 of the two-phase scraping approach.

Extracts job data from window.SEEK_REDUX_DATA embedded in HTML.
"""

from __future__ import annotations

import asyncio
import logging
import random
from collections.abc import Callable
from typing import Any

import httpx

from app.config import settings
from app.scraper.access_block import classify_public_access_evidence
from app.scraper.log_events import build_scrape_log_event
from app.scraper.manual_action import (
    ManualActionRequiredError,
    build_session_recovery_manual_action,
)
from app.sources.jobsdb.parsers import parse_detail_page as parse_jobsdb_detail_page
from app.utils.anti_detection import USER_AGENTS as STANDARD_USER_AGENTS
from app.utils.anti_detection import get_document_headers

logger = logging.getLogger(__name__)


class JobDetailScraper:
    """Scrapes detailed job information from JobsDB job pages."""

    BASE_URL = "https://hk.jobsdb.com/job"

    USER_AGENTS = STANDARD_USER_AGENTS

    def __init__(self):
        self.min_delay = getattr(settings, "scraper_min_delay", 3.0)
        self.max_delay = getattr(settings, "scraper_max_delay", 6.0)

    def _get_headers(self, referer: str | None = None) -> dict[str, str]:
        """Get RFC-consistent standard browser navigation headers."""
        default_referer = f"{settings.jobsdb_base_url.rstrip('/')}/"
        return get_document_headers(
            user_agent=random.choice(self.USER_AGENTS),
            referer=referer or default_referer,
        )

    async def fetch_job_detail(
        self,
        job_id: str,
        client: httpx.AsyncClient | None = None,
    ) -> dict[str, Any] | None:
        """Fetch and parse job details for a single job ID."""
        url = f"{self.BASE_URL}/{job_id}"
        referer = f"https://hk.jobsdb.com/jobs?classification={job_id[:4]}"
        logger.debug(
            build_scrape_log_event(
                "SCRAPE_DETAIL_START",
                source="jobsdb",
                source_job_id=job_id,
                url=url,
            )
        )

        should_close = client is None
        if client is None:
            client = httpx.AsyncClient(timeout=30.0)

        try:
            headers = self._get_headers(referer)
            response = await client.get(url, headers=headers, follow_redirects=True)
            access_evidence = classify_public_access_evidence(
                status_code=response.status_code,
                final_url=str(response.url),
                text=(
                    response.text
                    if len(response.text) <= 65536
                    else response.text[:4096]
                ),
                headers=response.headers,
            )
            if access_evidence is not None:
                logger.warning(
                    build_scrape_log_event(
                        "SCRAPE_DETAIL_MANUAL_ACTION",
                        source="jobsdb",
                        source_job_id=job_id,
                        classification=access_evidence.classification,
                        status_code=access_evidence.status_code,
                        reason=access_evidence.reason,
                    )
                )
                raise build_session_recovery_manual_action(
                    source_site="jobsdb",
                    stage="detail_page",
                    blocked_url=access_evidence.final_url or url,
                    referer=referer,
                    classification=access_evidence.classification,
                    evidence=access_evidence.to_payload(),
                )
            response.raise_for_status()

            html = response.text
            detail = parse_jobsdb_detail_page(html, job_id=job_id)
            logger.debug(
                build_scrape_log_event(
                    "SCRAPE_DETAIL_OK",
                    source="jobsdb",
                    source_job_id=job_id,
                    url=url,
                )
            )
            return detail

        except ManualActionRequiredError:
            raise
        except httpx.HTTPError as exc:
            logger.warning(
                build_scrape_log_event(
                    "SCRAPE_DETAIL_FAIL",
                    source="jobsdb",
                    source_job_id=job_id,
                    url=url,
                    error=type(exc).__name__,
                )
            )
            return None
        finally:
            if should_close:
                await client.aclose()

    async def fetch_multiple_jobs(
        self,
        job_ids: list[str],
        on_progress: Callable[..., Any] | None = None,
    ) -> list[dict[str, Any]]:
        """Fetch details for multiple jobs with rate limiting."""
        results = []
        total = len(job_ids)
        logger.info(
            build_scrape_log_event(
                "SCRAPE_DETAIL_BATCH_START",
                source="jobsdb",
                jobs=total,
            )
        )

        async with httpx.AsyncClient(timeout=30.0) as client:
            for i, job_id in enumerate(job_ids):
                detail = await self.fetch_job_detail(job_id, client)

                if detail:
                    results.append(detail)

                if on_progress:
                    on_progress(i + 1, total, len(results), detail)

                # Rate limiting between requests
                if i < total - 1:
                    delay = random.uniform(self.min_delay, self.max_delay)
                    await asyncio.sleep(delay)

        logger.info(
            build_scrape_log_event(
                "SCRAPE_DETAIL_BATCH_OK",
                source="jobsdb",
                jobs=total,
                completed=len(results),
            )
        )
        return results
