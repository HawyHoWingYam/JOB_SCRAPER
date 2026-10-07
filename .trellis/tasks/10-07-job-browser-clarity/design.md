# Design

Data ownership stays in JobBrowser: separate draft layer/mode and committed
scope/mode, successful commit boundary, independent facets, controller generations,
page recovery and applied export. Rendering changes are evaluated as three layouts:
A compact editor + inline filter disclosure + full-width list;
B compact editor + persistent filter sidebar + list;
C result-first list + side editor containing search and filters.
Existing components/tokens/public reads supply realistic content. Prototype UI
and switcher are captured outside the delivery branch. Root records a verdict
before rewriting the selected production presentation and meaningful tests.

Filter disclosure will be explicit rather than a general Advanced gate. The
current spec's blanket visible-column requirement will be amended only if the
measured prototype supports an equally discoverable responsive alternative.
No unsupported filter values or broadened text predicates are introduced.

## Prototype verdict

Captured primary source: branch `codex/prototype-job-browser-clarity`, commit
`f04be908`. A compact editor/disclosure/full-width list wins under root's standing
user authority. B still places a long filter panel before narrow results; C puts
narrow search after the full result list. A refined first-card y494.2 at1366×768
and562.2 at760×900, versus521.3/1828.2 baseline. Production adds the necessary
Description-only/mode guidance and always-visible range/facet errors omitted by
prototype. Real corpus22,772; these are layout measurements, not user research.
Prototype runner: `cd frontend && VITE_PROXY_TARGET=http://127.0.0.1:8000 npm run dev -- --port 5187`
on that branch, existing `/?variant=A#jobs` (B/C available). The delivery branch
has no prototype renderer, variant URLs or switcher.

Production uses a controlled Filters button with expansion/target semantics and
retained hidden draft controls. Filter errors/count refresh stay outside hidden
content. A layer edit opens filters and focuses Description; Enter guidance
reflects edit vs replace. Reset filters preserves text/edit identity; Discard
resets criteria and draft mode to committed mode without a request. Mode-only
changes participate in unapplied feedback. Result toolbar owns committed mode/
scope/count/page/export; remove duplicate state pills and summary card. Visible
mode labels Keyword/Meaning/Combined retain API lexical/semantic/hybrid codes.


Independent Spec review found the recommendation2.2 unavailable-mode explanation
was missing. Root verified the actual capability seam and added adjacent loading,
known runtime reason and read-only retry; it uses an8-second cancellable capability
read. This rechecks retrieval configuration availability, not service health. Retain
committed mode and draft through loading, unavailable responses and read failures.
Unverified selected modes cannot be applied by button or Enter; recovery never
rewrites user criteria. Configured URL availability requires deployment
configuration and a recheck; the capability endpoint is not a health probe.
