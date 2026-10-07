# Design

Use one global prefers-reduced-motion:reduce CSS policy in index.css. All current
motion declarations are decorative CSS rotation/colour/width transitions; source
search found no JS animation/transition completion lifecycle. Disable animation
and transition with important so later lazy styles/specific selectors cannot
override the preference. Keep computed final styles and state updates intact.
No JS preference listener, dependency, duration epsilon or polling change.

ManualJobForm adds a conditional readable status paragraph from its existing
isSearchingCompany flag and marks the decorative pending SVG aria-hidden. Reuse
add-job-field-note tokens/wrapping; no new layout or lookup state contract.

Use controlled public read responses for motion/progress/race checks; call them
controlled evidence, not backend workflow results. Actual owned canaries verify
Manual save/recovery/worker/search/CSV plus Detail/modal/keyboard consumers. The
change has no backend schema/worker ownership. Restart frontend only and verify
local/container/served sources; retain other11 runtime identities/start times.
Rollback is reverting global CSS and status JSX, with no data migration.

Loaded consumers exposed a keyboard-test relay still fetching at context close.
Its afterEach waits for page.unrouteAll(behavior=wait), retaining route failures
and command assertions. No ignoreErrors, retry, enlarged test timeout or product
request change. Rerun the affected loaded group after this test-owner correction.
