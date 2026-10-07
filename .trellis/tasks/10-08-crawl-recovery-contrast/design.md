# Design

CrawlTasksPage.css owns both recovery button families. Reuse the existing dark
background token as their foreground; keep bright blue fill, and explicitly retain
bright primary-hover fill. A foreground-only fix would conflict with higher-specificity
global button:hover dark background and cause a new hover contrast failure.
Reserve command/capability/clipboard semantics for existing JS owners; no state,
route, API/schema or helper security behavior change.

Browser tests exercise actual rendered components via path-scoped controlled reads
and exact captured commands. Host Helper/browser operations are controlled; no
source challenge or actual crawl is started. Reuse normalized task fixtures and
Scheduler fixtures; run original consumers. Reuse the existing keyboard contrast
calculation through a shared test-only RGB helper, preserving original assertions.
Composite alpha over opaque adjacent surfaces; reject uncomposited/unsupported
colors rather than miscomputing them. Narrow screenshot inspection also requires
viewport-bounded detail/recovery padding: merely wrapping within a squeezed button
left known English words broken across lines at320px200%.
Observe default/hovers/focus, label/icon colors, ancestor surfaces for focus,
bounds/hit-test/text size and forced colors. No new production dependencies.

Actual shared API/PG reads can confirm available task presentation without commands;
absence of a matching shared task is not a failed workflow nor permission to mutate
shared data. Backend consumer tests retain their actual SQLite/in-process HTTP scope.
Restart only frontend, compare changed local/container/served CSS, preserve other11
owners. Controlled recovery flows need no DB/model/Redis resources. Original actual
keyboard consumers use one guarded owned PostgreSQL canary and two owned test
databases (contract DB created but unused), with no model cache/Redis writes;
temporary configs/listeners are scoped and removed. Root owns decisions/review.
