# Design

Shared AddJobPage.css owns both create and JobDetail Manual edit. Let fieldset
shrink/wrap and make row columns adapt to available width/text size rather than
fixed viewport-only flex columns. Fields/grid children need min-width0; preserve
native date, number and multiple-select controls with bounded padding/width.
Wrap recovery/duplicate/selected-Company/actions/results and long unbroken text.

Use viewport-bounded existing-token padding for Manual panels and dialog content/
overlay. The App narrow content wrapper also bounds existing-token spacing so
root text enlargement cannot consume the form viewport through nested margins.
No negative margins or overflow hiding. App/dialog spacing changes require actual
Job/Company/confirmation and all-view shell regressions, not just form snapshots.
No API/schema/request/navigation/command state change or new dependency.

Root inspects exact product CSS/consumers. Controlled cases exercise pending,
long-name suggestions, rejected/unconfirmed/duplicate forms; actual owned Manual
canary exercises320px200% create/edit/guard/worker/read/search/CSV. Original
desktop/narrow response-loss/exits and owned Detail/modal/keyboard/motion remain
consumer gates. Restart only frontend; verify changed source/served CSS, preserve
other11 owners and drain/drop only owned test resources. Rollback reverts CSS;
no data migration. Chromium scoped layout is not blanket WCAG/AT/zoom coverage.

Actual all-facts create/edit exposed enlarged title text extending beyond its
element border even after fields fit: dialog scrollWidth377/client286. Shared
modal-content wraps anywhere, retaining full title rather than clipping it.
Geometry checks include text Range rectangles and the actual scroll owner,
not only element/document bounds. Native date/calendar screenshots are inspected.
Final screenshot/Range inspection also caught title text intersecting Close at
320px100%. Reserve the actual36px button width plus its right inset; the actual
all-facts browser flow has a deterministic causal title/Close check at100%/200%
and after save. No overflow-hidden or reduced text masks this defect.
Do not change JS/navigation to satisfy renamed-card focus: a saved edit updates
the logical opener's accessible name, so tests use the updated title.
