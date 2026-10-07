# Dashboard Manual readiness and repair navigation

## Authority and problem

Child of the active UI/UX improvement program. Baseline `27aae803`. Standing
user autonomy authorizes root choices, implementation, existing public test
seams, isolated fixtures, local rollout and commits; security is excluded.
The recommendation document motivates actionable Dashboard state and navigation
(1, 5.4, 7, 12). Root reread the updated851-line document on user steering;
updated1.1 also requires pending candidates to be distinct from scheduled runs. Root read foundational contracts and exact changed code.

Verified: AI overview already returns `manual_pending_jobs` and
`needs_job_description`, but Dashboard omits them. Search accepts Manual Entry,
FilterPanel offers it, but frontend normalization discards `manual`.
The shared hash currently serializes only stable Skill codes. This prevents a
reliable Dashboard-to-Manual Browser repair entry.

## Scope and choices

- Display both Manual counts from the independently loaded AI overview. Pending
  Manual candidates have descriptions and current pending evidence, excluding
  active reservations. Needs-description is a distinct retained Manual-evidence
  population; blank/whitespace descriptions are not pending AI candidates.
- Keep overview/AI/Skills as three independent reads. Loading, missing fields,
  initial errors, stale values/timestamps, explicit section retry and late request
  protection must remain truthful even when the stats overview fails.
- Provide `Review Manual Jobs` with explicit copy that it opens all Manual Entry
  Jobs, then use the existing detail editor. Do not claim an exact missing-
  description cohort: the public search has no such filter. AI execution remains
  explicit, through the existing AI console and preview.
- Preserve `manual` across UI submit/session/export and add a normalized
  `source_site` hash alongside optional stable `skill_ids`. Explicit route seeds
  win over prior tab scopes; single-layer source/skill scopes round-trip, while
  other layered/text scopes retain existing bare-route/session behavior.
- Replace staged/queue claims with pending-enrichment and ineligibility wording;
  this is copy for the same counts, not a new scheduler/queue contract.
- Reuse existing components/tokens and Manual mutation recovery semantics.
- Skill bucket omission stays an audited candidate: current governed catalog
  contains no Other bucket, and the existing null-bucket legacy fixture is
  intentionally hidden. No unsupported production-data defect is asserted.

## Acceptance and agreed public verification seams

- [x] Dashboard accessible region presents actual independent Manual counts and
  actionable navigation, distinguishing unavailable/loading/stale/zero.
- [x] Manual Entry UI selection sends actual `source_site=manual`; URL refresh,
  in-place route changes, tab restoration and export preserve it, including
  combined Skill/source scope. Existing Skill routes remain compatible.
- [x] Existing component tests first reproduce causal failures, then pass;
  retain cancellation/deadline and isolated error/retry coverage.
- [x] Extend existing guarded real-PG/Redis/worker/public browser canary: create
  a blank Manual Job, inspect Dashboard counts, enter only Manual Jobs, edit
  description, refresh counts, explicitly submit AI and verify saved current
  result. Desktop and narrow keyboard flows, genuine Source exclusion and
  read-only/no-auto-AI checks. Preserve original in-flight edit/retry canary.
- [x] Run appropriate frontend/backend quality gates, independent Standards and
  Spec reviews; root resolves findings and performs final checks.
- [x] Load only changed runtime owner; verify hashes/health/actual UI, drain and
  remove owned DB/UUID keys/canary, preserve shared jobsdb and other owners.
- [x] Local commits, task archive and Session87; linked issue stays open awaiting
  explicit user manual QA. Parent and broad goal remain unfinished.
