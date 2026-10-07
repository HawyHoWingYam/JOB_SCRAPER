# Design

Server owns one10000-row constant shared by search response export_max_rows and
export validators, structured error details {max_rows,total} and successful
X-Export-Row-Count. Count comes from rows actually serialized, not a separate
pre-count. Revalidate materialized lexical rows after initial bounded count so
concurrent growth cannot produce more than cap. Retrieval service/client carry
CSV body+actual count through existing internal/public proxy; flatten only known
FastAPI detail envelope at export proxy, preserving code/message/details. Keep
normal ranked1000 bounds and empty-query lexical fallback.

Blob-only client remains compatible. Add apiFetchBlobResponse using the same
private deadline/cancellation/error loop and returning {blob,headers}. Browser
reads strict nonnegative safe count, with unknown-metadata status containing no
invented count; fixed governed filename retained. Expose only public CSV count
header alongside existing CORS policies; no origin/auth/permission change.

Browser stores server search cap and rank result limit with successful result.
Known oversized list count disables export and shows count/cap with Open export
filters action; this opens/focuses filters without altering draft/edit/scope or
query. Stale-count server422 stores structured limit feedback and disables blind
same-scope export until a new successful result read. Failed search keeps current
rejection/context; successful page/apply read reevaluates it. Preparing status is
indeterminate. Success says CSV prepared; download requested, with actual header
count only if available. New result request cancels/clears status synchronously;
draft/facet changes preserve status/flight. No disk-save/snapshot claims.

Rollout only backend-api/retrieval-api/frontend-ui if their files change. Current
embedding-worker image supplies isolated offline canary, copied running cache,
owned *_test DBs and exact UUID stream keys. No shared corpus mutation.
