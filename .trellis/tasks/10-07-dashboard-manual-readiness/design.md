# Design

Dashboard adds an independently rendered Manual readiness region sourced solely
from AI overview, outside the conditional stats panel. A local AI telemetry
alert/retry/timestamp governs all its retained metrics. Null or absent Manual
fields render unavailable, never zero. Existing global Refresh and generation
ownership remain unchanged. Reuse the two-column card layout and stack narrowly.

The Dashboard repair action sends `{sourceSite: "manual"}` via App's existing
callback. Shared route serialization adds `source_site`; supported source codes
are normalized by one utility also used by query/session normalization. Browser
hydrates source plus Skills into the existing normalized root layer and only
serializes representable single-layer scopes. No new search API, query predicate,
manual mutation, persisted schema or enrichment trigger is introduced.

Existing Manual AI canary gains stats reads and an explicitly requested test-only
Source fixture, keeping its default race test population unchanged. A fresh owned
DB supplies each browser invocation. Actual Manual creation/PATCH/overview/search/
preview/run/detail persistence and Redis worker execute normally; only external
provider extraction is controlled. Test controls never ship in production routes.
Root owns code, rollout and cleanup. Read-only scouts review fixed baseline diff.

Updated recommendation1.1 clarifies pending vs execution. Existing aggregate
counts remain unchanged; name the pending share and candidates, require preview
before explicit runs, and call ineligible retained Jobs ineligible. Do not claim
that pending candidates are staged scheduled work. Section19 remains a separate
Browser audit under the parent program.
