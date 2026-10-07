# Modal keyboard and background ownership

## Evidence and source

Accepted UI/UX recommendation851/SHA f1e00c8427d157c0be7220dc185df352bc260175a2bf5a0f621222cbf6b14b20 section7.1
requires initial focus, contained Tab/Shift+Tab, inaccessible background, scoped
Escape and logical return. Loaded Company baseline on3000 reproduces focus left
outside after opening, Tab escaping to BODY and Escape leaving dialog open;
all six API calls were GET. Source CompanyDetailModal has no keyboard lifecycle.
ConfirmActionDialog returns early from Tab when pending disables both buttons.
Existing Job trapping does not make background inert. These are interaction
gaps; no new backend mutation/provider/security behavior is required.

## Requirements

- Apply actual modal background isolation and consistent keyboard ownership to
  Job Detail, Company Detail and Task Control confirmation dialogs.
- Move initial focus inside; contain forward/reverse Tab through dynamic fields,
  inherited-disabled controls, section targets and zero-enabled pending state.
- Handle only the active modal's Escape. Pending confirmation must not close;
  child-owned handling and composing/ordinary editing retain their semantics.
- Restore the connected enabled opener or the owning view's logical fallback.
  Modal cleanup and route/unmount must release interaction ownership.
- Preserve Job navigation/read recovery, section jumps, Manual dirty-exit guard,
  submitted unconfirmed command identity, Company saved outputs and confirmation
  command pending/error/retry semantics. Backdrop close follows existing policy.
- Preserve desktop/narrow/320px reflow, scrollable content and reachable controls.
- Verify actual PG/API browser reads and original Manual save/worker/search/CSV,
  plus controlled pending/failure/recovery without real destructive commands.
- Preserve shared jobsdb/model cache/unrelated tasks; own only guarded test DBs,
  exact UUID streams and copied cache. Roll out only affected frontend owner.

## Acceptance

- [x] Original browser gaps and causal regression failures recorded.
- [x] All three actual dialog call sites share verified interaction ownership.
- [x] Initial/wrapped/empty focus, background exclusion, Escape/guard/return,
  dynamic update/cleanup and pending/error recovery checks pass.
- [x] Appropriate component/full/browser/actual PG/API checks pass; original
  Manual and Detail consumer flows retain read/write identity and saved state.
- [ ] Final frontend loaded code/health, other11 owners retained, owned resources
  drained/removed, root review/spec/parent/local commits/archive/journal recorded.

Standing user authorization covers root decisions/planning/implementation/local
commits without routine approval. Scouts read-only; cumulative thread limit
currently prevents spawning. Broad goal/parent stay unfinished; no security work,
push or issue closure without explicit manual QA.
