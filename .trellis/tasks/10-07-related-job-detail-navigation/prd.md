# Related Job detail navigation and keyboard continuity

## Goal

A user can open a Related Job, inspect its current detail, return to the prior
Job and continue keyboard interaction without losing the applied Browser scope
or triggering enrichment. This implements recommendation 3.4/7/12/Phase4 under
the existing autonomous goal and UI/UX program. Baseline `e2a89ab0`, clean.

Root verified static Related cards at `JobDetailModal.jsx:516-539` and missing
edit-exit focus in its callbacks at `:339-375`. Public `api/jobs.py:get_job`
requires non-deleted Jobs at `:987-1001`. Existing source AI canary/public browser
proves saved ranking and real similarity; extend that guarded seam. A read-only
scout located these boundaries; root read the exact production component. Other audit findings (Company failure feedback,
Dashboard Manual readiness and displayed-vs-returned Skill count) remain recorded
candidates; they are not bundled into this delivery.

## Requirements

1. Each usable Related Job has a clearly named keyboard-operable View details
   action. Keep existing saved AI ranking/reasons and truthful similarity scores.
2. Open the target in the same single dialog, with a visible Back action to the
   previous Job and support multiple hops. Returning rereads current public
   detail/recommendations; no hidden cached success or enrichment mutation.
3. Preserve applied Browser scope/mode/page, drafts and export intent while
   navigating. Close/Escape returns focus to the original connected opener;
   when list refresh replaced it, use the owner's current opener or search field,
   falling back to its stable heading while a refresh still disables controls.
4. Each navigation immediately removes prior detail/edit/recommendation content,
   cancels obsolete reads and focuses a stable dialog control. Loading/error
   states stay truthful; an unavailable target supports Back and explicit retry.
   Recommendation-only failures also support explicit retry of both current
   reads, disabled while editing and absent for unavailable runtime capability.
   Late prior success/error cannot overwrite the current target or loading.
5. Edit opens with focus in the form; Cancel/success returns focus to its edit
   trigger. Related/back actions are unavailable during editing, preserving the
   user's unfinished draft. Saving still updates the actual current Job and its
   recommendations, and retains existing Manual-save recovery semantics.
6. Root verifies component keyboard/navigation/deadline/race boundaries and the
   actual PostgreSQL/public API/browser flow at desktop/narrow widths, including
   saved ranking/similarity, target-unavailable recovery, Back/close and editing.

## Acceptance

- [x] Causal existing-component red/green proves the missing Related action.
- [x] Multi-hop/back, scope preservation, real focus transitions, edit exit,
  errors/retry, timeouts and late replaced/unmounted reads are verified.
- [x] Existing guarded public PG and real DB/API/browser seams, full applicable
  tests/lint/build/Ruff, independent Standards/Spec review pass.
- [ ] Contracts/program updated, affected runtime loaded/healthy with actual
  live navigation, own resources drained/removed, local commit/archive/journal.

## Authority and limits

Standing user authority covers root planning/design/implementation/tests, owned
fixtures, local rollout and commits; no routine approval needed. Scouts are
one-shot read-only. Security excluded. Preserve shared jobsdb/model caches,
UI/UX parent and ten unrelated tasks. No production backend/schema change is
required. Navigating Related Jobs is a detail-session history, not a persisted
search-history or URL feature. No fabricated ranking quality/compliance claim.
