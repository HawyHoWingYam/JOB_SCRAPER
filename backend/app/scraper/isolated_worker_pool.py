"""Shared coordination and profile-isolation primitives for Isolated Crawl Workers (ADR-0015)."""

from __future__ import annotations

import asyncio
import random
import re
from typing import Any, Callable

from app.manual_actions.live_browser_registry import (
    LiveBrowserRegistry,
    get_live_browser_registry,
)
from app.scraper.manual_action import ManualActionRequiredError
from app.services.crawl_cancellation_token import CrawlCancellationRequested

MAX_ISOLATED_WORKERS = 10
WORKER_STARTUP_STAGGER_MIN_SECONDS = 1.5
WORKER_STARTUP_STAGGER_MAX_SECONDS = 3.0
_WORKER_SUFFIX_RE = re.compile(r"-w(?:[2-9]|10)$")


def strip_worker_profile_suffix(profile_path: str) -> str:
    cleaned = str(profile_path or "").strip().rstrip("/\\")
    if not cleaned:
        return ""
    return _WORKER_SUFFIX_RE.sub("", cleaned)


def clamp_worker_count(value: Any, *, default: int = 1) -> int:
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return default
    return max(1, min(parsed, MAX_ISOLATED_WORKERS))


def derive_worker_profile_path(base_profile_path: str, worker_index: int) -> str:
    """Return an isolated profile directory path for worker slot 1..N.

    Worker slot 1 uses ``base_profile_path`` directly for backward compatibility
    with single-worker sessions; worker slots 2..N use sibling ``-w<n>`` paths
    under the same parent directory so task ownership and cleanup remain intact.
    """
    cleaned = str(base_profile_path or "").strip().rstrip("/\\")
    if not cleaned:
        return ""
    if int(worker_index) <= 1:
        return cleaned
    return f"{cleaned}-w{int(worker_index)}"


def derive_worker_profile_paths(
    base_profile_path: str,
    worker_count: int,
) -> list[str]:
    count = clamp_worker_count(worker_count, default=1)
    cleaned = str(base_profile_path or "").strip().rstrip("/\\")
    if not cleaned:
        return []
    return [derive_worker_profile_path(cleaned, idx) for idx in range(1, count + 1)]


def derive_worker_task_id(
    crawl_job_id: str | None,
    worker_index: int,
) -> str | None:
    cleaned = str(crawl_job_id or "").strip()
    if not cleaned:
        return None
    if int(worker_index) <= 1:
        return cleaned
    return f"{cleaned}-w{int(worker_index)}"


def discover_reusable_worker_profiles(
    base_profile_path: str,
    *,
    requested_workers: int,
    registry: LiveBrowserRegistry | None = None,
) -> list[str]:
    """Return candidate worker profile paths that currently have a live CDP session."""
    candidates = derive_worker_profile_paths(base_profile_path, requested_workers)
    if not candidates:
        return []
    reg = registry or get_live_browser_registry()
    live_profiles: list[str] = []
    for profile_path in candidates:
        session = reg.get(profile_path)
        if (
            session is not None
            and str(getattr(session, "status", "")).lower() == "live"
            and int(getattr(session, "debug_port", 0) or 0) > 0
        ):
            live_profiles.append(profile_path)
    return live_profiles


def worker_startup_delay_seconds(
    worker_index: int,
    *,
    uniform_fn: Callable[[float, float], float] = random.uniform,
) -> float:
    idx = int(worker_index)
    if idx <= 1:
        return 0.0
    return sum(
        float(
            uniform_fn(
                WORKER_STARTUP_STAGGER_MIN_SECONDS,
                WORKER_STARTUP_STAGGER_MAX_SECONDS,
            )
        )
        for _ in range(idx - 1)
    )


class WorkerPoolStopped(CrawlCancellationRequested):
    """Internal control-flow signal when a sibling worker triggered Stop-All."""


class CoordinatorCancellationToken:
    """Wrap a CrawlCancellationToken so sleeps wake immediately on Stop-All."""

    def __init__(
        self,
        base_token: Any,
        coordinator: "IsolatedWorkerPoolCoordinator",
    ) -> None:
        self._base_token = base_token
        self._coordinator = coordinator
        self.cancellation_token = self

    def is_cancelled(self) -> bool:
        return bool(
            self._coordinator.should_stop()
            or (
                hasattr(self._base_token, "is_cancelled")
                and self._base_token.is_cancelled()
            )
        )

    def raise_if_cancelled(self) -> None:
        if hasattr(self._base_token, "raise_if_cancelled"):
            self._base_token.raise_if_cancelled()
        if self._coordinator.should_stop():
            raise WorkerPoolStopped()

    async def sleep(self, seconds: float) -> None:
        remaining = max(float(seconds), 0.0)
        while remaining > 0:
            self.raise_if_cancelled()
            step = min(remaining, 0.25)
            try:
                await asyncio.wait_for(
                    self._coordinator.stop_event.wait(),
                    timeout=step,
                )
                self.raise_if_cancelled()
            except asyncio.TimeoutError:
                remaining -= step
        self.raise_if_cancelled()


class IsolatedWorkerPoolCoordinator:
    """Coordinate immediate Stop-All braking across Isolated Crawl Workers."""

    def __init__(self) -> None:
        self.stop_event = asyncio.Event()
        self.first_manual_action: ManualActionRequiredError | None = None
        self.first_unexpected_error: BaseException | None = None
        self.cancelled: bool = False

    def should_stop(self) -> bool:
        return self.stop_event.is_set()

    def signal_manual_action(self, exc: ManualActionRequiredError) -> None:
        if self.first_manual_action is None:
            self.first_manual_action = exc
        self.stop_event.set()

    def signal_cancel(self) -> None:
        self.cancelled = True
        self.stop_event.set()

    def signal_error(self, exc: BaseException) -> None:
        if self.first_unexpected_error is None:
            self.first_unexpected_error = exc
        self.stop_event.set()

    async def wait_stagger(
        self,
        worker_index: int,
        *,
        cancellation_token: Any | None = None,
        sleep_fn: Callable[[float], Any] | None = None,
        uniform_fn: Callable[[float, float], float] = random.uniform,
    ) -> bool:
        """Sleep staggered startup delay in short chunks; return False if stopped."""
        if self.should_stop():
            return False
        delay = worker_startup_delay_seconds(worker_index, uniform_fn=uniform_fn)
        if delay <= 0:
            return not self.should_stop()
        if sleep_fn is not None:
            maybe = sleep_fn(delay)
            if asyncio.iscoroutine(maybe):
                await maybe
            return not self.should_stop()
        remaining = delay
        while remaining > 0 and not self.should_stop():
            if cancellation_token is not None:
                cancellation_token.raise_if_cancelled()
            step = min(remaining, 0.25)
            try:
                await asyncio.wait_for(self.stop_event.wait(), timeout=step)
                return False
            except asyncio.TimeoutError:
                remaining -= step
        return not self.should_stop()
