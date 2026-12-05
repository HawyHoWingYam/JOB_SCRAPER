"""Headless-only Lightweight Page Mode helpers (ADR-0016)."""

from __future__ import annotations

import logging
from typing import Any

from app.scraper.manual_action import RESUME_STRATEGY_REUSE_OPEN_BROWSER

logger = logging.getLogger(__name__)

LIGHTWEIGHT_BLOCKED_RESOURCE_TYPES: frozenset[str] = frozenset(
    {"image", "media", "font"}
)


def should_enable_lightweight_page_mode(
    *,
    lightweight_page_mode: bool,
    crawl_mode: str | None,
    resume_strategy: str | None = None,
) -> bool:
    """Return True strictly for headless non-reuse runs when explicitly enabled.

    Headed and `reuse_open_browser` sessions ALWAYS bypass subresource blocking
    so interactive human verification renders images and fonts intact.
    """
    if not bool(lightweight_page_mode):
        return False
    if str(crawl_mode or "").strip().lower() != "headless":
        return False
    if str(resume_strategy or "").strip().lower() == RESUME_STRATEGY_REUSE_OPEN_BROWSER:
        return False
    return True


def install_sync_lightweight_routes(context_or_page: Any) -> bool:
    """Abort image/media/font subresources on a sync Playwright context or page."""
    route_fn = getattr(context_or_page, "route", None)
    if not callable(route_fn):
        return False

    def _handle_route(route: Any) -> None:
        resource_type = str(
            getattr(getattr(route, "request", None), "resource_type", "") or ""
        ).strip().lower()
        try:
            if resource_type in LIGHTWEIGHT_BLOCKED_RESOURCE_TYPES:
                route.abort()
            else:
                route.continue_()
        except Exception as exc:  # noqa: BLE001
            logger.debug(
                "Ignoring sync lightweight route error resource_type=%s: %s",
                resource_type,
                exc,
            )

    route_fn("**/*", _handle_route)
    return True


async def install_async_lightweight_routes(context_or_page: Any) -> bool:
    """Abort image/media/font subresources on an async Playwright context or page."""
    route_fn = getattr(context_or_page, "route", None)
    if not callable(route_fn):
        return False

    async def _handle_route(route: Any) -> None:
        resource_type = str(
            getattr(getattr(route, "request", None), "resource_type", "") or ""
        ).strip().lower()
        try:
            if resource_type in LIGHTWEIGHT_BLOCKED_RESOURCE_TYPES:
                await route.abort()
            else:
                await route.continue_()
        except Exception as exc:  # noqa: BLE001
            logger.debug(
                "Ignoring async lightweight route error resource_type=%s: %s",
                resource_type,
                exc,
            )

    await route_fn("**/*", _handle_route)
    return True
