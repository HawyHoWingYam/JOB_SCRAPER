# Protect unsaved Manual Job changes on exit

## Goal and authority

Deliver recommendation 3.5/7.1/7.4 from the accepted 851-line UI/UX source
(SHA256 f1e00c8427d157c0be7220dc185df352bc260175a2bf5a0f621222cbf6b14b20).
Standing autonomous goal authorizes root planning, implementation, full-flow
verification, local rollout and commits; security remains excluded.

## Confirmed background

Baseline HEAD 02d2ee21. On loaded localhost:3000, root typed a Chinese title in
Add Job, switched to Dashboard and returned: no dialog, title empty. No save was
sent. App.jsx:50-69 accepts hash navigation and Sidebar directly changes views;
ManualJobForm.jsx:54-87 keeps ordinary input only in React state. Detail Cancel/
toggle, Escape, backdrop and close all discard editing state directly
(JobDetailModal.jsx:163-169,306-309,350-354,382-390,424-430).
Submitted commands already have method/URL-scoped recovery and idempotent replay;
this behavior is authoritative and must remain distinct from unsent drafts.

## Requirements and acceptance

- R1 / AC1: Changed unsent create/edit fields require explicit discard confirmation
  before Cancel, edit-toggle, Escape, backdrop, close, Sidebar navigation, hash
  navigation and browser Back. Declining retains fields, current route and editor.
  Accepting completes the requested exit exactly once, with no HTTP mutation.
- R2 / AC2: Track meaningful form state including partial unselected Company
  search, new Company fields and optional details, not only valid wire payloads.
  Untouched forms and values reverted to their initial state exit without prompts.
  Lookup results/validation messages do not themselves make a draft dirty.
- R3 / AC3: Refresh/document navigation uses native beforeunload for unsent changes;
  a real browser with user activation can dismiss and keep the exact draft. Remove
  the listener after clean/unmount. Do not claim guaranteed prompts on every OS.
- R4 / AC4: Submitted unconfirmed commands leave/reopen/reload using existing
  tab-scoped recovery and same payload/key, without an unsent-discard prompt or
  new command. Failed storage before dispatch still protects actual unsent input.
  Confirmed success clears dirty state before owner callbacks/closing.
- R5 / AC5: Preserve keyboard focus and detail/list refresh, applied Browser scope,
  mode/page and draft. Verify desktop/narrow long Chinese/English inputs and
  actionable close/save reachability; no blanket accessibility conformance claim.
- R6 / AC6: Verify actual PostgreSQL/Redis/model create/edit/recovery/read/search/
  CSV outcomes, official frontend/backend gates, affected-owner rollout and owned
  cleanup. Keep shared jobsdb and eleven unaffected runtime owners unchanged.

## Technical notes and bounds

Use existing browser-native discard confirmation, as used by Settings, and a
small Manual-specific guard seam shared by form, detail owner and App navigation.
Native confirmation avoids competing nested modal focus traps. Restore denied
hash navigation before changing React route state. No draft autosave, storage
schema, server API, database schema, dependency or global router migration.
Submitted commands retain their existing per-tab lifetime. Issue remains open
until explicit user manual QA; completing this child does not complete the parent.
