# Direct keyboard access to main content

## Evidence

Accepted recommendation851/SHA f1e00c8427d157c0be7220dc185df352bc260175a2bf5a0f621222cbf6b14b20
section7.1 explicitly requests a visible skip link to main content. Loaded baseline
onfrontend3000 at1366 and760 has no skip link; Tab traverses nine Sidebar buttons
before the tenth Tab reaches Filters in Job Browser. Main exists as a stable
landmark but is not focusable. The application's URL fragment owns page routing,
so ungoverned fragment navigation could switch views and discard route context.

## Requirements

- Make a native link the first sequential keyboard control across all App views.
  Its name conveys direct main-content access; it is visible when focused.
- Activating it moves focus to the beginning of the existing main landmark and
  reveals the beginning of the scrolled content. The next Tab reaches a main
  content control when one exists. Loading/empty/error views remain valid targets.
- Preserve accepted URL/history, active view, applied search/filter state,
  unapplied drafts, pending command identity and dirty-exit registration. This
  is an in-view action, not page navigation or implicit application of input.
- Keep ordinary link activation/native keyboard behavior, visible unobscured
  focus, viewport reflow at320px, enlarged text, forced colors and reduced motion.
- Preserve native modal background exclusion and Manual refused/accepted exits,
  response-loss recovery, actual saved worker/search/CSV outcomes.
- Verify causal regression, full frontend quality, actual owned API/browser
  desktop/narrow and final loaded frontend. Preserve other runtime owners,
  shared data/model cache and unrelated tasks; clean owned resources and record
  local commits, task/issue evidence, parent coverage and journal.

## Acceptance

- [x] Actual initial keyboard path and causal regression failures recorded.
- [x] First focused skip link is visible; activation focuses main without route,
  draft/history/request changes; next Tab enters main controls or safely waits.
- [x] Loading/route/dirty form/modal/scroll/reflow/enlarged-text/forced-color paths
  and original actual consumer workflows pass appropriate verification.
- [x] Final full frontend checks, loaded source/runtime preservation, owned
  cleanup, root review/spec and local completion records are complete.

Standing autonomous authorization covers root decisions/artifact review/start,
implementation/testing/local commits without routine approval. Security excluded.
Broad goal/parent stay unfinished. Scouts read-only; cumulative thread limit
prevented the narrow CSS scout; root review is not independent review.
