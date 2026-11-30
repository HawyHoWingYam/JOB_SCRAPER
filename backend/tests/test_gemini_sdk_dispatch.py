"""Exact pinned Gemini SDK with controlled synchronous HTTP; no live model calls."""

import asyncio
import json
from importlib.metadata import version
from threading import Event, get_ident
from types import SimpleNamespace

import httpx
import pytest

from app.ai import llm_client


@pytest.fixture()
def sdk(monkeypatch):
    genai = pytest.importorskip("google.genai")
    assert version("google-genai") == "1.66.0", "Use repository-pinned SDK for integration evidence"
    from google.genai import types

    clients, creation_threads = [], []

    def install(handler, before_create=None):
        def create(**kwargs):
            creation_threads.append(get_ident())
            if before_create:
                before_create()
            client = genai.Client(**kwargs, http_options=types.HttpOptions(
                client_args={"transport": httpx.MockTransport(handler)},
                retry_options=types.HttpRetryOptions(attempts=1),
            ))
            clients.append(client)
            return client

        monkeypatch.setattr(llm_client, "_import_google_genai", lambda: SimpleNamespace(Client=create))
        return clients, creation_threads

    try:
        yield install
    finally:
        for client in clients:
            client.close()


def response(text="OK", status=200):
    body = ({"candidates": [{"content": {"parts": [{"text": text}], "role": "model"}}]}
            if status == 200 else {"error": {"code": status, "message": "Owned SDK failure"}})
    return httpx.Response(status, json=body)


@pytest.mark.asyncio
@pytest.mark.parametrize("entry", ["generate", "generate_json"])
async def test_actual_sdk_http_wait_does_not_block_loop(sdk, entry):
    entered, release, expired = Event(), Event(), Event()
    loop_thread = get_ident()
    requests, threads = [], []

    def send(request):
        requests.append(json.loads(request.content))
        threads.append(get_ident())
        entered.set()
        if not release.wait(0.6):
            expired.set()
        return response('{"status":"ok"}' if entry == "generate_json" else "OK")

    _clients, creation_threads = sdk(send)
    client = llm_client.GeminiClient("owned-key", "owned-model")
    pending = asyncio.create_task(getattr(client, entry)("Owned prompt"))
    try:
        assert await asyncio.to_thread(entered.wait, 1)
        assert not expired.is_set(), "Synchronous Gemini HTTP blocked loop until expiry"
        assert threads == [threads[0]] and threads[0] != loop_thread
        assert creation_threads == [creation_threads[0]] and creation_threads[0] != loop_thread
        assert not pending.done()
    finally:
        release.set()
        result = await pending
    assert result == ({"status": "ok"} if entry == "generate_json" else "OK")
    assert len(requests) == 1
    expected = "Owned prompt" + ("\n\nRespond with valid JSON only, no markdown." if entry == "generate_json" else "")
    assert requests[0]["contents"] == [{"parts": [{"text": expected}], "role": "user"}]


@pytest.mark.asyncio
async def test_lazy_sdk_initialization_wait_is_dispatched(sdk):
    entered, release, expired = Event(), Event(), Event()
    calls = []

    def initialize():
        entered.set()
        if not release.wait(0.6):
            expired.set()

    sdk(lambda request: calls.append(request) or response(), initialize)
    pending = asyncio.create_task(llm_client.GeminiClient("owned-key").generate("Owned prompt"))
    try:
        assert await asyncio.to_thread(entered.wait, 1)
        assert not expired.is_set() and not pending.done() and calls == []
    finally:
        release.set()
        assert await pending == "OK"
    assert len(calls) == 1


@pytest.mark.asyncio
async def test_shared_client_serializes_sync_requests_and_initializes_once(sdk):
    entered, release = Event(), Event()
    calls = []

    def send(request):
        calls.append(request)
        if len(calls) == 1:
            entered.set()
            assert release.wait(2)
        return response()

    clients, _threads = sdk(send)
    client = llm_client.GeminiClient("owned-key")
    first = asyncio.create_task(client.generate("First"))
    second = None
    try:
        assert await asyncio.to_thread(entered.wait, 1)
        second = asyncio.create_task(client.generate("Second"))
        # Dispatch a worker marker after the second operation has had a turn.
        await asyncio.to_thread(lambda: None)
        assert len(clients) == len(calls) == 1 and not first.done() and not second.done()
    finally:
        release.set()
        assert await first == "OK"
        if second is not None:
            assert await second == "OK"
    assert len(clients) == 1 and len(calls) == 2


@pytest.mark.asyncio
async def test_overlapping_lazy_initialization_creates_one_sdk_client(sdk, monkeypatch):
    entered, second_entered, release = Event(), Event(), Event()
    requests, entries = [], []

    def initialize():
        entered.set()
        assert release.wait(2)

    clients, creation_threads = sdk(lambda request: requests.append(request) or response(), initialize)
    client = llm_client.GeminiClient("owned-key")
    original_get = client._get_client

    def observed_get():
        entries.append(get_ident())
        if len(entries) == 2:
            second_entered.set()
        return original_get()

    monkeypatch.setattr(client, "_get_client", observed_get)
    first = asyncio.create_task(client.generate("First"))
    second = None
    try:
        assert await asyncio.to_thread(entered.wait, 1)
        second = asyncio.create_task(client.generate("Second"))
        assert await asyncio.to_thread(second_entered.wait, 1)
        assert len(creation_threads) == 1 and clients == [] and requests == []
        assert not first.done() and not second.done()
    finally:
        release.set()
        assert await first == "OK"
        if second is not None:
            assert await second == "OK"
    assert len(clients) == 1 and len(requests) == 2


@pytest.mark.asyncio
async def test_distinct_clients_progress_independently(sdk):
    entered, release = Event(), Event()

    def send(request):
        if "held-model" in str(request.url):
            entered.set()
            assert release.wait(2)
        return response()

    sdk(send)
    pending = asyncio.create_task(llm_client.GeminiClient("owned-key", "held-model").generate("First"))
    try:
        assert await asyncio.to_thread(entered.wait, 1)
        assert await asyncio.wait_for(llm_client.GeminiClient("owned-key", "other-model").generate("Other"), 1) == "OK"
        assert not pending.done()
    finally:
        release.set()
        assert await pending == "OK"


@pytest.mark.asyncio
@pytest.mark.parametrize("status,attempts", [(503, 4), (400, 1)])
async def test_sdk_errors_keep_existing_retry_policy(sdk, monkeypatch, status, attempts):
    calls, delays = [], []

    def send(request):
        calls.append(request)
        return response(status=status)

    async def backoff(delay):
        delays.append(delay)

    sdk(send)
    monkeypatch.setattr(llm_client.asyncio, "sleep", backoff)
    with pytest.raises(llm_client.LLMUpstreamError) as raised:
        await llm_client.GeminiClient("owned-key").generate("Owned prompt")
    assert len(calls) == attempts
    assert delays == (list(llm_client.RETRY_DELAYS_SECONDS) if status == 503 else [])
    assert raised.value.status_code == status
    assert raised.value.retryable is (status == 503)


@pytest.mark.asyncio
async def test_cancelled_sdk_wait_does_not_retry_or_return_late_result(sdk, monkeypatch):
    entered, release, finished = Event(), Event(), Event()
    calls = []

    def send(request):
        calls.append(request)
        entered.set()
        try:
            assert release.wait(2)
            return response(status=503)
        finally:
            finished.set()

    sdk(send)
    client = llm_client.GeminiClient("owned-key")
    attempt_finished = Event()
    original_attempt = client._generate_content

    def observed_attempt(*args):
        try:
            return original_attempt(*args)
        finally:
            attempt_finished.set()

    monkeypatch.setattr(client, "_generate_content", observed_attempt)
    pending = asyncio.create_task(client.generate("Owned prompt"))
    try:
        assert await asyncio.to_thread(entered.wait, 1)
        pending.cancel()
        with pytest.raises(asyncio.CancelledError):
            await pending
    finally:
        release.set()
        assert await asyncio.to_thread(finished.wait, 1)
        assert await asyncio.to_thread(attempt_finished.wait, 1)
    assert len(calls) == 1


@pytest.mark.asyncio
async def test_sdk_json_validation_keeps_ordinary_error(sdk):
    sdk(lambda _request: response("not-json"))
    with pytest.raises(llm_client.LLMResponseFormatError):
        await llm_client.GeminiClient("owned-key").generate_json("Owned prompt")


@pytest.mark.asyncio
async def test_sdk_initialization_failure_is_not_retried(sdk):
    attempts, calls = [], []

    def initialize():
        attempts.append(get_ident())
        raise ValueError("Owned initialization failure")

    sdk(lambda request: calls.append(request) or response(), initialize)
    with pytest.raises(ValueError, match="Owned initialization failure"):
        await llm_client.GeminiClient("owned-key").generate("Owned prompt")
    assert len(attempts) == 1 and attempts[0] != get_ident()
    assert calls == []
