# Manual form reflow verification — 2026-10-08

## Result and scope

Manual create and edit now use available width at320 CSS px with100%/200% root
text, preserve native fields and keep labels, Company modes, lookup/selection,
optional facts, validation/duplicate/recovery feedback and save/cancel reachable.
Product changes are confined to shared form/main/dialog CSS. No API, schema,
command identity, dirty guard, retrieval or navigation change was needed.

Accepted user recommendation remains851 lines, SHA-256
f1e00c8427d157c0be7220dc185df352bc260175a2bf5a0f621222cbf6b14b20;
sections7.3/7.4 are the selected basis. The ignored user source was not overwritten
or force-added. Root chose/reviewed/implemented/tested under standing autonomy.
Independent scout/review unavailable at the cumulative thread limit; no independent
approval is claimed. Security remains excluded, ten unrelated tasks preserved.

## Causal evidence and implementation

- Original loaded create main scrollWidth480/clientWidth320 at200% text. Nested
  rem padding reduced inputs; Company fieldset width366.7/min-width:min-content
  and nowrap labels exceeded the form; native date exceeded its row. Focus/scroll
  could move the main horizontally. research/baseline.json records the geometry.
- All three new form browser cases originally failed: long suggestions/controls
  escaped form bounds, rejected/recovery controls escaped, and actual saved edit
  controls exceeded the narrow dialog. These are browser layout failures, not
  JSDOM assertions. Intentional red runs did not use failure trace retention.
- Company fieldset wraps/shrinks; grid tracks and fields have min-width0. Optional
  rows adapt to text/available width. Existing-token nested spacing is bounded
  by viewport width; native field/date padding stays readable. Feedback/action
  children and long text wrap. Text size and native field behavior are preserved.
- Actual all-facts workflow exposed a separate enlarged title overflow: modal
  scrollWidth377/client286 although child border rectangles fit. Shared dialog
  text wrapping fixed the text Range overflow. A later root screenshot/Range
  audit caught title text intersecting Close at320px100% after padding shrank.
  A deterministic numeric title reproduces this in the actual workflow; its
  new Range intersection assertion failed before the final header fix. Reserving
  actual36px Close width plus its right inset now passes100%/200% and after save.
- Initial vertical bounds assertions rejected native fractional scroll positions
  900.42/900.80 at the viewport edge; only1px rounding is allowed. A test expecting
  an old accessible card name after a saved rename was corrected to the updated
  logical opener. These harness failures and the failed trace/context teardown
  are excluded from positive verification. The first title helper ran before
  async heading loading; it now waits for the real heading before measurement.
  Random timestamp text did not reliably reproduce overlap; the final fixed
  numeric segment supplies causal evidence without changing product behavior.

## Current quality checks

| Gate | Result |
| --- | --- |
| Full frontend Vitest |436 passed across45 files after final header CSS fix |
| ESLint |Passed |
| Vite production build |Passed |
| Actual PostgreSQL detail/Manual lifecycle contracts |7 passed using guarded reflow_main_contract_test |
| Final loaded shell/form/modal/motion browser group |14 passed |
| Final loaded original actual Detail group |2 passed |
| Final loaded actual Manual recovery/exits/new complete flow |4 passed |

Final loaded total is20 passed: actual11, controlled9. The Detail file was
omitted by an incorrect filename in the14-case command, then explicitly run and
passed2/2 against the same final loaded CSS; no test is counted twice. The earlier
host main group16 passed before the final Close reservation, original host Manual
consumers3 passed and new actual workflow1 passed separately. Those support
diagnosis; the20 final loaded cases are the final product consumer gate.

No new full backend suite was run for this CSS-only product change. Prior786
passed/6 skipped belongs to the previous backend baseline. This frontend has no
separate TypeScript checker script; no type-check pass is invented.

Temporary commands/configs used ports5174/5175 for host development and3000 for
the loaded frontend. Final loaded runs used retain-on-failure tracing, one worker,
reducedMotion:reduce and distinct owned output directories. Main API traffic
forwarded to8015; actual Manual/worker traffic forwarded to8011. afterEach drains
active real relay handlers with unrouteAll(behavior:wait). Final logs are
/tmp/reflow-frontend-final.log, reflow-lint-final.log, reflow-build-final.log,
reflow-pg.log, reflow-main-loaded.log, reflow-detail-loaded.log and
reflow-manual-loaded.log; causal Close log is /tmp/reflow-close-red.log.

## What the browser gates establish

- Controlled9: complete create fields at1366/760/320 and100%/200% text (actual
  input font14px/28px), long Company suggestions/keyboard selection and exact
  retained values; invalid salary with zeroPOST; duplicate approval; unavailable
  unknown-save/reload/explicit replay with exact payload/key; lazy all-nine-view
  keyboard entry; pending confirmation failure/retry2; live/lazy reduced motion4.
  Controlled failures do not claim real provider execution or destructive archive.
- Actual11: original Detail2; actual Job/Company native modal2; actual keyboard
  route/draft/guard2; readonly saved enlarged Manual edit1; original committed
  response-loss/duplicate recovery1; unsent desktop/narrow exits2; new all-facts
 320px200% create/edit1. Exact nineteen-table snapshots verify pure reads and
  retained native containment/background/accessibility/focus/return behavior.
- New actual create/edit persists bilingual title/Company/location/Description,
  zero salary/experience, currency, posted dates and multiple employment types.
  Dirty Cancel refusal retains edited facts, Tab cycles Save/Close, and saved
  reopen shows edited facts. One create/one update event, two receipts, current
  document and embedding, actual offline model/UUID Redis worker, lexical/
  semantic/hybrid search and real CSV contain the saved revision. Search/export
  leave the exact observed state unchanged; Browser draft/focus return survive.
- Geometry checks measure every visible native control's viewport/form bounds,
  center hit-testing after vertical scrolling, text Range rectangles and real
  form/owner horizontal width/position. Native single-line values may scroll
  inside their control; fields/labels/feedback/page need no horizontal scroll.
  Close/title intersections are checked separately, not inferred from scrollWidth.

research/after.json records create main/document320/client320 andscrollLeft0 at
both text sizes; form294.4 and native date276.4 fit. research/header-after.json
records modal286/client286/scrollLeft0 and no Close/title intersection at100%/200%.
Root inspected default/enlarged Company modes, native edit date/calendar and
long-title screenshots. Date10/07/2026/calendar and full labels remain visible.

## Loaded runtime and cleanup

Only frontend-ui restarted; both changed CSS files match local/container SHA and
decoded Vite-served source. Other eleven Compose owners retain exact ID/image/
StartedAt. Frontend returnsHTTP200; running health-checked owners are healthy.
The existing untouched one-shot db-bootstrap exited1 is separately recorded;
no claim is made that it succeeded in this delivery. See runtime-loaded.json.

Three Manual cycles (initial, preclose validation, final loaded) each drained
unpublished outbox/pending/lag to0 and exited0; the evidence canary exited0.
cleanup.json confirms four exact guarded *_test databases dropped only after
zero connections, jobsdb OID16384 preserved, all nine exact UUID keys absent,
test-key scan empty and root Redis deletions0. Harness graceful shutdown owns
its private keys; no broad deletion. Both canaries, owned offline model cache
copy, three temporary configs and both owned Vite listeners are absent. The
original model cache and shared data remain. Manual state/drain evidence is
retained for all three cycles under research/.

## Limits and follow-through

Scoped Chromium text sizing is not full browser zoom, cross-browser, screen-reader
or blanket WCAG conformance. Wider Browser/other-view reflow, focus/contrast/touch,
information hierarchy (including observed repeated Company location) and valid
efficiency features remain evidence-led audits. No ranking-quality/usage gains
are claimed. Broad autonomous goal and parent remain active/unfinished.

Selected child is complete and archived. Work2c5bc0b0, archive9fb63643 and parent
99a2e013 record implementation/delivery16. Exactly one existing issue115 archive
comment6047203392 was updated with final evidence; session99 records progress.
The final child AC and journal metadata are committed with this wrap-up. Issue
remains OPEN for explicit user manual QA; broad goal ACTIVE/parent unfinished; no push.
