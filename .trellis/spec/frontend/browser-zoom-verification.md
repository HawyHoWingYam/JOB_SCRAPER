# Actual Chromium browser zoom verification

## Scope and signatures

`launchZoomContext(baseURL, {width=1280,height=900})` in e2e/browserZoom.js returns
an owned context/page/profile plus metrics(), receipt(), setZoom(factor),
capture(path) and close(). Only loopback origins and factors1/2/4 are accepted.
It is test infrastructure, not a shipped extension or application feature.

## Contracts

- Create a unique temporary persistent Chromium profile, viewport:null and
  native window bounds. Load only the test MV3 extension, with loopback host
  permission. No user profile, browser installation or shared context is changed.
- Set chrome.tabs zoom mode automatic and scope per-origin inside this isolated
  profile. The browser scales the page; manual mode requires extension-managed
  scaling and does not establish this contract. Scope per-origin retains actual
  zoom on reload; no other profile is affected. Require exactly one owned app tab.
- Record getZoom/getZoomSettings plus independent window.innerWidth/innerHeight,
  DPR, root computed/inline font and visualViewport.scale. Native1280x900 becomes
  640x450 at200%,320x225 at400%. Root font is unchanged and visual scale stays1;
  DPR changes proportionately. Allow1e-9 floating-point receipt tolerance:
  actual Chromium returns3.9999999999999996 for requested400%.
- Do not call page.setViewportSize, device metrics override, root font mutation,
  CSS transform or pinch/page scale in the actual-zoom consumer. They are separate
  valid test categories and cannot substitute for browser page zoom evidence.
- Use native unclipped Page.captureScreenshot fromSurface with
  captureBeyondViewport:false. Check PNG IHDR dimensions against native content
  size times the initial native DPR, independent of the later page-zoom DPR.
  The installed Playwright screenshot implementation derived a CSS innerWidth
  clip for viewport:null; at400% this produced only320x225 pixels of the upper
  left of a1280x900 rendered window. Those images cannot prove full visibility.
  Do not change product geometry or emulate a viewport to repair a test capture.
- Close context before removing its exact temporary profile. Profile absence
  is asserted and recorded even after a failed workflow. Never remove another
  browser's profile or terminate shared processes.

## Full workflow evidence

`runFreshNonAIJourney` preserves the original fresh journey's61 assertion lines.
Optional viewportSetup/afterOpen/observe/captureFinal hooks serve the real-zoom
consumer; original root-text setup and full-page capture remain defaults.
`freshNonAIJourney.spec.js` retains the six width/root-text cases per owner.

`actualBrowserZoom.spec.js` runs100/200/400% per dev/build owner. Each case owns
a genuinely fresh guarded PostgreSQL database through the existing actual core
bootstrap. Inspect13 essential navigation/create/search/export/detail/edit/save/
close/reload action observations. Record current browser receipts and native
window screenshots, action bounds,>=24px target dimensions, actual center hit
and main overflow. This minimum is the selected check, not a claim of universal
44px targets; the actual detail Edit/Close dimensions are40/36px.

Keep every existing capability, explicit Manual POST/PATCH with distinct keys,
complete persisted read-window equality across44 tables, description search,
detail return focus/unapplied draft, reload scope and three parsed multilingual/
quoted CSV downloads. Only the two explicit Manual writes are allowed; no AI
worker/provider is configured or inferred from successful read flows.

## Validation matrix

| Condition | Required evidence |
| --- | --- |
| Factor1/2/4 | API receipt, CSS dimensions, DPR relation, unchanged root font |
| Route/hash and real reload | Current receipt still equals declared factor |
| Essential action after explicit scroll | Bounds fit viewport, center hits action, no main overflow |
| Native screenshot | Complete physical viewport dimensions and named rendered state |
| Original root-text consumer | Every original assertion and matrix remains intact |
| Case ends or fails | Context closed, exact profile absent; owned DB/ports cleaned |

Wrong: label a root-font or pinch test as actual browser zoom, or use a cropped
image as full-window evidence. Correct: preserve browser-owned scaling, independent
receipts and complete native screenshot capture before making a scoped claim.

This is actual automatic browser page zoom in declared headless Chromium. It
does not prove a user's menu/keyboard accelerator, real screen reader, mobile
soft keyboard/touch, other browser engines, all control states, production
orchestration or WCAG conformance. Keep those parent acceptance gates visible.

Primary contracts: [Chrome tabs API](https://developer.chrome.com/docs/extensions/reference/api/tabs),
[Playwright extensions](https://playwright.dev/docs/chrome-extensions) and
[CDP Page.captureScreenshot](https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-captureScreenshot).

## Operational forms: populated Settings and controlled AI

### Scope and signatures

`runSettingsReadinessJourney({page,width=1280,scale=1,viewportSetup=true,
afterOpen,observe,captureFinal})` owns the original Settings workflow;
`runAIControlJourney({page,width=1280,viewportSetup=true,afterOpen,observe,
captureFinal})` owns the original controlled preview/create/inspect/stop/retry
flow and returns its fixture requests. Default hooks are no-ops; original
viewport/root-text setup and capture remain defaults. Settings retains54 original
assertion lines and AI10 from99bd3e7c; the waiting-crawl consumer remains exact.

### Contracts and boundaries

`operationalFormZoom.spec.js` requires OPERATIONAL_ZOOM_API and owned runner.
VITE_PROXY_TARGET8013/LIVE_BROWSER_CANARY1 routes Settings to actual production
API/services/one owned PostgreSQL Settings table, with deterministic external
probes. AI uses existing intercepted API fixtures, not actual worker publication.
OPERATIONAL_ZOOM_OUTPUT/REPORT isolate artifacts; dev/build own5174/5175 servers.

Prime automatic per-origin zoom on an owned intercepted loopback HTML route
before loading the app, remove that route and verify scale again after open.
Initial deep-link focus/heading acceptance then occurs at the declared zoom.
Do not assume a completed old landing retains its scroll geometry after reflow
or add a resize focus effect merely to satisfy that assumption. Separately change
zoom away/back after drafts/filters are filled; compare all current field values
and checked states internally, recording only their count and successful equality.
No root-font/device-metrics mutation occurs in the actual-zoom consumer.

Observe12 Settings and6 AI essential actions per case, scroll actual owners,
retain exact focus, record bounds and require every positive getClientRects
fragment to hit that element. A wrapping inline link's union-box midpoint may be
whitespace. Buttons/native fields require24px minima; inline links/checkbox labels
have separate geometry, so do not claim universal24/44px targets. All boxes fit
the viewport and main width remains bounded. Native captures cover1280x900 pixels.

### Validation and error matrix

| Condition | Required evidence |
| --- | --- |
| Settings draft Test/Save | Unchanged persisted configuration after Test; explicit PUT and readiness gates |
| Failed/retested profile | Persisted failed/passed metadata with other profile independent |
| GET failure/recovery or lost probe receipt | Drafts retained, current read established, no automatic command repeat |
| AI preview/Create/Stop/Retry | One scoped create, exact created-run Stop and older-failed Retry; no extra commands |
| Multiline inspection link | Each real line fragment hits the anchor; actual click/inspection completes |
| Live zoom round trip | Filled field values/checked states survive; original factor/receipts restored |
| Final or failed case | Owned DB zero sessions before DROP/absent, profiles removed and ports free |

### Good, base and bad cases

Good: six Settings zoom cases each observe five explicit probes and one PUT;
six controlled AI cases each observe precisely create/Stop/Retry with JobsDB
filters/limit50 and no all-pending acknowledgement. Base: factor1 still changes
to2 and back with filled fields. Bad: treat whitespace between inline line boxes
as a failed link, force resize to replay route focus, or claim deterministic
interception proves actual workers/live providers.

### Required tests and wrong versus correct

Run six factors/owners per branch,12 original Settings and6 original AI consumers,
full frontend/lint/build, exact assertion/source hashes, snapshot/command receipts
and guarded resource audits. Keep causal harness failures and distinguish them
from product defects. The matrix is108 action observations/120 native images,
with12 live zoom round trips; it is not a whole accessibility inventory.

Wrong: `elementFromPoint(unionRect.center)` is the only hit evidence for a
wrapping inline anchor. Correct: inspect every positive `getClientRects()` center
and complete the unchanged actual link click. Wrong: replacing original tests
with a zoom-only wrapper. Correct: shared journeys keep both consumers and all
original assertions. Actual AT/mobile/human, other journeys/engines and production
startup/provider acceptance remain separate parent gates.

## Scheduler authoring: controlled commands and real Automation saves

### Scope and signatures

`scheduler/authoringJourney.js` exports four shared edit/guided/saved/history
journeys with optional afterOpen/observe/capture hooks. Original workflow.spec.js
retains its five cases, viewport setup, screenshots and31 assertion lines from
8fd40350. `schedulerAuthoringZoom.spec.js` requires SCHEDULER_ZOOM_API and the
owned runner; factors1/2/4 each run controlled and real-save cases on dev/build.

### Contracts and boundaries

Controlled cases execute all four distinct journeys with existing fixtures.
Assert exact ordered mutation lists: edit two reviews/one PUT; guided one review,
one creation, one plan and one dispatch; saved-settings/Run with changes two plans
and no Automation write; history no mutation. Save carries the exact configuration
fingerprint. Dispatch uses the prepared token/fingerprint and exact Task href.
The accepted heading retains native focus before inspecting its Task link.

Real-save cases reuse the archived guarded Wizard diagnostics API with actual
production routes/services and owned PostgreSQL. Permit only GET/review POST/
the explicit PUT. Edit/reload values, correct configuration after review, save
once, refetch receipt/board/reload, compare full-row table digests and exact
last-review fingerprint/configuration. Only scrape_schedules changes; prepared
plans remain exact and SchedulerService stays uninitialized. No dispatch or worker
execution is inferred from real-save or controlled-dispatch success.

### Validation and error matrix

| Condition | Required evidence |
| --- | --- |
| Initial route and reload at each factor | Actual automatic/per-origin receipt and independent metrics |
| Filled configuration through live zoom changes | All field values/checked states unchanged after factor-away/back |
| Essential control | Native focus, explicit scroll, unobscured positive fragment centers, viewport/main bounds |
| Real save | Two reviews/one PUT, exact latest authority, paused receipt, only expected table changed |
| Controlled dispatch | One exact plan consumption command and exact Task link; no extra mutation |
| Case completion/failure | Exact profile removed, zero DB sessions before DROP, recorded DB absence/ports free |

### Good, base and bad cases

Good: save at CSS320×225 after actual400% zoom, with full1280×900 physical capture
and durable38-page cap verified. Base: ordinary factors preserve existing draft,
keyboard/history and Source return. Bad: call root-font enlargement actual zoom,
or label intercepted queued receipt as verified real worker execution.

### Required verification

Run twelve zoom cases and ten original dev/build viewport cases, preserving all
31 original assertion lines. The controlled branch observes31 essential actions
per case; real-save observes9. Require native PNG sizes, exact request/snapshot
receipts, source hashes, full frontend/lint/build and guarded cleanup audits.
SCHEDULER_ZOOM_OUTPUT/REPORT isolate artifacts; API8028 and frontend5174/5175
must be unoccupied. Only jobs_scheduler_diagnostics_wizard_<12hex>_test databases
are created/dropped; never terminate shared sessions or reuse user profiles.

### Wrong versus correct

Wrong: replace original laptop/history tests with a zoom-only wrapper or infer
DB persistence from fixtures. Correct: shared journeys preserve the original
matrix and separate actual API/PG save evidence from controlled UI commands.
Actual AT/mobile/other engines, production startup/provider and human acceptance
remain separate parent gates.

## Company actual reads, retained details and modal recovery

### Scope and signatures

`runCompanyListResponseJourney({page,routes,testInfo,api,research,width,scale,
viewportSetup=true,afterOpen,observe})` in companyListResponseJourney.js preserves
the45 original assertion lines from902df188. Original response-recovery wrapper
retains its six layouts and root-font/preferences/capture behavior. The native
consumer companyReadZoom.spec.js requires COMPANY_ZOOM_API and the owned runner.

### Contracts

Use actual production Company routes/services/owned PostgreSQL with30 pending/
4 ready fixtures. A guarded wrapper changes setup Company33 to a long real saved
name/location/description, retaining source ID and Ready Company query. Browser
commands must be0; every read window compares all44 full-row table digests.
Only selected HTTP200 payload damage, held delivery and supplementary503 delivery
are controlled. Actual public detail/list/time evidence agrees and remains saved.

Native cases prime automatic/per-origin zoom before app navigation. No device,
viewport or root-font override occurs. Complete original unknown→retained→failed
page→retry→saved modal→zero→obsolete damaged response journey, then503→modal
diagnostic copy→GET retry→Close reveal after long content scroll→Escape/opener.
Copy triggers no request; retry uses applied Ready Company/ready/page1 rather
than the later unapplied draft. Filled five fields survive alternate-factor/back.

Inspect31 native action observations per case. Fields/buttons require24px minimum
and complete vertical bounds inside the current main/modal visible area. A
company-card native BUTTON is a composite target; identify its class rather than
its optional role attribute. Its whole content can exceed a short viewport.
Require bounded width, a>=24px visible intersection clipped to owner/viewport,
true hit and completion of actual open/read/close, without shrinking its text.

Also record actual outline width+positive offset for focused modal buttons and
require the painted vertical extent inside the scroll clip. The shared CSS paints
both :focus and :focus-visible; don't skip programmatic focus merely because
:focus-visible is false. Company modal uses6px scroll-padding-block and button
scroll-margin-block to leave space for the4px painted ring. At400%, the old Retry
box fit but its outline bottom216.64 exceeded the213.75 clip; the unchanged native
focus check passes after the scoped CSS repair. Do not move focus or shrink the
outline to satisfy geometry.

### Validation/error matrix

| Condition | Required evidence |
| --- | --- |
| Six factors/owners | Actual receipt/DPR/CSS/root invariance and native1280×900 captures |
| Damaged200/paging/old delivery | Original whole-snapshot rejection, current retry and obsolete ownership |
| Long saved detail | Exact description/time/location/name and whole ordinary title words |
|503 diagnostic recovery | Clipboard exact ID/no request, applied GET retry, retained dialog/draft |
| Native modal open/close | One exposed dialog/no Main navigation with activeModalDialog; release restores navigation |
| Long content scrolled to end | Sole-control Tab reveals Close, Escape restores exact card |
| Read windows and cleanup |44 table equality,0commands/errors, exact DB/profile/output absence |

### Good/base/bad

Good: at400% CSS320×225, long description remains scrollable and44px Close/Retry/
Copy are individually reached. Base: same old six root-text cases retain their
assertions/defaults. Bad: force a whole large card to fit225px, or infer missing
native button role from getAttribute('role') and weaken ordinary action checks.

### Required tests

Run six actual-zoom cases and twelve original dev/build layouts, full frontend/
lint/build, exact assertion hashes and stored request/state/resource receipts.
COMPANY_ZOOM_OUTPUT/REPORT and COMPANY_LIST_RESPONSE_API/RESEARCH isolate evidence.
Runner owns8014/5174/5175 and only jobs_company_zoom_<12hex>_test DBs. No shared
session termination/profile mutation/provider startup; zero sessions before DROP.
Use trackedRouteOwner to drain fetch/fulfill before route removal.

### Wrong/correct

Wrong: label text scaling or a passing AX tree as actual AT/browser-wide proof.
Correct: authoritative zoom/native AX evidence supports the declared Chromium
read/modal workflow; actual screen-reader listening/mobile/other engines and
production/provider/human acceptance remain separate parent gates.
