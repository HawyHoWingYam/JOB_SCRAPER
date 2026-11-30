"""Await owned work before cancellation can release its resource owner."""

import asyncio

from starlette.concurrency import run_in_threadpool


async def await_owned(task):
    """Propagate cancellation only after a referenced task/future finishes."""
    try:
        return await asyncio.shield(task)
    except asyncio.CancelledError:
        while not task.done():
            try:
                await asyncio.shield(task)
            except asyncio.CancelledError:
                continue
            except Exception:
                break
        if not task.cancelled():
            task.exception()
        raise


async def run_sync_step(operation, *args, **kwargs):
    """Dispatch one complete sync phase and drain it before owner teardown."""
    worker = asyncio.create_task(run_in_threadpool(operation, *args, **kwargs))
    return await await_owned(worker)
