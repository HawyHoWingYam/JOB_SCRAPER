"""Exact pinned Zhipu SDK with controlled synchronous HTTP; no live model calls."""

import asyncio
import json
from importlib.metadata import version
from threading import Event, get_ident

import httpx
import pytest

from app.ai import llm_client


@pytest.fixture()
def sdk(monkeypatch):
    zhipuai = pytest.importorskip("zhipuai")
    assert version("zhipuai") == "2.1.5.20250825", "Use repository-pinned SDK for integration evidence"
    real_client = zhipuai.ZhipuAI
    clients, creation_threads = [], []

    def install(handler, before_create=None):
        def create(**kwargs):
            creation_threads.append(get_ident())
            if before_create:
                before_create()
            client = real_client(**kwargs, http_client=httpx.Client(transport=httpx.MockTransport(handler)),
                                 max_retries=0)
            clients.append(client)
            return client

        monkeypatch.setattr(zhipuai, "ZhipuAI", create)
        return clients, creation_threads

    try:
        yield install
    finally:
        for client in clients:
            client.close()


def response(text="OK", status=200):
    body = ({"id": "owned", "model": "glm-4-flash", "created": 1, "object": "chat.completion",
             "choices": [{"index": 0, "finish_reason": "stop",
                          "message": {"content": text, "role": "assistant"}}]}
            if status == 200 else {"error": {"code": str(status), "message": "Owned SDK failure"}})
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
    client = llm_client.ZhipuClient("owned-key")
    pending = asyncio.create_task(getattr(client, entry)("Owned prompt"))
    try:
        assert await asyncio.to_thread(entered.wait, 1)
        assert not expired.is_set(), "Synchronous Zhipu HTTP blocked loop until expiry"
        assert threads == [threads[0]] and threads[0] != loop_thread
        assert creation_threads == [creation_threads[0]] and creation_threads[0] != loop_thread
        assert not pending.done()
    finally:
        release.set()
        result = await pending
    assert result == ({"status": "ok"} if entry == "generate_json" else "OK")
    assert len(requests) == 1
    expected = "Owned prompt" + ("\n\nRespond with valid JSON only, no markdown." if entry == "generate_json" else "")
    assert requests[0]["messages"] == [{"role": "user", "content": expected}]
    assert requests[0]["model"] == "glm-4-flash"


@pytest.mark.asyncio
async def test_lazy_sdk_initialization_wait_is_dispatched(sdk):
    entered, release, expired = Event(), Event(), Event()
    calls = []

    def initialize():
        entered.set()
        if not release.wait(0.6):
            expired.set()

    sdk(lambda request: calls.append(request) or response(), initialize)
    pending = asyncio.create_task(llm_client.ZhipuClient("owned-key").generate("Owned prompt"))
    try:
        assert await asyncio.to_thread(entered.wait, 1)
        assert not expired.is_set() and not pending.done() and calls == []
    finally:
        release.set()
        assert await pending == "OK"
    assert len(calls) == 1


@pytest.mark.asyncio
async def test_shared_client_serializes_sync_requests_and_initializes_once(sdk, monkeypatch):
    entered, second_entered, release = Event(), Event(), Event()
    calls = []

    def send(request):
        calls.append(request)
        if len(calls) == 1:
            entered.set()
            assert release.wait(2)
        return response()

    clients, _threads = sdk(send)
    client = llm_client.ZhipuClient("owned-key")
    original_get = client._get_client
    entries = []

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
    client = llm_client.ZhipuClient("owned-key")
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
        if json.loads(request.content)["messages"][0]["content"] == "First":
            entered.set()
            assert release.wait(2)
        return response()

    sdk(send)
    pending = asyncio.create_task(llm_client.ZhipuClient("owned-key").generate("First"))
    try:
        assert await asyncio.to_thread(entered.wait, 1)
        assert await asyncio.wait_for(llm_client.ZhipuClient("owned-key").generate("Other"), 1) == "OK"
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
        await llm_client.ZhipuClient("owned-key").generate("Owned prompt")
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
    client = llm_client.ZhipuClient("owned-key")
    attempt_finished = Event()
    original_attempt = client._create_completion

    def observed_attempt(*args):
        try:
            return original_attempt(*args)
        finally:
            attempt_finished.set()

    monkeypatch.setattr(client, "_create_completion", observed_attempt)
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
        await llm_client.ZhipuClient("owned-key").generate_json("Owned prompt")


@pytest.mark.asyncio
async def test_sdk_initialization_failure_is_not_retried(sdk):
    attempts, calls = [], []

    def initialize():
        attempts.append(get_ident())
        raise ValueError("Owned initialization failure")

    sdk(lambda request: calls.append(request) or response(), initialize)
    with pytest.raises(ValueError, match="Owned initialization failure"):
        await llm_client.ZhipuClient("owned-key").generate("Owned prompt")
    assert len(attempts) == 1 and attempts[0] != get_ident()
    assert calls == []


@pytest.mark.asyncio
@pytest.mark.parametrize("kwargs", [{"web_search": True}, {"image_base64": "owned-image"}])
async def test_unsupported_capability_does_not_initialize_or_call_sdk(sdk, kwargs):
    calls = []
    clients, creation_threads = sdk(lambda request: calls.append(request) or response())
    with pytest.raises(llm_client.LLMCapabilityError):
        await llm_client.ZhipuClient("owned-key").generate("Owned prompt", **kwargs)
    assert calls == clients == creation_threads == []
