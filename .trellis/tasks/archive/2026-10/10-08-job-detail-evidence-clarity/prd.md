# Job Detail evidence clarity and field recovery

## Goal and evidence

Updated recommendations 3.1–3.3/7/11 call for reachable Source evidence, distinct
AI/provenance and honest field states. Current `JobDetailModal.jsx:550–599`
places Company/Skills/AI before Description, renders missing Description blank,
and says no technical skills were extracted when the governed collection is empty.
Actual read-only shared PG and public HTTP evidence: Job
0168b840-2399-487b-bd9d-a7146f716767 is enriched/stale, has 6 active unresolved
candidate mentions, available empty governed Skills and 6492-character Description.
Candidates must remain internal; empty governed Skills cannot establish no
technical evidence. `product_read_model.py:247–257` also returns a genuine
unavailable Source state when its projection is missing, currently rendered as
Unknown/no evidence. Current shared corpus has 0 missing projections; do not claim
this unavailable condition is a current corpus omission. Skills availability is
normally true in the current backend; unavailable/missing Skills are defensive
public-contract cases, not a reproduced live backend failure.

Actual owned PostgreSQL/public POST reproduced a second bug: Manual Employment Types
were persisted but overwritten by the unavailable Source payload during detail
composition. Manual Jobs intentionally have no Source projection. Structured
Manual salary 0–10000 HKD also rendered as absent when salary_range was null.

## Requirements

- Make saved posting/Manual evidence and Job Description reachable before generated
  content, with explicit provenance and named keyboard-usable section navigation.
- Preserve all real salary units/values, source classification hierarchy/original
  link, governed Skills, generated Company/AI output, stale data and Related order.
- Render meaningful field-specific missing Description/salary/location and empty
  governed/source states; unknown/unavailable reads cannot establish absent evidence.
- Preserve Manual-owned Employment Types through create/GET/PATCH composition;
  show structured numeric salary, including zero and actual currency, without
  inventing a pay period. Source classifications/labels are not applicable to
  Manual Entry and must not be presented as a retryable failure.
- Honor composed availability without leaking candidates or reviving legacy Skills.
- Provide explicit read-only refresh for current detail, retaining Browser scope,
  hop path and ordinary retry/Back/Close recovery. Editing must retain its draft
  and prevent refresh from discarding it. Jumping sections never changes routes,
  performs reads or executes mutations.
- Verify actual API/PG/browser success, missing/unavailable/stale, refresh failure/
  recovery, Manual editing and keyboard/narrow layouts with owned isolation.

## Acceptance

- [x] False missing/empty states and source ordering/navigation have causal red evidence.
- [x] Posting/Manual evidence, governed Skills and generated content remain distinct,
      with field-specific missing/unavailable states and retained stale output.
- [x] Section jumps focus correctly without requests/routes; refresh sends reads only,
      retains navigation/Browser scope and does not discard a Manual edit draft.
- [x] Actual PostgreSQL/public API and desktop/narrow loaded browser flows pass;
      no provider/model/Redis calls or shared writes in owned evidence flows.
- [x] Full applicable checks, root review, source loading/health/owner preservation,
      owned cleanup, specs, local commits and session records are complete.

## Constraints

Standing autonomous authorization covers planning, implementation and local commits.
Root edits/final verification; scouts read only (current spawn hit thread limit).
No security work, push, issue closure or broad goal completion. No new backend
readiness/provenance/cost/freshness schema. Preserve existing Manual recovery,
Related/current rereads and search/export ownership. Parent/goal stay unfinished.
