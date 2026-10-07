# Design

A small Manual command recovery owner stores a versioned submitted command in
sessionStorage, scoped by API URL and HTTP method (PATCH URL includes Job ID).
Persist the exact normalized wire payload, key and existing Company display name
before dispatch; derive restored form values from that payload. Storage read/write
errors block dispatch instead of losing recoverability. Invalid records remain
visible as a recovery error and never crash or silently replace a prior command.

ManualJobForm restores pending commands on mount and presents explicit Retry
previous save. Lock all editable fields while a command is unconfirmed; replay
its original payload including an already approved duplicate_confirmation. Never
automatically submit on mount or retry a mutation inside the transport.

Use existing apiFetchJson for the request/body deadline and AbortController owner.
Guard synchronously against duplicate submissions and suppress aborted/obsolete
callbacks. Unmount aborts transport but leaves the submitted command. Validate the
successful acknowledgement before compare-and-clear. Network, timeout, unreadable
body, 5xx, HTTP 408 and idempotency conflict keep recovery. Definitive 4xx rejection
clears recovery; duplicate review remains explicit and keeps the logical command
key while confirmation is added. Changed rejected facts receive a fresh key.

The server receipt transaction and replay behavior remain unchanged. Test-only
state inspection reuses the existing guarded real PG/Redis/ML smoke application.
Playwright route.fetch sends the actual mutation and waits for its committed
response, then route.abort drops it for the browser. Reload/remount and UI replay
must return the identical Job and preserve Company/receipt/outbox counts.
