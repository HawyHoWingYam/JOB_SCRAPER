# Design

Keep the existing persisted filter state and metadata as separate authorities:
state owns explicit scope; hierarchy owns current choice labels/availability.
Add one Selected filters summary above the selectors, grouped by the three array
fields. Render all retained values, using current option labels or exact raw IDs;
Manual Entry keeps its user-facing label even if absent. Show Not in current
choices only after successful metadata load, not during loading/error. The summary
remains visible while search hides options and while Manual-only controls hide.
Its label lookup uses the complete current hierarchy independently of selector
cascades, so retained cross-Origin/parent combinations still have known labels.
Selectors filter the same normalized choices by Origin/parent as before.

A summary removal performs one functional state update filtering the exact value
from one field and clears allPendingAcknowledged. It intentionally leaves every
other predicate untouched, including descendants: removing a parent condition may
retain a still-explicit child condition. Existing selector cascades keep their
current authored-selection behavior; no automatic reconciliation on hydration or
metadata is introduced. Existing preview signatures/caller cancellation prevent
obsolete counts from enabling launch. Storage key/payload/API validation unchanged.

Follow existing removable-selection chip affordances but keep the AI summary
within its owner: FilterSelectorCard combines collapsible selection controls,
while this summary is always visible and explains temporary pending availability.
Use short grouped lists, accessible field-specific Remove buttons and wrapping
styles at narrow widths. No new cross-page selection abstraction is required.

Reuse Source AI canary for full flow. Persist jobsdb scope plus absent qualified
classifications; public preview is zero. Remove only exact unavailable conditions,
preview one and launch actual worker. Reload after completion: jobsdb is absent
from options but retained/removable and preview remains explicitly zero. Unknown
Origin rejection and mixed selections are covered at frontend HTTP/component seam.

Rollout restarts source-mounted frontend only; API/worker code and schema unchanged.
Rollback is the prior frontend code, with existing v1 persisted selections intact.
