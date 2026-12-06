"""Shared Playwright runner for browser-backed generic Sources (ADR-0015, ADR-0016, ADR-0017)."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
import logging
from pathlib import Path
import re
import tempfile
from typing import Any, NoReturn

from app.config import settings
from app.manual_actions.live_browser_registry import get_live_browser_registry
from app.scraper.browser_launch import launch_persistent_context_with_fallback_async
from app.scraper.browser_lightweight import (
    install_async_lightweight_routes,
    should_enable_lightweight_page_mode,
)
from app.scraper.browser_worker_budget import GlobalBrowserWorkerBudgetCoordinator
from app.scraper.isolated_worker_pool import (
    IsolatedWorkerPoolCoordinator,
    derive_worker_profile_path,
)
from app.scraper.manual_action import (
    derive_source_browser_profile_path,
    resolve_manual_action_cdp_connect_host,
)
from app.sources.connectors.base import (
    DEFAULT_HTTP_HEADERS,
    SourceBlockedError,
    detect_waf_or_block,
)

logger = logging.getLogger(__name__)

_CLOSED_TARGET_MARKERS = (
    "target page, context or browser has been closed",
    "browser has been closed",
    "context or browser has been closed",
    "browser context is unavailable",
    "target closed",
    "connection closed",
    "session closed",
)


def is_target_closed_error(exc: BaseException) -> bool:
    """Return True if *exc* represents a closed Playwright page/context/CDP browser."""
    if type(exc).__name__ == "TargetClosedError":
        return True
    msg = str(exc or "").lower()
    return any(marker in msg for marker in _CLOSED_TARGET_MARKERS)


_is_target_closed_error = is_target_closed_error


def _page_is_closed(page: Any) -> bool:
    is_closed = getattr(page, "is_closed", None)
    if callable(is_closed):
        try:
            return bool(is_closed())
        except Exception:  # noqa: BLE001
            return True
    return False


@dataclass(frozen=True)
class BrowserFetchResult:
    html: str
    final_url: str
    status_code: int


class GenericBrowserSourceRunner:
    """Isolated Playwright browser worker adhering to Global Browser Worker Budget.

    Guarantees:
    - Acquires 1 elastic browser slot via `GlobalBrowserWorkerBudgetCoordinator.acquire_slot()`
      before launching Chromium, automatically heartbeating while active and releasing
      immediately on exit, `SourceBlockedError`, `CancelledError`, or error.
    - Isolates multi-worker profile directories via `derive_worker_profile_path()`.
    - Supports `reuse_open_browser` CDP attachment via `LiveBrowserRegistry` without
      closing the operator's verification window on exit.
    - Respects headless-only `Lightweight Page Mode` (ADR-0016).
    - Never attempts to bypass CAPTCHAs or Cloudflare Turnstile challenges.
    """

    def __init__(
        self,
        *,
        source_site: str,
        crawl_job_id: str | None = None,
        worker_index: int = 1,
        crawl_mode: str = "headless",
        lightweight_page_mode: bool = False,
        reuse_open_browser: bool = False,
        browser_profile_path: str | None = None,
        proxy_config: dict[str, str] | None = None,
        session_factory: Any = None,
        cancellation_token: Any | None = None,
        coordinator: IsolatedWorkerPoolCoordinator | None = None,
        navigation_timeout_ms: int = 30000,
    ) -> None:
        self.source_site = str(source_site).strip().lower()
        self.crawl_job_id = str(crawl_job_id or f"smoke-{self.source_site}")
        self.worker_index = max(1, int(worker_index))
        self.crawl_mode = "headed" if crawl_mode == "headed" else "headless"
        self.lightweight_page_mode = bool(lightweight_page_mode)
        self.reuse_open_browser = bool(reuse_open_browser)
        self.browser_profile_path = browser_profile_path
        self.proxy_config = proxy_config
        self.session_factory = session_factory
        self.cancellation_token = cancellation_token
        self.coordinator = coordinator
        self.navigation_timeout_ms = navigation_timeout_ms

        self._slot_cm: Any = None
        self._lease_id: str | None = None
        self._pw_ctx: Any = None
        self._playwright: Any = None
        self._cdp_browser: Any = None
        self._context: Any = None
        self._cdp_work_page: Any = None
        self._cdp_work_page_owned: bool = False
        self._attached_over_cdp: bool = False
        self._temp_dir: tempfile.TemporaryDirectory[str] | None = None

    async def __aenter__(self) -> GenericBrowserSourceRunner:
        if self.session_factory is not None:
            budget = GlobalBrowserWorkerBudgetCoordinator(
                session_factory=self.session_factory,
            )
            self._slot_cm = budget.acquire_slot(
                source_site=self.source_site,
                crawl_job_id=self.crawl_job_id,
                worker_index=self.worker_index,
                cancellation_token=self.cancellation_token,
                coordinator=self.coordinator,
            )
            self._lease_id = await self._slot_cm.__aenter__()

        try:
            from playwright.async_api import async_playwright

            self._pw_ctx = async_playwright()
            self._playwright = await self._pw_ctx.__aenter__()

            user_data_dir = self._resolve_profile_dir()

            if self.reuse_open_browser and user_data_dir:
                attached = await self._try_attach_live_cdp(user_data_dir)
                if attached:
                    return self
                raise SourceBlockedError(
                    f"No reusable {self.source_site} verified browser session is available "
                    "for this profile. Click Open Verification Browser again (keep it open) "
                    "or choose Fresh Profile.",
                    source_site=self.source_site,
                    classification="waf_challenge",
                )

            headless = self.crawl_mode != "headed"
            extra_launch_kwargs: dict[str, Any] = {
                "user_agent": DEFAULT_HTTP_HEADERS["User-Agent"],
                "locale": "en-HK",
                "viewport": {"width": 1366, "height": 900},
                "args": ["--disable-blink-features=AutomationControlled"],
            }
            if self.proxy_config:
                extra_launch_kwargs["proxy"] = self.proxy_config

            launch_result = await launch_persistent_context_with_fallback_async(
                self._playwright.chromium,
                user_data_dir=user_data_dir,
                browser_channel=(
                    settings.jobsdb_headed_browser_channel if not headless else None
                ),
                executable_path=None,
                headless=headless,
                extra_launch_kwargs=extra_launch_kwargs,
            )
            self._context = launch_result.context
            if should_enable_lightweight_page_mode(
                lightweight_page_mode=self.lightweight_page_mode,
                crawl_mode=self.crawl_mode,
                resume_strategy=(
                    "reuse_open_browser" if self.reuse_open_browser else None
                ),
            ):
                await install_async_lightweight_routes(self._context)
            return self
        except BaseException:
            await self.close()
            raise

    async def __aexit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        del exc_type, exc, tb
        await self.close()

    async def _try_attach_live_cdp(self, profile_path: str) -> bool:
        session = get_live_browser_registry().get(profile_path)
        debug_port = int(getattr(session, "debug_port", 0) or 0)
        if session is None or debug_port <= 0:
            logger.warning(
                "manual_action_attach_failure source=%s profile=%s reason=no_live_session",
                self.source_site,
                profile_path,
            )
            return False

        cdp_host = settings.manual_action_cdp_host or settings.manual_action_helper_host
        cdp_connect_host = resolve_manual_action_cdp_connect_host(cdp_host)
        cdp_url = f"http://{cdp_connect_host}:{debug_port}"
        logger.info(
            "manual_action_attach_attempt source=%s cdp_host=%s cdp_connect_host=%s debug_port=%s profile=%s",
            self.source_site,
            cdp_host,
            cdp_connect_host,
            debug_port,
            profile_path,
        )
        try:
            self._cdp_browser = await self._playwright.chromium.connect_over_cdp(
                cdp_url
            )
            contexts = list(getattr(self._cdp_browser, "contexts", ()) or ())
            self._context = (
                contexts[0] if contexts else await self._cdp_browser.new_context()
            )
            self._attached_over_cdp = True
            logger.info(
                "manual_action_attach_success source=%s cdp_url=%s pages=%d",
                self.source_site,
                cdp_url,
                len(list(getattr(self._context, "pages", ()) or ())),
            )
            return True
        except Exception as exc:  # noqa: BLE001
            logger.warning(
                "manual_action_attach_failure source=%s cdp_url=%s profile=%s error=%s",
                self.source_site,
                cdp_url,
                profile_path,
                exc,
            )
            return False

    def _resolve_profile_dir(self) -> str:
        if self.browser_profile_path:
            isolated = derive_worker_profile_path(
                self.browser_profile_path, self.worker_index
            )
            Path(isolated).mkdir(parents=True, exist_ok=True)
            return isolated
        if (
            self.crawl_mode == "headed" or self.reuse_open_browser
        ) and settings.jobsdb_headed_browser_user_data_dir:
            derived = derive_source_browser_profile_path(
                self.source_site,
                settings.jobsdb_headed_browser_user_data_dir,
            )
            if derived:
                isolated = derive_worker_profile_path(derived, self.worker_index)
                Path(isolated).mkdir(parents=True, exist_ok=True)
                return isolated
        self._temp_dir = tempfile.TemporaryDirectory(
            prefix=f"jobscraper-{self.source_site}-w{self.worker_index}-"
        )
        return self._temp_dir.name

    @staticmethod
    def _urls_match_for_reuse(target_url: str, existing_url: str) -> bool:
        from urllib.parse import urlsplit

        t = urlsplit(str(target_url or "").strip())
        e = urlsplit(str(existing_url or "").strip())
        if not t.netloc or t.netloc.lower() != e.netloc.lower():
            return False
        t_path = t.path.rstrip("/").lower()
        e_path = e.path.rstrip("/").lower()
        if t_path == e_path and t.query == e.query:
            return True
        # Handle canonical redirects like /accounting-and-finance/jobs.html -> /expertise/accounting-and-finance/jobs.html
        return bool(t_path and not t.query and e_path.endswith(t_path))

    def _raise_cdp_closed_block(self, url: str, exc: BaseException) -> NoReturn:
        self._cdp_work_page = None
        self._cdp_work_page_owned = False
        raise SourceBlockedError(
            f"{self.source_site} verification browser window was closed or disconnected. "
            "Click Open Verification Browser again (keep it open) and resume this crawl.",
            source_site=self.source_site,
            classification="waf_challenge",
            blocked_url=url,
            evidence={"reason": "browser_target_closed", "error_type": type(exc).__name__},
        ) from exc

    async def _read_and_validate_page(
        self,
        page: Any,
        *,
        url: str,
        status_code: int,
        wait_selector: str | None,
        wait_ms: int,
        selector_timeout_ms: int = 8000,
    ) -> BrowserFetchResult:
        if wait_selector:
            try:
                await page.wait_for_selector(wait_selector, timeout=selector_timeout_ms)
            except Exception as exc:  # noqa: BLE001
                if _is_target_closed_error(exc):
                    raise
        elif wait_ms > 0:
            await asyncio.sleep(wait_ms / 1000.0)

        html = await page.content()
        final_url = page.url or url
        blocked = detect_waf_or_block(
            source_site=self.source_site,
            status_code=status_code,
            url=final_url,
            body=html,
        )
        if blocked is not None:
            raise blocked
        return BrowserFetchResult(
            html=html,
            final_url=final_url,
            status_code=status_code,
        )

    async def _get_or_create_cdp_work_page(self, url: str) -> Any:
        if self._cdp_work_page is not None and _page_is_closed(self._cdp_work_page):
            self._cdp_work_page = None
            self._cdp_work_page_owned = False
        if self._cdp_work_page is None:
            try:
                self._cdp_work_page = await self._context.new_page()
                self._cdp_work_page_owned = True
            except Exception as exc:  # noqa: BLE001
                if _is_target_closed_error(exc):
                    self._raise_cdp_closed_block(url, exc)
                raise
        return self._cdp_work_page

    async def fetch_page(
        self,
        url: str,
        *,
        wait_selector: str | None = None,
        wait_ms: int = 1200,
    ) -> BrowserFetchResult:
        if self._context is None:
            raise RuntimeError("GenericBrowserSourceRunner must be entered via async with")

        # When attached to the operator's verified browser over CDP, prefer reading an
        # already-verified open tab on the exact target URL so we don't trigger a fresh
        # WAF re-challenge or disturb the user's open window.
        if self._attached_over_cdp:
            try:
                pages = list(getattr(self._context, "pages", ()) or ())
            except Exception as exc:  # noqa: BLE001
                if _is_target_closed_error(exc):
                    self._raise_cdp_closed_block(url, exc)
                pages = []

            for existing_page in pages:
                if not self._urls_match_for_reuse(url, getattr(existing_page, "url", "")):
                    continue
                try:
                    result = await self._read_and_validate_page(
                        existing_page,
                        url=url,
                        status_code=200,
                        wait_selector=wait_selector,
                        wait_ms=0,
                        selector_timeout_ms=4000,
                    )
                    if result.html.strip():
                        return result
                except SourceBlockedError:
                    raise
                except Exception as exc:  # noqa: BLE001
                    if _is_target_closed_error(exc):
                        is_connected_fn = getattr(self._cdp_browser, "is_connected", None)
                        browser_disconnected = callable(is_connected_fn) and not is_connected_fn()
                        if browser_disconnected or not list(getattr(self._context, "pages", ()) or ()):
                            self._raise_cdp_closed_block(url, exc)

            page = await self._get_or_create_cdp_work_page(url)
            try:
                response = await page.goto(
                    url,
                    wait_until="domcontentloaded",
                    timeout=self.navigation_timeout_ms,
                )
                status_code = response.status if response is not None else 200
                return await self._read_and_validate_page(
                    page,
                    url=url,
                    status_code=status_code,
                    wait_selector=wait_selector,
                    wait_ms=wait_ms,
                )
            except SourceBlockedError:
                raise
            except Exception as exc:  # noqa: BLE001
                if _is_target_closed_error(exc):
                    self._raise_cdp_closed_block(url, exc)
                raise

        try:
            page = await self._context.new_page()
        except Exception as exc:  # noqa: BLE001
            if self.reuse_open_browser and _is_target_closed_error(exc):
                self._raise_cdp_closed_block(url, exc)
            raise
        try:
            response = await page.goto(
                url,
                wait_until="domcontentloaded",
                timeout=self.navigation_timeout_ms,
            )
            status_code = response.status if response is not None else 200
            return await self._read_and_validate_page(
                page,
                url=url,
                status_code=status_code,
                wait_selector=wait_selector,
                wait_ms=wait_ms,
            )
        except SourceBlockedError:
            raise
        except Exception as exc:  # noqa: BLE001
            if self.reuse_open_browser and _is_target_closed_error(exc):
                self._raise_cdp_closed_block(url, exc)
            raise
        finally:
            try:
                await page.close()
            except Exception:  # noqa: BLE001
                pass

    async def click_pagination_item(
        self,
        *,
        base_url: str,
        item_selectors: tuple[str, ...],
        target_page: int,
        wait_selector: str | None = None,
        wait_ms: int = 1200,
    ) -> BrowserFetchResult | None:
        """Click a JS/client-side pagination control in-place and return updated HTML."""
        if self._context is None:
            raise RuntimeError("GenericBrowserSourceRunner must be entered via async with")

        owned_temp_page = False
        if self._attached_over_cdp:
            page = await self._get_or_create_cdp_work_page(base_url)
        else:
            page = await self._context.new_page()
            owned_temp_page = True

        try:
            current_url = str(getattr(page, "url", "") or "").strip()
            base_prefix = base_url.split("#", 1)[0].split("?", 1)[0].rstrip("/").lower()
            if not current_url or current_url == "about:blank" or base_prefix not in current_url.lower():
                await page.goto(
                    base_url,
                    wait_until="domcontentloaded",
                    timeout=self.navigation_timeout_ms,
                )
                if wait_selector:
                    try:
                        await page.wait_for_selector(wait_selector, timeout=8000)
                    except Exception as exc:  # noqa: BLE001
                        if _is_target_closed_error(exc):
                            raise

            clicked = False
            exact_text_re = re.compile(rf"^\s*{int(target_page)}\s*$")
            for selector in item_selectors:
                locator = page.locator(selector)
                numbered = locator.filter(has_text=exact_text_re)
                if await numbered.count() > 0:
                    await numbered.first.click(timeout=5000)
                    clicked = True
                    break
                if "next" in selector.lower() and await locator.count() > 0:
                    await locator.first.click(timeout=5000)
                    clicked = True
                    break

            if not clicked:
                return None

            if wait_ms > 0:
                await asyncio.sleep(wait_ms / 1000.0)
            return await self._read_and_validate_page(
                page,
                url=base_url,
                status_code=200,
                wait_selector=wait_selector,
                wait_ms=0,
                selector_timeout_ms=6000,
            )
        except SourceBlockedError:
            raise
        except Exception as exc:  # noqa: BLE001
            if (self.reuse_open_browser or self._attached_over_cdp) and _is_target_closed_error(exc):
                self._raise_cdp_closed_block(base_url, exc)
            raise
        finally:
            if owned_temp_page:
                try:
                    await page.close()
                except Exception:  # noqa: BLE001
                    pass

    async def close(self) -> None:
        if self._cdp_work_page is not None:
            if self._attached_over_cdp and self._cdp_work_page_owned and self._context is not None:
                try:
                    pages = list(getattr(self._context, "pages", ()) or ())
                    if any(p is not self._cdp_work_page for p in pages):
                        await self._cdp_work_page.close()
                except Exception:  # noqa: BLE001
                    pass
            self._cdp_work_page = None
            self._cdp_work_page_owned = False
        if self._context is not None:
            if not self._attached_over_cdp:
                try:
                    await self._context.close()
                except Exception:  # noqa: BLE001
                    pass
            self._context = None
        if self._cdp_browser is not None:
            if not self._attached_over_cdp:
                try:
                    await self._cdp_browser.close()
                except Exception:  # noqa: BLE001
                    pass
            self._cdp_browser = None
        self._attached_over_cdp = False
        if self._pw_ctx is not None:
            try:
                await self._pw_ctx.__aexit__(None, None, None)
            except Exception:  # noqa: BLE001
                pass
            self._pw_ctx = None
            self._playwright = None
        if self._temp_dir is not None:
            try:
                self._temp_dir.cleanup()
            except Exception:  # noqa: BLE001
                pass
            self._temp_dir = None
        if self._slot_cm is not None:
            try:
                await self._slot_cm.__aexit__(None, None, None)
            except Exception:  # noqa: BLE001
                logger.debug("Failed releasing browser worker slot for %s", self.source_site)
            self._slot_cm = None
            self._lease_id = None
