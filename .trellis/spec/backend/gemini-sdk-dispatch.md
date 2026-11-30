# Gemini synchronous SDK request dispatch

## 1. Scope / Trigger

Apply when changing `GeminiClient.generate` / `generate_json`. The pinned
google-genai1.66.0 `client.models.generate_content` is synchronous; its distinct
`client.aio.models` interface is async. Returning from a synchronous operation and
then checking isawaitable cannot prevent that operation from blocking the loop.
This contract preserves the existing sync SDK API through framework dispatch.

## 2. Signatures

```text
GeminiClient(api_key, model="gemini-2.5-flash")
await GeminiClient.generate(prompt, **kwargs) -> str
await GeminiClient.generate_json(prompt, **kwargs) -> dict
GeminiClient._get_client() -> google.genai.Client
GeminiClient._generate_content(client, prompt) -> GenerateContentResponse
await _call_with_retry(provider_name, operation, retry_delays=RETRY_DELAYS_SECONDS)
```

No API payload, SDK version, model, provider readiness or credential policy changes.
Settings/current runtime and publication follow [AI enrichment](./ai-enrichment-runs.md).

## 3. Contracts

- Await existing `run_in_threadpool(self._get_client)` for lazy SDK creation.
  Initialization remains outside the retry helper; its failure is not newly retried
  or wrapped as a request failure.
- The Gemini request operation returns `run_in_threadpool(self._generate_content,
  client, prompt)`. Existing `_call_with_retry` awaits it, applies the same transient
  classification, bounded backoff/attempts and `LLMUpstreamError` wrapping.
- One per-GeminiClient `RLock` protects lazy initialization and each complete sync
  SDK request. Shared-client calls serialize in workers; independent client
  instances can progress. The loop never directly acquires this lock. Do not add
  a global request lock or change native async custom/Anthropic operations.
- Preserve prompt/model arguments, SDK response.text and existing strict JSON
  extraction. Unsupported image/search flags retain their existing rejection.
- Cancellation while awaiting a worker propagates without another attempt or
  publication. Running sync HTTP may finish; cancellation does not terminate it.
  No new timeout, SDK-internal retry, network or Stop policy is established.
- Framework threads are finite. Waiting shared-client calls consume worker
  capacity; no unlimited throughput/latency guarantee. No actual external model
  call is required for deterministic integration tests.

## 4. Validation & Error Matrix

| Condition | Required result |
| --- | --- |
| Lazy creation / SDK HTTP held | Async work/ping completes before release/expiry; worker differs from loop |
| generate / generate_json success | Original text / validated JSON, exact SDK request model/prompt |
| Shared client overlap | One SDK instance and serialized synchronous requests |
| Two calls overlap held lazy initialization | Exactly one SDK construction; both later complete |
| Different clients overlap | Unheld client progresses while other request remains held |
| SDK503 | Existing four outer attempts and .5/1/2-second backoff when internal SDK retries are controlled |
| SDK400 | One outer attempt; ordinary nonretryable upstream error |
| Initialization failure | Same error, one initialization, zero requests |
| Cancellation during SDK wait | CancelledError, no retry/late returned result; owned worker cleanup awaited |
| Invalid JSON | Existing LLMResponseFormatError |
| Enrichment SDK400 | No summary or Related snapshot publication |

## 5. Good / Base / Bad Cases

- Good: real SDK serialization/parsing with a held HTTP transport leaves Settings
  responsive, then publishes exact summary and Gemini model provenance.
- Base: ordinary request preserves the same SDK interface and result contract.
- Bad: call synchronous generate_content on an async loop, await its returned
  non-awaitable response, or change every retry operation to a worker and move
  native async transports off their owning loop.

## 6. Tests Required

- `test_gemini_sdk_dispatch.py` requires pinned google-genai1.66.0, controls only
  HTTP transport and lazy factory, verifies initialization/request thread, expiry,
  exact request payload, shared/distinct client ownership, outer retry/error,
  initialization failure, cancellation and JSON validation. Internal SDK attempts
  are set to1 only in the fixture to isolate existing outer retry authority.
- `test_settings_insight_runtime_lifecycle.py` uses actual guarded PostgreSQL,
  production GeminiClient and SDK. Explicit draft probe/save, hold insight HTTP,
  ping plus real Settings GET, release, actual summary/Related provenance or
  failure-without-publication. Production validation stays enabled.
- `geminiSDKWorkflow.spec.js` runs actual Settings test/save/refresh and default
  generation through SDK with controlled HTTP at1366/760/320 and100/200% text on
  development/production builds. Assert calls/threads/hold/no expiry, scoped
  Companies preservation, exact Job/public read/reload and explicit restoration.
  Retain original Settings, provider model switch, SQL and preparation workflows.
- Record exact SDK/dependency versions and source/wheel hashes. A lightweight env
  without the optional SDK must not be presented as integration proof. Use a
  task-owned environment, retain project dependency versions through explicit
  source paths, then clean only that environment after all owned processes stop.

## 7. Wrong vs Correct

```python
# Wrong: synchronous SDK request executes before the retry helper can await.
lambda: client.models.generate_content(model=self.model, contents=prompt)

# Correct: each request attempt is awaited through the existing framework pool.
lambda: run_in_threadpool(self._generate_content, client, prompt)
```

SDK references: [official Python SDK](https://github.com/googleapis/python-genai),
[pinned release](https://pypi.org/project/google-genai/1.66.0/). These support API
shape; held-request tests support application responsiveness, not live reliability.
