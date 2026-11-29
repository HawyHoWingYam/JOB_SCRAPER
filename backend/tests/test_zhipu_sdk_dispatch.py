"""Zhipu GLM routing through LiteLLM OpenAI-compatible gateway (zero zhipuai SDK)."""

from __future__ import annotations

import asyncio
import inspect
import sys
from types import SimpleNamespace

import pytest

from app.ai import gateway, llm_client


def _completion_response(text: str = "OK") -> dict:
    return {
        "id": "zhipu-litellm",
        "model": "glm-4-flash",
        "choices": [
            {
                "index": 0,
                "finish_reason": "stop",
                "message": {"role": "assistant", "content": text},
            }
        ],
    }


def _status_error(status: int, message: str = "Upstream failure") -> RuntimeError:
    err = RuntimeError(message)
    err.status_code = status  # type: ignore[attr-defined]
    return err


def test_zhipu_gateway_has_zero_zhipuai_sdk_import():
    gateway_src = inspect.getsource(gateway)
    facade_src = inspect.getsource(llm_client)
    assert "zhipuai" not in gateway_src
    assert "zhipuai" not in facade_src
    assert "zhipuai" not in sys.modules


@pytest.mark.asyncio
@pytest.mark.parametrize("entry", ["generate", "generate_json"])
async def test_zhipu_routes_via_litellm_openai_compatible_endpoint(monkeypatch, entry):
    calls: list[dict] = []

    async def fake_acompletion(**kwargs):
        calls.append(kwargs)
        await asyncio.sleep(0)
        return _completion_response('{"status":"ok"}' if entry == "generate_json" else "OK")

    monkeypatch.setattr(
        gateway, "_import_litellm", lambda: SimpleNamespace(acompletion=fake_acompletion)
    )
    # Explicitly poison zhipuai in sys.modules to prove zero SDK import attempt.
    monkeypatch.setitem(sys.modules, "zhipuai", None)

    client = llm_client.ZhipuClient("owned-key")
    result = await getattr(client, entry)("Owned prompt")

    assert result == ({"status": "ok"} if entry == "generate_json" else "OK")
    assert len(calls) == 1
    assert calls[0]["model"] == "openai/glm-4-flash"
    assert calls[0]["api_base"] == gateway.ZHIPU_OPENAI_BASE_URL
    assert calls[0]["api_key"] == "owned-key"
    expected_prompt = "Owned prompt" + (
        "\n\nRespond with valid JSON only, no markdown." if entry == "generate_json" else ""
    )
    assert calls[0]["messages"] == [{"role": "user", "content": expected_prompt}]


@pytest.mark.asyncio
async def test_zhipu_distinct_clients_progress_independently(monkeypatch):
    entered = asyncio.Event()
    release = asyncio.Event()

    async def fake_acompletion(**kwargs):
        if kwargs["messages"][0]["content"] == "First":
            entered.set()
            await release.wait()
        return _completion_response("OK")

    monkeypatch.setattr(
        gateway, "_import_litellm", lambda: SimpleNamespace(acompletion=fake_acompletion)
    )

    pending = asyncio.create_task(llm_client.ZhipuClient("owned-key").generate("First"))
    try:
        await asyncio.wait_for(entered.wait(), 1)
        other = await asyncio.wait_for(
            llm_client.ZhipuClient("owned-key").generate("Other"), 1
        )
        assert other == "OK"
        assert not pending.done()
    finally:
        release.set()
        assert await pending == "OK"


@pytest.mark.asyncio
@pytest.mark.parametrize("status,attempts", [(503, 4), (400, 1)])
async def test_zhipu_errors_keep_existing_retry_policy(monkeypatch, status, attempts):
    calls: list[dict] = []
    delays: list[float] = []

    async def fake_acompletion(**kwargs):
        calls.append(kwargs)
        raise _status_error(status)

    async def backoff(delay: float):
        delays.append(delay)

    monkeypatch.setattr(
        gateway, "_import_litellm", lambda: SimpleNamespace(acompletion=fake_acompletion)
    )
    monkeypatch.setattr(llm_client.asyncio, "sleep", backoff)

    with pytest.raises(llm_client.LLMUpstreamError) as raised:
        await llm_client.ZhipuClient("owned-key").generate("Owned prompt")

    assert len(calls) == attempts
    assert delays == (list(llm_client.RETRY_DELAYS_SECONDS) if status == 503 else [])
    assert raised.value.status_code == status
    assert raised.value.retryable is (status == 503)


@pytest.mark.asyncio
async def test_zhipu_cancelled_wait_does_not_retry(monkeypatch):
    entered = asyncio.Event()
    calls: list[dict] = []

    async def fake_acompletion(**kwargs):
        calls.append(kwargs)
        entered.set()
        await asyncio.Future()

    monkeypatch.setattr(
        gateway, "_import_litellm", lambda: SimpleNamespace(acompletion=fake_acompletion)
    )

    pending = asyncio.create_task(llm_client.ZhipuClient("owned-key").generate("Owned prompt"))
    await asyncio.wait_for(entered.wait(), 1)
    pending.cancel()
    with pytest.raises(asyncio.CancelledError):
        await pending
    assert len(calls) == 1


@pytest.mark.asyncio
async def test_zhipu_json_validation_keeps_ordinary_error(monkeypatch):
    async def fake_acompletion(**_kwargs):
        return _completion_response("not-json")

    monkeypatch.setattr(
        gateway, "_import_litellm", lambda: SimpleNamespace(acompletion=fake_acompletion)
    )

    with pytest.raises(llm_client.LLMResponseFormatError):
        await llm_client.ZhipuClient("owned-key").generate_json("Owned prompt")


@pytest.mark.asyncio
@pytest.mark.parametrize("kwargs", [{"web_search": True}, {"image_base64": "ZmFrZQ=="}])
async def test_unsupported_capability_does_not_call_litellm(monkeypatch, kwargs):
    calls: list[dict] = []

    async def fake_acompletion(**kw):
        calls.append(kw)
        return _completion_response("OK")

    monkeypatch.setattr(
        gateway, "_import_litellm", lambda: SimpleNamespace(acompletion=fake_acompletion)
    )

    with pytest.raises(llm_client.LLMCapabilityError):
        await llm_client.ZhipuClient("owned-key").generate("Owned prompt", **kwargs)
    assert calls == []
