# Company run outcomes and read recovery

## Owner and authoritative data

`components/companies/useCompanyEnrichmentRun.js` owns run/item presentation.
Production run statuses are pending, running, completed,
completed_with_failures and failed. Do not invent cancellation or infer item
membership from aggregate counts. Per-item outcomes belong to their run ID.

## Outcome presentation

Initial and polled non-active runs use the same persistent outcome panel.
Completed is success/green, completed_with_failures warning/amber, failed
danger/red, and unknown muted/neutral. Always include the readable status;
colour alone is insufficient. Copy distinguishes completed, completed with
failures and failed to generate/regenerate, and includes server counts/mode.
Started, retrying and empty-result notices are neutral. Terminal summaries
must remain visible alongside rejected retry commands and read errors.

## Read and command lifecycles

Keep action rejection, run-read failure and item-read failure separate. A
failed GET does not prove execution failed; expose unavailable/last-known
status and an explicit Refresh run status button. Refresh performs GET only:
discover current when no run is known; otherwise reread the displayed run
through the bounded single-flight path and retry its item read. Existing
polling stays non-overlapping and stops on terminal status.

Run discovery checks cancellation, controller identity and captured run ID.
Manual reads must reject late old-run errors as well as responses. Failed
same-ID item reads retain known outcomes; only successful item reads replace
them. Terminal reconciliation removes stale pending/running items. A newly
acknowledged run ID clears old membership/errors synchronously; never display
the previous run's failed item as a member of its retry until the retry's own
item records arrive. Unmount cancels owned reads.

## Saved descriptions

Saved usable Company descriptions remain the AI Description during queued,
running and failed replacement attempts. Render latest item failure separately
with its actual bounded error and a retained-description explanation. Without
saved content, show an explicit missing-content message. A failed replacement
never changes the saved description or timestamp in the backend contract.

## Verification

`CompanyRunOutcome.test.jsx` covers distinct tones/copy including unknown,
initial read recovery, same-ID item retention, saved content during failure and
execution, and superseded manual-read errors. Existing CompaniesPage tests
cover polling, cancellation and new-ID item isolation. Company smoke browser
tests exercise production PostgreSQL/API/services with deterministic external
LLM responses: success, failure/capability rejection/accepted retry, partial
outcome, controlled read delivery failures, no POST during refresh, and exact
persisted-state equality. Loaded-owner read recovery is separate and checks
desktop/narrow detail rendering. Smoke startup requires empty `_test` databases.

Company card/control/one-location detail presentation follows
[Company browse reflow](./company-browse-reflow.md). Keep readable narrow text
and scoped pagination without changing these run/Description ownership rules.

[Company list recovery](./company-list-read-recovery.md) retains successful list
rows and open details through independent list read failures. A successful run
command does not clear that list error; recovery is an explicit bounded GET.
