# Reduced motion and pending feedback

## Scope

index.css owns the app-wide CSS preference policy. Apply this contract when
adding animation/transitions, lazy view styles or pending work indicators.
Current motion is decorative: App/Manual spinners, hover/field colours and
Company/AI progress-fill widths. SkillChart renders ordinary static controls.
No current business/request lifecycle depends on animation/transition completion.

## Contract

- Under prefers-reduced-motion:reduce, suppress animation and transition on
  elements and pseudo-elements. Important overrides are intentional: global CSS
  loads before later lazy view CSS, whose specificity/order must not reenable
  motion. Do not substitute a tiny duration that still repeats animations.
- Native CSS media queries respond to a live preference change without a route
  reload, extra data request, JS subscription or setting stored by the app.
- Keep icons, pending text, error/recovery actions, actual counts and progressbar
  aria-valuenow visible. Set the final current progress width immediately;
  suppression never implies pausing/cancelling/completing backend work.
- Default preference retains existing motion. Focus, scrolling, routing, command
  identity, request cancellation/deadlines and polling remain owned by existing
  components. Never use CSS completion as a command/cleanup signal.
- ManualJobForm renders Searching companies… as role=status from its existing
  isSearchingCompany flag. Its decorative lookup icon is aria-hidden. Reuse
  field-note tokens/wrapping; preserve debounce/AbortController, combobox
  listbox linkage, keyboard/pointer suggestions and error handling. Settled/
  selected/failed searches clear pending feedback; timeout still retains the
  unsent Job draft.

The [W3C C39 technique](https://www.w3.org/WAI/WCAG22/Techniques/css/C39)
documents using the query to suppress motion. Its interaction-animation criterion
does not imply that this scoped change establishes overall WCAG AA conformance.
The [CSS media feature](https://www.w3.org/TR/mediaqueries-5/#prefers-reduced-motion)
describes user preference, not application task state.

## Validation

- AddJobPage's hanging lookup test checks readable pending status after debounce,
  actual deadline abort, cleared pending status and retained draft on failure.
- reducedMotionFeedback.spec.js intercepts all API calls. It measures actual
  running animation/transform, live reduce/default switching, unchanged pending
  read/focus/route, and error recovery. Manual loads lazily after global CSS;
  enlarged320px verifies the status bounds, superseded response settlement,
  keyboard selection/error/draft retention and no commands.
- Controlled Company/AI runs change25→50→completed through normal polling reads;
  zero transition duration and actual width ratios verify immediate current
  progress. Text/aria values/terminal outcomes remain available. These are
  controlled rendering/polling tests, not real AI/provider execution evidence.
- Reuse actual guarded PG/API Detail/modal/keyboard and Manual save response-loss,
  exact replay, worker/current document/search/CSV consumers. Run the loaded
  frontend with reduced motion enabled; verify source hashes and only its owner
  restarted. Preserve shared data and drain/remove exact owned resources.

Computed CSS alone is insufficient for active rotation. Waiting until a width
transition finishes can hide missing support; check its duration under reduce as
well as resulting values. JSDOM has no meaningful CSS animation/layout evidence.
Scoped Chromium measurements do not prove screen-reader announcement behavior or
full-page high-contrast/reflow/zoom compliance. The observed Manual Company radio
layout gap at320px200% text was subsequently addressed by manual-form-reflow.md;
preserve that shared create/edit layout contract when changing pending feedback.
