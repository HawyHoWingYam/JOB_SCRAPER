# Design

History, selected run details and selected run items remain independent reads
using the shared bounded JSON client. Each selected read state carries its scope,
data, loading and error. Render only exact current scope; same-scope pending/error retains data, different scope starts unavailable. Caller
controllers abort replacements; signal checks suppress late settlements.

Keep existing Refresh history refreshing all three as before. Add isolated item
retry and selected inspection retry revisions; these perform GET reads only.
Stale/pending run details keep readable values while disabling their mutation
controls with a reason. Public response arrays and matching run identity must be
available before accepting data; do not interpret malformed reads as empty.

Page size remains50 and API still returns the full selected outcome. Clamp the
page on successful result commit, derive a valid shown page for batched renders,
and reset new scope to1. No server endpoint/storage migration.

Replace fixed selected interval with an idle-only5-second timeout. Visibility,
selected live status and all read loading states own timer cleanup; after settled
read/recovery a next timeout is scheduled. This prevents overlap/starvation.

Scope CSS to AI console/history/inspection: wrap native outcome labels/selects, constrain
intrinsic width and keep readable content and actions within panel width. Measured strict320px200% main overflow also comes from the title word, metric
columns and a1fr panel track minimum. Preserve enlarged text with wrapping, zero
track/panel minima, bounded padding and metric values below labels on narrow
screens. Use existing tokens; do not hide overflow or shrink enlarged text.

Rollback is reverting the frontend/task/spec work commit. Shared DB/runtime and
backend remain unchanged; any owned contract DB is guarded `_test` and dropped
after zero connections. Root owns edits/decisions/final verification; scout
request rejected at thread limit, no independent review claim.
