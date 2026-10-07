# Design

The hook owns authoritative run and item presentation. One persistent panel displays every non-active run. Command errors remain separate from run/item read errors. Reusable current-run discovery uses bounded requests and controller/run identity guards. Manual refresh reuses existing single-flight by-ID polling and a revision retries item reads. Failed same-run reads retain known outcomes; successful reads replace them. New run identity clears old maps and read errors synchronously. Saved description content takes precedence over attempt activity/error text; detail renders failure separately.

Backend/retry contracts remain unchanged. The isolated PostgreSQL smoke app supplies production routes/services with deterministic Company LLM responses. Browser delivery failures test GET recovery without persisted-state mutation.
