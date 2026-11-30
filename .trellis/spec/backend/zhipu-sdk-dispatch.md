# Zhipu SDK compatibility and synchronous dispatch

## 1. Scope / Trigger

Use when changing ZhipuClient or backend's Zhipu dependency. Legacy zhipuai1.0.7
exports model_api and cannot supply the existing ZhipuAI import. The declared
v4 release2.1.5.20250825 exports ZhipuAI and synchronous chat.completions.create.
Check the actual wheel/API and full requirements resolution before changing pins.

## 2. Signatures

```text
ZhipuClient(api_key), model="glm-4-flash"
await generate(prompt, **kwargs) -> str
await generate_json(prompt, **kwargs) -> dict
_get_client() -> zhipuai.ZhipuAI
_create_completion(client, prompt) -> SDK Completion
POST /api/settings/ai/test {scope, profile: {llm_provider:"zhipu", zhipu_api_key}}
PUT /api/settings/ai {llm_provider:"zhipu", zhipu_api_key}
```

Company fields retain their existing company_ prefix. No Zhipu model field is
added; runtime provenance must describe the fixed actual glm-4-flash model.

## 3. Contracts

- Await framework run_in_threadpool for lazy initialization and each synchronous
  completion attempt. One per-client RLock covers complete initialization/request
  use in workers; independent clients progress without a global lock.
- Lazy initialization remains outside _call_with_retry. Request classification,
  three backoffs/four outer attempts, LLMUpstreamError, prompt/messages/content
  extraction and JSON validation retain their existing owners.
- Unsupported image/web-search flags fail before initialization/HTTP. The SDK's
  other capabilities do not expand this application's provider policy.
- Production SDK retry/timeouts/auth/network defaults are not overridden by this
  dispatch. Deterministic tests set max_retries=0 only in injected SDK constructors
  to isolate existing application retry authority.
- Cancellation prevents further awaits/retries/publication, but cannot terminate
  already-running synchronous HTTP. Test owners release/join workers before closing
  SDK clients. Framework thread capacity is finite; shared-client requests serialize.
- Settings draft testing does not save; saved fingerprint gates execution, and
  generation-local runtime determines publication provenance. Jobs/Companies stay
  independent. No schema/security/shared deployment changes are part of this seam.

## 4. Validation & Error Matrix

| Condition | Result |
| --- | --- |
| Exact legacy wheel import | Missing ZhipuAI reproduced; never used as compatible SDK |
| Actual lazy initialization/HTTP held | Async loop/ping/Settings GET progress before release/expiry |
| Concurrent shared client | One SDK instance and serialized sync requests |
| Different clients | Unheld request progresses independently |
| Controlled SDK503/400 | Four/one outer attempts, original backoff and status/retryable |
| Initialization failure | One construction, ordinary error, no HTTP/retry |
| Cancellation | CancelledError, released/completed worker, no retry/late result |
| Invalid JSON | LLMResponseFormatError |
| Image/web-search requested | LLMCapabilityError, zero SDK construction/requests |
| Enrichment SDK400 | No summary/Related snapshot publication |

## 5. Good / Base / Bad Cases

Good: explicit Zhipu Test/Save, held SDK HTTP with usable saved-status Refresh,
then actual summary and glm-4-flash provenance persist and survive public reads.
Base: ordinary text/JSON use unchanged SDK request and application contracts.
Bad: declare legacy SDK while importing modern class, or synchronously invoke
completion and only afterwards check whether the returned value is awaitable.

## 6. Tests Required

test_zhipu_sdk_dispatch.py uses exact pinned SDK, controlled HTTP and real parsing
for thread/expiry, messages/model, lazy/shared/distinct clients, failure/backoff,
JSON/cancellation/capabilities. test_settings_insight_runtime_lifecycle.py retains
Gemini cases and adds actual Zhipu SDK to guarded PostgreSQL Test/Save/generation:
hold, ping/Settings GET, then success provenance or failure without publication.

zhipuSDKWorkflow.spec.js verifies actual Settings Test/Save/Refresh/reload, held
SDK default generation, exact public Job summary/provenance and independent
Companies at six layouts per development/production build. Explicitly restore
the original tested custom profile for adjacent Gemini/runtime/SQL workflows.
Actual SDK transport is controlled; no live reliability/blanket AT/OS-zoom claim.

Use project Python3.12 and an owned SDK env; check actual source paths and versions,
including declared pydantic2.12.5/httpx0.28.1. System Python3.14 is incompatible with
the pinned SQLAlchemy in this test setup. Dependency resolution is evidence of
installability, not proof that every optional backend dependency was exercised.

## 7. Wrong vs Correct

```python
# Wrong: runs sync HTTP on the async loop.
lambda: client.chat.completions.create(model=self.model, messages=messages)

# Correct: existing retry helper awaits the framework dispatch operation.
lambda: run_in_threadpool(self._create_completion, client, prompt)
```

Official sources: [v4 SDK](https://github.com/MetaGLM/zhipuai-sdk-python-v4),
[pinned release](https://pypi.org/project/zhipuai/2.1.5.20250825/).
