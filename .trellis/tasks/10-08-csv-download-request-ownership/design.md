# CSV request ownership design

The extra export GET belongs to Playwright's tracing observer in the existing
cross-URL canary relay. The Chromium adapter sees an empty POST response body and
falls back to `Network.loadNetworkResource`; that resource load reaches the API
as GET405. The page and ordinary CDP request events still show only one POST.
Removing the download action retains the GET; keeping tracing but forwarding with
fetch/fulfill removes it. Production download code and POST-only API are correct
for the observed flow and remain unchanged.

Reuse `e2e/liveCanaryRoutes.js` for the two existing cross-URL relays and the new
regression. Fetch the real owned API response with zero automatic retries, then
fulfill at the browser's original URL. Retain request method/body/headers and
actual response bytes/status/headers. Match only absolute HTTP `/api/` paths.

The private evidence API records export method/path/status and Manual method/
path/status/idempotency key in memory, without request bodies or DB mutations.
The new regression owns explicit tracing, flushes it before API-side counters,
verifies actual desktop/narrow CSV and exact sixteen-table read snapshots, and
checks real Manual success/422 rejection plus single receipts and unchanged
rejected state. Restore the intentionally editable seed before each test.

Keep existing full-flow trace retention unchanged. A forced archive-on-success
experiment hung during teardown after body assertions; explicit traced CSV ZIPs
are verified valid, and final original flows pass under retain-on-failure.
Do not count forced tracing timeouts/interruption as successful verification.

Use only parsed *_test databases, one UUID-prefixed real ML/Redis canary and an
owned offline model-cache copy for the original Manual flow. Preserve all twelve
production owners, shared jobsdb, original cache and unrelated task state.
