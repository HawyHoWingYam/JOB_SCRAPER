# Readable Crawl recovery presentation

## 1. Scope and trigger

Apply when changing CrawlTasksPage.css recovery controls, manual helper recovery,
or completed-partial listing continuation. The normalized recovery capabilities
and existing explicit commands remain the authority; CSS owns their presentation.
White on the existing primary blue measured2.488:1 at14px600 in the loaded page.

## 2. Interfaces

```css
.manual-action-primary-button,
.crawl-tasks-continue-button {
    background: var(--color-primary);
    color: var(--color-bg-primary);
    min-width: 0;
    max-width: 100%;
    overflow-wrap: anywhere;
}
```

Keep explicit enabled hover fill at --color-primary-hover: global button:hover
otherwise paints a dark background under the recovery-specific dark foreground.
The native focus outline remains owned by the existing :focus-visible rule.

## 3. Contracts

- Enabled Copy/Open/Resume/Continue labels meet the normal-text4.5:1 target in
  default, hover and keyboard-focus states. Existing blue/dark token pair measures
  7.586794:1; enabled hover9.332673:1. Do not round a failing ratio up to a pass.
- Check applicable inactive-control exceptions separately; a pending disabled
  Resume stays inactive and cannot issue a duplicate command.
- Preserve native forced-color adjustment. Composite semi-transparent computed
  outline colors before measuring against actual adjacent surfaces.
- At widths up to600px, bound detail padding by3vw and nested recovery/partial/
  primary/fallback padding by2.5vw. Enlarged rem spacing otherwise squeezes known
  labels into broken words even when each button's border fits the viewport.
- Buttons retain icons, whole known words, bounded labels and an unobscured2px
  focus outline at320px and200% text. Keep wrapping for longer future strings;
  do not shrink text or hide essential action names to make borders fit.
- Helper health observation never opens/resumes. Open uses the exact Task ID;
  explicit reuse resume uses strategy=reuse_open_browser. Failed resume keeps
  actionable context; accepted pending projection locks duplicate Resume.
- Continue writes the exact source-qualified capped-ID one-off draft and opens
  server review. Dispatch follows an explicit Confirm and start, once per click.
  Follow [task control](./task-control-board-ui.md) and
  [partial listing authority](./crawl-task-pacing-snapshot-ui.md).

## 4. Validation matrix

| State | Required result |
| --- | --- |
| Default / hover / native Tab focus | Computed label contrast4.5:1 or greater |
| Gold or forced-color outline | Composited adjacent contrast3:1 or greater; visible bounds |
| 1366 /760 /320px;100% /200% text | No clipped text, broken known label words or offscreen control |
| Helper offline / online / connected | Named next step; health performs no open/resume |
| Resume503 then202 pending | Visible failure, explicit retry, exact body/ID, disabled duplicate |
| Completed partial listing | Exact capped-ID draft, no early dispatch, explicit reviewed dispatch |
| Saved actual task / audit / return / refresh | Normalized identity retained; reads remain GET-only |

## 5. Good, base and bad cases

Good: bright blue/dark text stays readable while hover uses brighter blue.
Base: forced colors supplies black/white and a native composited outline.
Bad: switching only foreground leaves global dark hover unreadable, or asserting
only element bounds allows Command and Again to split across multiple lines.

## 6. Required tests and evidence scope

- crawlRecoveryContrast.spec.js exercises actual rendered normalized components
  with controlled helper/API responses, exact command bodies and full reviewed
  continuation. Test each known label's text Range, whole-word lines, hit target,
  viewport bounds, focus-visible and full outline clearance.
- contrastColors.js shares sRGB math with keyboardMainContent.spec.js. It rejects
  unsupported colors/painting and uncomposited alpha. backgroundCandidates is
  scoped to the recovery panels' simple linear gradient stop combinations;
  it is not a general scanner or an antialiased-pixel contrast measurement.
- Reuse original Scheduler/Crawl/keyboard consumers. Guard owned canary test DBs
  before connection/DDL; actual keyboard fixture reads use their owned API.
- crawlReadPresentation.spec.js selects loopback public API8000 and verifies
  saved tasks/audit/return/refresh through the loaded frontend proxy targeting
  backend-api:8000. Assert all browser API requests are Crawl GETs and continue
  their original lifecycle, rather than duplicating reads with fetch/fulfill.
  Confirm the selected proxy target before running this loaded-owner test.
- Preserve actual shared Crawl/plan/outbox rows with explicit read-only snapshots;
  record separately from controlled helper/dispatch evidence and SQLite backend
  contracts. No real challenge/profile/source crawl is needed for CSS evidence.
- Run full frontend tests, lint/build and relevant backend consumers; load changed
  CSS and check owner health. Inspect narrow/forced-color screenshots. Scoped
  Chromium/text-size evidence does not establish whole-page WCAG/AT/zoom compliance.

## 7. Wrong versus correct

Wrong: compare rgba outline RGB channels directly, ignoring its alpha, or use
computed button bounds as proof that wrapped labels remain readable.
Correct: composite the outline over its actual adjacent surface, inspect text
Ranges and whole-word line counts, and reserve viewport-bounded nested spacing.

[W3C text contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)
and [non-text contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)
provide the applicable thresholds and inactive exceptions, not a whole-product
conformance result.
