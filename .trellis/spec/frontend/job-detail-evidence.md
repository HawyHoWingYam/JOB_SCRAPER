# Job Detail Evidence and Field States

## 1. Scope / Trigger

Apply when changing the Job Detail section order, field copy, provenance,
section navigation, refresh or Manual field ownership. Keep the related hop and
bounded request contracts in `related-job-detail-navigation.md` and
`page-loading.md`; use the backend Job Intelligence product read contract.

## 2. Interface

`JobDetailModal` receives a root Job ID and reads the current public detail and
recommendations. Named section targets are Posting details, Job Description,
Skills, AI Insights, Company AI description and Related Jobs. Refresh job details
uses the existing current-detail/recommendation retry lifecycle.

## 3. Contracts

- Keep posting/Manual facts and Job Description before generated sections.
  Label saved posting, Manual input, governed Skills, saved AI output and shared
  generated Company description distinctly. These labels describe ownership;
  they do not add unverified model, cost, receipt or evaluation metadata.
- Read governed Skills only from an explicitly available composed `skill_state`.
  Never revive legacy `job.skills` when the state is unavailable or missing.
  Available empty enriched Skills say No governed skills recorded for this job:
  internal unresolved mentions may exist and remain hidden. Pending enrichment
  retains Awaiting AI enrichment output. Stale saved Skills/summary remain visible.
- Explicit Source availability determines whether its empty collections are
  evidence of absence. Missing/unavailable state says unavailable with a refresh
  path; it cannot establish no classification/label/type evidence.
- Related target origin is explicit in both AI-ranked and similarity payloads.
  Manual types remain readable despite unavailable Source attributes; preserve
  Source-unavailable guards for non-Manual targets. Do not infer origin from job_id.
- Pending Manual numeric experience belongs in Role Evidence as Entered experience.
  AI has not run and cannot be its availability gate. Shared experience formatting
  prioritizes actual numeric bounds over a not_specified level; existing enrichment
  already protects operator-authored bounds. Do not fabricate mixed provenance.
- Manual Employment Types are operator-owned assignments, independent of Source
  projection availability. Manual Entry intentionally has no Source projection;
  classification paths and Source employment labels are Not applicable to Manual
  Entry, rather than failures that a retry would resolve.
- Browser and detail reuse `utils/salaryDisplay.js`; cards receive numeric bounds
  and currency from the shared lexical/ranked producer.
- Preserve genuine salary text and units. Otherwise display finite structured
  numeric bounds, including zero, with their actual currency and one-sided limits.
  Do not invent a monthly/annual period. Missing salary/Description/location have
  field-specific copy; a missing Manual Description points to Edit Manual Job.
- Jump controls are native buttons. Scroll/focus the named `tabIndex=-1` section
  within the dialog without reads, mutations or route changes. Keep all sections
  visible in one page, with wrapping long content and a visible focus indicator.
- Explicit refresh repeats bounded current reads, preserves the hop path and
  Browser owner, and never repairs, saves or enriches. Disable and guard refresh
  while editing; section jumps preserve the Manual draft. Existing Retry job
  details, Back and Close remain reachable after a transport failure.

## 4. Validation / Error Matrix

| State | Required result |
|---|---|
| Enriched, available empty Skills with internal candidate evidence | Governed-empty copy; no claim that extraction found no technical evidence |
| Missing/unavailable governed state with legacy skills | Unavailable; no legacy fallback |
| Source projection missing | Unavailable, with explicit bounded refresh |
| Source projection available but empty | Precise empty classification/label/type states |
| Manual types exist without Source projection | Preserve types; Source-only fields not applicable |
| salary_range absent; numeric 0–10000 USD | USD 0–10,000; no invented period |
| Saved Source salary text includes per month | Preserve exact text and units |
| Manual edit active | Jump keeps draft; refresh disabled |
| Refresh transport failure | Recoverable retry/Back/Close; no writes |

## 5. Good / Base / Bad

- Good: Description precedes generated interpretation, and stale Python remains
  visible beside its existing stale warning.
- Base: saved Source Description is absent; show the explicit missing state.
- Bad: infer no technical extraction from an empty governed Skills collection.
- Bad: overwrite Manual types with an unavailable Source projection's empty list.
- Bad: use `salary_min || ...`, losing a genuine numeric zero.

## 6. Verification

- `JobDetailEvidence.test.jsx` covers provenance/order, missing/unavailable/empty
  states, Manual numeric salary/types, keyboard jumps without requests or routes,
  GET-only refresh and edit protection. Existing dialog/Browser tests retain
  navigation, cancellation, deadlines, focus and stale-result ownership.
- `test_job_detail_evidence_lifecycle.py` uses a parsed guarded empty `_test`
  PostgreSQL DB and real public create/GET/PATCH. Regress Manual field composition,
  hidden internal candidate mentions, stale saved outputs, unavailable vs empty
  Source evidence and exact read-only row snapshots.
- `jobDetailEvidence.spec.js` uses `job_detail_evidence_smoke_api.py` with
  `MANUAL_PRODUCT_EVIDENCE=1` on both canary and Playwright, plus
  `VITE_PROXY_TARGET` pointing to the owned API. Fixed vectors exercise similarity
  metadata without a model/quality claim. It verifies actual
  public detail/search/similar/Manual routes, persisted controlled evidence states,
  and a controlled transport outage. Verify desktop/narrow, keyboard, real save,
  Related Back, draft retention, read recovery and 320px long multilingual reflow.
  Compare exact rows in sixteen affected tables around read-only windows. No
  provider/model/Redis worker is required; seeded mutation outbox rows stay local
  to the owned DB and are not published. Separate intentional writes from reads.

## 7. Wrong / Correct

```jsx
// Wrong: unavailable governed evidence silently revives retired fields.
const skills = job.skill_state?.skills || job.skills;
// Correct: only explicitly available composed governed evidence is authority.
const available = job.job_intelligence_availability?.skills?.available === true
  && Array.isArray(job.skill_state?.skills);
```
