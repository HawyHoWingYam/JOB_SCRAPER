"""Cancellation drains sequential request-owned worker use, including errors."""

import asyncio
from threading import Event, get_ident

import pytest

from app.api.settings import _run_probe_db_step


@pytest.mark.asyncio
@pytest.mark.parametrize("fail", [False, True])
async def test_repeated_cancel_drains_worker_and_preserves_cancellation(fail):
    entered, release, finished = Event(), Event(), Event()
    threads = []

    def operation():
        threads.append(get_ident())
        entered.set()
        try:
            assert release.wait(2)
            if fail:
                raise ValueError("Owned worker failure")
            return "owned-result"
        finally:
            finished.set()

    pending = asyncio.create_task(_run_probe_db_step(operation))
    try:
        assert await asyncio.to_thread(entered.wait, 1)
        pending.cancel()
        await asyncio.sleep(0)
        pending.cancel()
        await asyncio.sleep(0)
        assert not pending.done() and not finished.is_set()
        assert threads == [threads[0]] and threads[0] != get_ident()
    finally:
        release.set()
        with pytest.raises(asyncio.CancelledError):
            await pending
    assert finished.is_set()


@pytest.mark.asyncio
async def test_ordinary_worker_result_and_error_are_not_wrapped():
    assert await _run_probe_db_step(lambda value: value, "owned") == "owned"

    def fail():
        raise ValueError("Owned failure")

    with pytest.raises(ValueError, match="Owned failure"):
        await _run_probe_db_step(fail)
