# Truthful Settings profile readiness and draft tests

## Goal and evidence

Updated UI/UX15.2 requires configured/tested/saved/ready states to be distinct for Jobs and Companies. Current failed POST probes persist a failed last test and block execution, but the UI only rereads runtime status after successful probes. Draft test banners also survive edits without identifying their applicability. Source851-line SHA f1e00c8427d157c0be7220dc185df352bc260175a2bf5a0f621222cbf6b14b20 remains accepted. Previous Company goal turn made verified progress (db28d840).

## Requirements

- Show independent profile saved provider, authoritative saved readiness, latest probe history, local unsaved state and actionable reasons. Unknown/stale state must not appear ready.
- Show Company Web Search separately from ordinary Company readiness. Failed/unsupported search cannot imply ordinary model failure.
- Reread authoritative saved status after every probe outcome, including HTTP rejection, transport failure and timeout. Preserve every draft field/secret input and never automatically repeat probes or saves.
- Provide explicit bounded GET-only status refresh that preserves drafts and recovers failed reads. Superseded/unmounted reads may not change current state.
- Attach each draft result to its profile and tested request snapshot. Subsequent selected-profile edits mark the result stale; testing the other profile preserves it. Successful Save/Discard replaces transient draft feedback with authoritative saved state.
- Bound owned test/save/read requests, retain actual validation/provider diagnostics, release action state on failure and retain drafts for explicit correction/retry. Provider probe deadline must accommodate existing model/search transport budgets.

## Acceptance criteria

- [x] Original readiness/draft-result bugs have causal failing regression evidence.
- [x] Independent ready/needs-test/blocked/unconfigured/unknown/read-stale cases and ordinary-vs-search outcomes are truthful.
- [x] Probe failure/read failure/recovery preserve local drafts; GET refresh sends no mutation; edits invalidate only the corresponding draft test applicability.
- [x] Actual PostgreSQL/API/browser edit -> test -> save, failure -> blocked -> retest, Company search warning, response loss/read recovery and reload are verified at desktop/narrow sizes without live provider calls/shared writes.
- [x] Frontend checks, official backend suite, actual Settings persistence contracts, source loading/health/owner preservation and owned resource cleanup pass.

## Constraints

Security excluded. Root edits/final verification; scouts read only. Existing readiness/fingerprint policy remains authoritative, including a failed draft probe affecting saved profile readiness. Do not promise active-run configuration snapshots or cost metrics. No auto mutation retry, push or issue closure before manual QA. Parent/goal unfinished.
