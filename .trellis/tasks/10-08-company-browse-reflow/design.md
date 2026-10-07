# Design

CompaniesPage.css owns the measured page/card/control sizing; CompanyDetailModal
removes its duplicated header location line. Use adaptive grid minima, min-width0,
wrapped filter/option/card/pagination groups and viewport-bounded padding/native
field spacing. Preserve semantic native labels/inputs/buttons and existing token
font sizes; do not hide overflow, truncate action names or shrink enlarged text.
Scope pagination overrides under .companies-page because the shared component
also serves Browser/AI surfaces. No state/helper/API/schema changes.

Use public shared8000 GETs through the loaded frontend's existing backend-api:8000
proxy for real query/status/page/detail/return. Compare explicit read-only Company/
run/item/runtime-setting row digests. Reuse actual guarded Company smoke PG/API/
services with deterministic LLM, existing generation/retry/partial tests, and
loaded read recovery. Owned fixture location values may be seeded directly into
its guarded test DB; no production editing capability is implied.

Actual original workflows run through owned Vite proxy8012 (their page.request
relative paths need that original owner); loaded tests relay only browser requests
at their original URL to the owned API, while direct requests use explicit owned
URLs. Keep controlled read503 separate from actual persisted outcomes. No external
provider/model/cache/Redis writes. Restart only frontend; compare local/container/
served CSS/JS and retain other11 owners. Root owns decisions/edits/final review.
