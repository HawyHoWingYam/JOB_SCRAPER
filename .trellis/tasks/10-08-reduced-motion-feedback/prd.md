# Reduced motion with readable pending work

## Evidence and authority

Accepted851-line recommendation SHAf1e00c8427d157c0be7220dc185df352bc260175a2bf5a0f621222cbf6b14b20
sections7.2/7.3 include meaningful loading feedback and reduced-motion support.
On loadedfrontend3000, Chromium with reducedMotion=reduce still reports running
Dashboard spin1.1s and Manual lookup spin1s. Dashboard transform changes across
180ms samples; Manual lookup has no readable searching text. All baseline API
reads were intercepted; no live commands/data writes. Recorded baseline JSON.

## Requirements

- Respect reduced motion on initial load and when the preference changes during
  pending work, including styles loaded by a later lazy view.
- Suppress decorative CSS animation and transitions without hiding work, counts,
  progress, pending/failed feedback or changing request/command lifecycle.
- Give Manual Company lookup readable pending feedback alongside its icon. Keep
  existing debounce, cancellation, keyboard selection, timeout and error recovery.
- Preserve default-motion presentation, focus/route/drafts/native modal ownership,
  exact save replay and real saved worker/search/CSV outcomes.
- Verify causal failures and applicable frontend quality, actual guarded API/PG
  browser consumers and loaded sources. Preserve other owners/shared data and
  remove all owned resources; record local delivery evidence.

## Acceptance

- [x] Actual motion baseline and causal failures recorded.
- [x] Live preference/lazy motion, pending lookup/result/error and progress updates
  pass browser verification with readable unchanged state.
- [x] Actual original consumers, desktop/narrow, frontend checks and PG contracts
  pass; loaded sources match and other runtime owners remain unchanged.
- [ ] Root review/spec, cleanup, commits, issue evidence, parent and journal done.

Standing autonomous authorization covers planning review/start/implementation,
testing and local commits. Security excluded. Parent and broad goal stay active.
Scouts read-only; cumulative thread limit prevents independent scout/review.
