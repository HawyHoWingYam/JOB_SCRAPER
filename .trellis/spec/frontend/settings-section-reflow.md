# Settings section focus and reflow

## Scope
`AISettingsPage.jsx`/`.css` own AI Runtime and Scraper Pacing layout; existing saved/draft/readiness/probe contracts remain in settings-profile-readiness.md and source pacing in scraper-pacing-settings-ui.md.

## Navigation
Named profile/throughput buttons and a validated `profile` route intentionally scroll the existing target section to block start, then focus it with preventScroll. Calling focus alone on a tall section can center a distant portion and leave its heading outside the main viewport. Missing targets do nothing. Keep section tabindex−1 and visible outline; navigation never changes drafts, applies settings, starts a probe or writes a route on behalf of a jump.

The jump navigation stays in normal flow. Its height grows from58px to333px with narrow/enlarged text; a sticky overlay and fixed5rem clearance cannot establish a visible destination. Section scroll margin uses existing spacing; target heading and top outline must be inside main and pass hit testing after Enter/deep-link entry.

## Layout
- Settings flex children/native fieldsets have zero minima; narrow single grid tracks use minmax(0,1fr). Fieldset min-content and `1fr` intrinsic minima can overflow even when the document root appears bounded by the inner main scroll container.
- Bound nested Settings token padding with viewport width. Keep project rem text, readable labels/legends, full buttons and native controls; never hide horizontal overflow or reduce text to pass a width check.
- Summary/provider/pacing grids use rem-based capped intrinsic floors so200% text can reduce column count without page overflow. Section headings/actions wrap with an18rem row basis; reset that basis when the narrow layout changes the flex direction to column. Readiness rows adapt to available space and text size. Source heading/state pairs wrap; enlarged Saved/Unsaved must not extend into the neighboring card or outside main.
- Native field/select values use project text-sm (14px/28px at100%/200% root text). Single-line typed values can scroll inside their native input. For long API format choices (for example OpenAI Chat Completions with Responses Web Search), provide a wrapping Selected format caption using the catalog’s exact label. Its visual duplicate is aria-hidden because the native select already exposes the complete option label. Do not abbreviate the provider contract or replace native keyboard selection.
- Resize/reflow and section changes retain original strings, independent provider values, validation, pending states and source identity. Existing section history/mounting and safe return links remain.
- Loading and initial-error heroes use the same ai-settings-hero-copy group as
  normal content. Eyebrow, h1 and subtitle belong in that group, not separate
  competing row items. Hero can wrap; its copy has an18rem basis, reset to initial
  when the720px rule changes to a column. This also prevents loaded status badges
  from squeezing ordinary title/subtitle words at enlarged text sizes.
- Main/hero width alone does not prove readability. At760px200%, old loading
  content fit its box while splitting Settings and Runtime mid-word. Measure
  actual text ranges by distinct line tops for visible eyebrow/title/subtitle
  words, preserving project text size and all content.

## Saved-status recovery focus

Manual Refresh saved status remains focusable during its own GET. Use
aria-disabled/aria-busy for statusReadPhase=checking and readable scoped pending
appearance; keep native disabled for saving/provider-test ownership. The existing
synchronous actionControllerRef/statusControllerRef guard must reject repeated
Enter, Space, pointer and programmatic activation before another GET starts.
No completion focus call: retain button focus if still there, and retain the
user's deliberately moved focus elsewhere on success/failure. This follows the
[W3C APG focusable disabled-control guidance](https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/#focusabilityofdisabledcontrols)
for this explicit recovery entry; it is not a blanket replacement for native
disabled controls. ARIA describes state; the handler still prevents activation.

## Verification
`settingsReflowAssertions.js` verifies actual inner main/panel/grid/fieldset widths, focused target heading/top outline and hit testing, and initializes then confirms real root text size. Include1366/760/320 ×100%/200%; retain1440 original controlled workflow.

`settingsSectionReflow.spec.js` requires explicit SETTINGS_READONLY_API_URL and populated current API. It compares complete response digests without logging credential values, blocks/asserts zero nonGET commands, tests Companies deep link/three jumps, native API format choices and complete caption, draft switch/discard/reload.

Expanded existing settingsWorkflow.spec.js covers initial retry, separate drafts/history, validation, test/save, per-source invalid numeric value, Save and Reset refusal/confirmation, reload and AI return through intercepted requests. settingsProfileReadiness.spec.js uses production routes/services and guarded owned PostgreSQL with deterministic external probes for the actual six-size edit/test/save/fail/retest/search-warning/read-recovery/lost-response/reload flow. Run all applicable checks and loaded consumers, verify shared settings/pacing digests and original service owners, remove exact owned resources. The action-word helper uses actual text ranges on named test/save actions to reject mid-word breaks (configuration/CTGoodJobs), rather than treating width-only checks as readability evidence. Skips, harness invocation failures and unavailable independent scouts are not passing evidence. These scoped Chromium tests are not a blanket WCAG/AT/browser zoom claim.

settingsStateHeader.spec.js holds initial Settings GET, delivers explicit503,
keyboard-retries a held real successful GET, checks all six layouts/states, then
failed/successful GET-only status recovery with independent unsent model drafts.
Compare actual saved-response digests without logging raw credentials; retain
public hero screenshots only and disable trace for these digest-only cases.
The existing initial error is Failed to load AI settings (503), while later
saved-status failure keeps the shared client's reason: do not change this
contract in a presentation test. Native focus/aria busy/duplicate Enter/Space/
programmatic activation plus deferred success/failure unit cases protect the
single-flight and deliberate-focus boundaries. Unit toBeEnabled checks native
disabled only; use aria-disabled=false to wait for this manual read to finish.
The word-range implementation now lives in textGeometryAssertions.js and is
shared with Crawl list recovery; retain the existing minimum lengths and visible
Settings hero/action selectors when reusing it.
The task's native pointer probe additionally delivers real mouse clicks while
pending, confirms one GET and visible native focus at ordinary/forced colors,
and verifies deliberate Tab/model focus survives late success/failure. These
corroborating attempts are separate from the six-layout browser suite counts.
