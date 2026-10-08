# Readable OfferToday keyword CSV review and narrow controls

## Problem and authority

The active autonomous goal authorizes local investigation, implementation and
full-flow tests without another interview. The accepted 851-line UI/UX input
(`docs/UI_UX_IMPROVEMENT_RECOMMENDATIONS.md`, SHA256
`f1e00c8427d157c0be7220dc185df352bc260175a2bf5a0f621222cbf6b14b20`)
adds sections 5.4, 7.2–7.4 and 15.4 to the evidence and acceptance criteria.
Security changes are excluded; the parent and broader goal remain unfinished.

Actual shared API reads show 134 keyword rows. At 320px the main content grows
to 335px with ordinary text and 655px at 200% root text size. The filter's native
value remains 13.333px instead of growing. Server CSV preview already returns
each row's action and proposed authored values, but the page only shows
`diff.length` and JSON counts. This also calls unchanged rows changes.

## Scope

- Keep page, toolbar, native file/filter controls and review panels within the
  available width at 1366/760/320px and 100%/200% root text size.
- Preserve native file selection and filtering. Provide a named, keyboard
  scrollable region for the genuinely two-dimensional catalog table.
- Review the server-produced added/updated/disabled rows with classification,
  keyword, enabled state and complete notes before explicit confirmation.
- Separate unchanged rows and prevent a no-change preview from sending a command.
- Show server enabled counts/workload delta and understandable stale-label
  warnings. Explain merge/omission and runtime-owned evidence behavior.
- Invalidate a known stale review token and instruct a fresh upload; never retry
  or reconstruct confirmation automatically.
- Verify actual CSV download/edit/upload/preview/confirm/reload and persistence
  on a guarded owned PostgreSQL database, including invalid, stale and replayed
  confirmation and evidence preservation. Shared catalog is read-only.

No backend/API/schema/dispatch/taxonomy/runtime policy changes. The raw CSV
download helper's unbounded acquisition is recorded as a separate candidate,
not silently expanded into this presentation task.

## Acceptance

- [x] Baseline evidence and causal failures retained.
- [x] Main/toolbar/control/panel bounds and native enlarged text pass six sizes;
  only the named catalog table scrolls horizontally. Long notes wrap fully.
- [x] Preview is understandable before a command; changed and unchanged counts
  reflect server actions, with explicit confirm, no-op block and stale recovery.
- [x] Component/browser tests and frontend suite/lint/build pass.
- [x] Actual PostgreSQL/API/browser CSV flow and invalid/stale/replay persistence
  gates pass, including untouched omitted rows and runtime contribution evidence.
- [x] Loaded application behavior matches edited sources; shared full-row
  digests and original runtime owners retained. Owned resources cleaned.
- [x] Root reviews final code/evidence and records local commit, parent coverage,
  archive and session. GitHub issue stays open for explicit manual QA.
