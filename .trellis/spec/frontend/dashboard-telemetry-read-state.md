# Dashboard telemetry read state

## Scope

Apply this contract when changing the Dashboard overview, AI overview, Skills
read, refresh controls, or presentation of retained data.

## Read ownership

`Dashboard.jsx` owns three independent section reads:

```text
GET /api/stats/overview
GET /api/ai/overview
GET /api/stats/skills?limit=30
```

`loadSection(key)` owns one `AbortController` per section. A replacement aborts
the previous read; only the current controller may commit loading, success or
failure. A successful section payload and its `lastUpdated` timestamp remain
available while a later read is pending or fails. A late response from an
aborted or superseded request must not replace the current section.

## Truthful values

An absent or `null` AI telemetry field is unavailable. It must not be converted
to zero, clear, or an empty history label:

- `active_runs` (or the compatibility `running_runs`) is zero only when the
  response supplies numeric zero.
- `failed_jobs` / `failed_items` is zero only when the response supplies zero.
- `last_completed_run: null` means no completed run has been recorded. An absent
  field or an object without an `id` means completion history is unavailable.
- Manual readiness counts keep their existing unavailable versus genuine-zero
  contract and are part of the same successful AI overview snapshot.

The independent AI run telemetry panel must remain rendered when the operational
overview fails. Do not gate active-run, failed-job, or completion-history values
behind the stats overview.

## Freshness presentation

The Dashboard header has one status entry for each section: Operational overview,
AI run telemetry, and Skills. Each entry distinguishes Loading, Refreshing, Current,
Stale and Unavailable. A retained section says that its last successful data
remains visible and includes its section-local timestamp where available. The
top summary may show the latest section update, but must not describe three
independent timestamps as one atomic dashboard snapshot.

Only the section that failed owns its error and retry action. A section retry
issues one GET for that section; it never starts or retries an AI command. Manual
readiness may explain that its values are retained or unavailable, but it must
not duplicate the AI telemetry error and retry controls.

## Responsive and accessibility requirements

Use named sections and labelled metric cards. Status and unavailable values must
be readable without color. The status list, telemetry cards, error message and
retry action must fit at 320px and 200% text without horizontal overflow or
hidden content. Reuse existing Dashboard tokens and native buttons; do not add a
new component dependency for this state presentation.

## Verification

Component tests cover missing versus zero values, stats failure with AI data,
retained AI values, section-only retry, timeouts and late responses. The loaded
browser flow uses actual PostgreSQL/API reads with controlled delivery failures
at desktop, intermediate and narrow widths, then confirms explicit retry and
document-width bounds. Dashboard queue/origin contracts use an exact guarded
`*_test` PostgreSQL database; teardown confirms zero connections before drop.

Do not claim external provider, AI execution, whole-product WCAG, assistive
technology, or browser-zoom coverage from these checks.
