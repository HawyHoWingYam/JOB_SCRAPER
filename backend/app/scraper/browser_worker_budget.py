"""Hard elastic Global Browser Worker Budget coordinator (ADR-0016)."""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
import logging
import threading
from typing import Any, AsyncIterator, Callable
from uuid import uuid4

from sqlalchemy import text
from sqlalchemy.exc import OperationalError, ProgrammingError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models.browser_worker_slot_lease import BrowserWorkerSlotLease
from app.scraper.isolated_worker_pool import (
    IsolatedWorkerPoolCoordinator,
    WorkerPoolStopped,
)
from app.services.scraper_pacing_settings_service import (
    ScraperPacingSettingsService,
    is_browser_backed_source,
)

logger = logging.getLogger(__name__)

DEFAULT_SLOT_LEASE_TTL_SECONDS = 180.0
DEFAULT_SLOT_HEARTBEAT_INTERVAL_SECONDS = 30.0
DEFAULT_QUEUE_POLL_INTERVAL_SECONDS = 0.25
BROWSER_WORKER_BUDGET_ADVISORY_LOCK_KEY = 73501601

_SQLITE_FALLBACK_LOCK = threading.Lock()


def _utc_now_naive() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def should_consume_browser_budget(source_site: str | None) -> bool:
    """Return True for browser-backed Sources; HTTP-only Sources (e.g. linkedin) bypass."""
    return is_browser_backed_source(source_site)


def _is_missing_lease_table_error(exc: Exception) -> bool:
    message = str(exc or "").lower()
    return (
        "browser_worker_slot_leases" in message
        and ("no such table" in message or "does not exist" in message or "undefinedtable" in message)
    )


class GlobalBrowserWorkerBudgetCoordinator:
    """Enforce hard elastic 1-slot-per-browser-worker budget across all Sources.

    Backed by PostgreSQL atomic leases (`browser_worker_slot_leases`) serialized
    via `pg_advisory_xact_lock` on PostgreSQL (or a process lock on SQLite).
    Every browser-backed Isolated Crawl Worker (including `reuse_open_browser`)
    acquires `1` slot elastically, refreshes its lease heartbeat while running,
    and releases immediately on completion, `manual_action_required`, cancellation,
    Stop-All, or error. Crashed workers auto-expire via `expires_at`.
    """

    def __init__(
        self,
        *,
        session_factory: Callable[[], Session] = SessionLocal,
        lease_ttl_seconds: float = DEFAULT_SLOT_LEASE_TTL_SECONDS,
        heartbeat_interval_seconds: float = DEFAULT_SLOT_HEARTBEAT_INTERVAL_SECONDS,
        poll_interval_seconds: float = DEFAULT_QUEUE_POLL_INTERVAL_SECONDS,
        clock: Callable[[], datetime] = _utc_now_naive,
    ) -> None:
        self._session_factory = session_factory
        self._lease_ttl_seconds = max(float(lease_ttl_seconds), 5.0)
        self._heartbeat_interval_seconds = max(float(heartbeat_interval_seconds), 0.5)
        self._poll_interval_seconds = max(float(poll_interval_seconds), 0.02)
        self._clock = clock
        self._is_postgresql: bool | None = None

    def _detect_is_postgresql(self) -> bool:
        if self._is_postgresql is not None:
            return self._is_postgresql
        kw = getattr(self._session_factory, "kw", None)
        if isinstance(kw, dict) and kw.get("bind") is not None:
            dialect_name = getattr(getattr(kw["bind"], "dialect", None), "name", "")
            self._is_postgresql = dialect_name == "postgresql"
            return self._is_postgresql
        db = self._session_factory()
        try:
            dialect_name = getattr(getattr(db.get_bind(), "dialect", None), "name", "")
            self._is_postgresql = dialect_name == "postgresql"
            return self._is_postgresql
        finally:
            db.close()

    def _acquire_db_lock(self, db: Session) -> bool:
        """Acquire transaction-scoped advisory lock on PostgreSQL; returns True if PG."""
        bind = db.get_bind()
        dialect_name = getattr(getattr(bind, "dialect", None), "name", "")
        if dialect_name == "postgresql":
            db.execute(
                text("SELECT pg_advisory_xact_lock(:key)"),
                {"key": BROWSER_WORKER_BUDGET_ADVISORY_LOCK_KEY},
            )
            return True
        return False

    def _try_acquire_or_enqueue_sync(
        self,
        *,
        lease_id: str,
        crawl_job_id: str,
        source_site: str,
        worker_index: int,
    ) -> tuple[bool, int, int, bool]:
        """Atomically reap stale leases and claim 1 active slot or register queued.

        Returns ``(acquired, active_count, budget, table_available)``.
        """
        now = self._clock()
        expires_at = now + timedelta(seconds=self._lease_ttl_seconds)

        def _execute_in_session() -> tuple[bool, int, int, bool]:
            db = self._session_factory()
            try:
                self._acquire_db_lock(db)
                db.query(BrowserWorkerSlotLease).filter(
                    BrowserWorkerSlotLease.expires_at <= now
                ).delete(synchronize_session=False)

                budget = ScraperPacingSettingsService(db).get_global_browser_worker_budget()
                active_count = int(
                    db.query(BrowserWorkerSlotLease)
                    .filter(
                        BrowserWorkerSlotLease.status == "active",
                        BrowserWorkerSlotLease.expires_at > now,
                        BrowserWorkerSlotLease.lease_id != lease_id,
                    )
                    .count()
                )
                existing = (
                    db.query(BrowserWorkerSlotLease)
                    .filter(BrowserWorkerSlotLease.lease_id == lease_id)
                    .one_or_none()
                )
                if active_count < budget:
                    if existing is None:
                        db.add(
                            BrowserWorkerSlotLease(
                                lease_id=lease_id,
                                crawl_job_id=crawl_job_id[:64],
                                source_site=source_site,
                                worker_index=max(1, int(worker_index)),
                                status="active",
                                acquired_at=now,
                                heartbeat_at=now,
                                expires_at=expires_at,
                            )
                        )
                    else:
                        existing.status = "active"
                        existing.heartbeat_at = now
                        existing.expires_at = expires_at
                    db.commit()
                    return True, active_count + 1, budget, True

                if existing is None:
                    db.add(
                        BrowserWorkerSlotLease(
                            lease_id=lease_id,
                            crawl_job_id=crawl_job_id[:64],
                            source_site=source_site,
                            worker_index=max(1, int(worker_index)),
                            status="queued",
                            acquired_at=now,
                            heartbeat_at=now,
                            expires_at=expires_at,
                        )
                    )
                else:
                    existing.status = "queued"
                    existing.heartbeat_at = now
                    existing.expires_at = expires_at
                db.commit()
                return False, active_count, budget, True
            except (OperationalError, ProgrammingError) as exc:
                db.rollback()
                if _is_missing_lease_table_error(exc):
                    logger.debug(
                        "BrowserWorkerSlotLease table unavailable; skipping budget gate"
                    )
                    return True, 0, 0, False
                raise
            except Exception:
                db.rollback()
                raise
            finally:
                db.close()

        if not self._detect_is_postgresql():
            with _SQLITE_FALLBACK_LOCK:
                return _execute_in_session()
        return _execute_in_session()

    def _heartbeat_sync(self, lease_id: str) -> bool:
        now = self._clock()
        expires_at = now + timedelta(seconds=self._lease_ttl_seconds)
        db = self._session_factory()
        try:
            updated = (
                db.query(BrowserWorkerSlotLease)
                .filter(BrowserWorkerSlotLease.lease_id == lease_id)
                .update(
                    {
                        BrowserWorkerSlotLease.heartbeat_at: now,
                        BrowserWorkerSlotLease.expires_at: expires_at,
                    },
                    synchronize_session=False,
                )
            )
            db.commit()
            return bool(updated)
        except SQLAlchemyError as exc:
            db.rollback()
            logger.debug("Browser budget heartbeat failed lease=%s: %s", lease_id, exc)
            return False
        finally:
            db.close()

    def _release_sync(self, lease_id: str) -> None:
        def _delete_in_session() -> None:
            db = self._session_factory()
            try:
                self._acquire_db_lock(db)
                db.query(BrowserWorkerSlotLease).filter(
                    BrowserWorkerSlotLease.lease_id == lease_id
                ).delete(synchronize_session=False)
                db.commit()
            except SQLAlchemyError as exc:
                db.rollback()
                if not _is_missing_lease_table_error(exc):
                    logger.warning(
                        "Browser budget slot release failed lease=%s error_type=%s",
                        lease_id,
                        type(exc).__name__,
                    )
            finally:
                db.close()

        if not self._detect_is_postgresql():
            with _SQLITE_FALLBACK_LOCK:
                _delete_in_session()
            return
        _delete_in_session()

    def release_all_for_crawl_job_sync(self, crawl_job_id: str | None) -> int:
        normalized = str(crawl_job_id or "").strip()[:64]
        if not normalized:
            return 0

        def _delete_all_in_session() -> int:
            db = self._session_factory()
            try:
                self._acquire_db_lock(db)
                deleted = (
                    db.query(BrowserWorkerSlotLease)
                    .filter(BrowserWorkerSlotLease.crawl_job_id == normalized)
                    .delete(synchronize_session=False)
                )
                db.commit()
                return int(deleted or 0)
            except SQLAlchemyError:
                db.rollback()
                return 0
            finally:
                db.close()

        if not self._detect_is_postgresql():
            with _SQLITE_FALLBACK_LOCK:
                return _delete_all_in_session()
        return _delete_all_in_session()

    def snapshot_sync(self) -> dict[str, int]:
        db = self._session_factory()
        try:
            now = self._clock()
            try:
                with db.begin_nested():
                    db.query(BrowserWorkerSlotLease).filter(
                        BrowserWorkerSlotLease.expires_at <= now
                    ).delete(synchronize_session=False)
                db.commit()
            except SQLAlchemyError:
                db.rollback()
            return ScraperPacingSettingsService(db).get_browser_worker_budget_snapshot(
                now=now
            )
        finally:
            db.close()

    async def _sleep_interruptibly(
        self,
        *,
        seconds: float,
        cancellation_token: Any | None = None,
        coordinator: IsolatedWorkerPoolCoordinator | None = None,
        stop_waiting_if: Callable[[], bool] | None = None,
    ) -> None:
        if cancellation_token is not None and hasattr(
            cancellation_token, "raise_if_cancelled"
        ):
            cancellation_token.raise_if_cancelled()
        if coordinator is not None and coordinator.should_stop():
            raise WorkerPoolStopped()
        if stop_waiting_if is not None and stop_waiting_if():
            raise WorkerPoolStopped()
        if coordinator is not None:
            try:
                await asyncio.wait_for(
                    coordinator.stop_event.wait(),
                    timeout=max(float(seconds), 0.01),
                )
            except asyncio.TimeoutError:
                pass
            if coordinator.should_stop():
                raise WorkerPoolStopped()
        else:
            await asyncio.sleep(max(float(seconds), 0.01))
        if cancellation_token is not None and hasattr(
            cancellation_token, "raise_if_cancelled"
        ):
            cancellation_token.raise_if_cancelled()
        if stop_waiting_if is not None and stop_waiting_if():
            raise WorkerPoolStopped()

    @asynccontextmanager
    async def acquire_slot(
        self,
        *,
        source_site: str,
        crawl_job_id: str | None,
        worker_index: int = 1,
        cancellation_token: Any | None = None,
        coordinator: IsolatedWorkerPoolCoordinator | None = None,
        stop_waiting_if: Callable[[], bool] | None = None,
    ) -> AsyncIterator[str | None]:
        """Acquire 1 elastic browser slot; release immediately on exit, pause, or cancel."""
        normalized_source = str(source_site or "").strip().lower()
        if not should_consume_browser_budget(normalized_source):
            yield None
            return

        job_key = (str(crawl_job_id or "standalone").strip() or "standalone")[:64]
        lease_id = f"{job_key[:32]}:w{int(worker_index)}:{uuid4().hex[:12]}"
        lease_may_exist = False
        in_flight_acquire: asyncio.Task[tuple[bool, int, int, bool]] | None = None
        heartbeat_task: asyncio.Task[None] | None = None
        logged_queued = False

        try:
            while True:
                if cancellation_token is not None and hasattr(
                    cancellation_token, "raise_if_cancelled"
                ):
                    cancellation_token.raise_if_cancelled()
                if coordinator is not None and coordinator.should_stop():
                    raise WorkerPoolStopped()
                if stop_waiting_if is not None and stop_waiting_if():
                    raise WorkerPoolStopped()

                lease_may_exist = True
                in_flight_acquire = asyncio.create_task(
                    asyncio.to_thread(
                        self._try_acquire_or_enqueue_sync,
                        lease_id=lease_id,
                        crawl_job_id=job_key,
                        source_site=normalized_source,
                        worker_index=int(worker_index),
                    )
                )
                acquired, active_count, budget, table_available = await asyncio.shield(
                    in_flight_acquire
                )
                in_flight_acquire = None
                if not table_available:
                    lease_may_exist = False
                    yield None
                    return
                if acquired:
                    # If this worker waited in the queue and work was already drained
                    # (or the pool stopped) while waiting, release immediately without
                    # launching an idle browser.
                    if (coordinator is not None and coordinator.should_stop()) or (
                        logged_queued
                        and stop_waiting_if is not None
                        and stop_waiting_if()
                    ):
                        raise WorkerPoolStopped()
                    logger.info(
                        "Browser worker budget slot acquired source=%s crawl_job_id=%s worker_index=%s active=%s/%s",
                        normalized_source,
                        job_key,
                        worker_index,
                        active_count,
                        budget,
                    )
                    break

                if not logged_queued:
                    logged_queued = True
                    logger.info(
                        "Browser worker queued waiting for global budget source=%s crawl_job_id=%s worker_index=%s active=%s/%s",
                        normalized_source,
                        job_key,
                        worker_index,
                        active_count,
                        budget,
                    )
                await self._sleep_interruptibly(
                    seconds=self._poll_interval_seconds,
                    cancellation_token=cancellation_token,
                    coordinator=coordinator,
                    stop_waiting_if=stop_waiting_if,
                )

            stop_heartbeat = asyncio.Event()

            async def _heartbeat_loop() -> None:
                while not stop_heartbeat.is_set():
                    try:
                        await asyncio.wait_for(
                            stop_heartbeat.wait(),
                            timeout=self._heartbeat_interval_seconds,
                        )
                        return
                    except asyncio.TimeoutError:
                        ok = await asyncio.to_thread(self._heartbeat_sync, lease_id)
                        if not ok:
                            logger.warning(
                                "Browser worker budget lease heartbeat lost source=%s crawl_job_id=%s lease_id=%s",
                                normalized_source,
                                job_key,
                                lease_id,
                            )

            heartbeat_task = asyncio.create_task(_heartbeat_loop())
            try:
                yield lease_id
            finally:
                stop_heartbeat.set()
                heartbeat_task.cancel()
                try:
                    await heartbeat_task
                except asyncio.CancelledError:
                    pass
        finally:
            if heartbeat_task is not None and not heartbeat_task.done():
                heartbeat_task.cancel()
                try:
                    await heartbeat_task
                except asyncio.CancelledError:
                    pass
            # If cancelled while an acquire DB call was in flight on a worker thread,
            # wait for it to finish committing before deleting the lease row so a late
            # commit cannot recreate an orphaned active/queued lease.
            if in_flight_acquire is not None:
                try:
                    await asyncio.shield(in_flight_acquire)
                except BaseException:
                    pass
            if lease_may_exist:
                try:
                    await asyncio.shield(asyncio.to_thread(self._release_sync, lease_id))
                except BaseException:
                    # Final synchronous fallback when the event loop is shutting down
                    # or a follow-up cancellation interrupts the shielded thread call.
                    self._release_sync(lease_id)
                logger.info(
                    "Browser worker budget slot released source=%s crawl_job_id=%s worker_index=%s lease_id=%s",
                    normalized_source,
                    job_key,
                    worker_index,
                    lease_id,
                )


_DEFAULT_COORDINATOR: GlobalBrowserWorkerBudgetCoordinator | None = None


def get_browser_worker_budget_coordinator() -> GlobalBrowserWorkerBudgetCoordinator:
    global _DEFAULT_COORDINATOR
    if _DEFAULT_COORDINATOR is None:
        _DEFAULT_COORDINATOR = GlobalBrowserWorkerBudgetCoordinator()
    return _DEFAULT_COORDINATOR
