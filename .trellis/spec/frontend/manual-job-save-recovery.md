# Manual Job Save Recovery

## Trigger and ownership

A Manual create/PATCH can commit before its response reaches the browser. Closing
Edit, navigating away or reloading must preserve the submitted command identity.
`components/jobs/manualJobSaveRecovery.js` owns versioned sessionStorage recovery;
`ManualJobForm` owns explicit replay and the active request. This retains only
submitted unconfirmed commands, scoped by HTTP method and API URL including Job
ID. It does not persist every draft or synchronize unrelated tabs.
Detail modal keyboard/background ownership follows `modal-interaction.md` and
must continue consulting the live exit guard before closing.
Shared create/edit fields and all recovery/duplicate/action states follow
`manual-form-reflow.md`; layout changes must retain this command identity contract.

## Command contract

- Persist the normalized wire payload, Idempotency-Key and Company display name
  before sending HTTP. Restore form values from that payload.
- Mount restores values and exposes **Retry previous save**, without HTTP mutation.
  All editable fields stay disabled while a command is unconfirmed. Replay the
  stored payload/key, including duplicate_confirmation already explicitly approved.
- Before a new command, read the scope again. Another form's pending command must
  be restored for explicit confirmation, never overwritten by a new draft.
- Valid success acknowledgement clears only the matching stored key, then calls
  onSuccess. A new save after acknowledgement receives a fresh key. Changed facts
  after a known rejection also receive a new key.
- Known 4xx rejection clears recovery and permits correction. Duplicate candidates
  keep explicit Add anyway review and reuse the logical command's key. HTTP 408,
  idempotency_key_conflict, 5xx, network failure and unreadable success bodies
  retain recovery because the original result is unconfirmed.
- Storage write failure prevents dispatch. Unreadable/malformed stored data must
  not crash, be erased or allow a new command to overwrite an unknown result.
  Check saved command retries the read explicitly. Cleanup failure retains replay
until storage can be cleared after another acknowledgement.

## Unsent draft exits

`useManualJobExitGuard(draft, pendingSave, exitGuardRef)` owns a stable initial
input snapshot, live confirmation and native unload protection. Include partial
Company searches, hidden new-Company fields and optional values; lookup results
are not input. Normalize numeric input types and employment-code ordering so
reverting facts restores the clean state. `ManualJobExitContext` optionally
registers the live guard with App. Detail owners pass `exitGuardRef` and consult
it for Escape, backdrop, close and edit-toggle; form Cancel consults it once.

| State / exit | Required behavior |
| --- | --- |
| Untouched or reverted draft | Leave directly; no unload listener |
| Changed unsent draft; decline native discard confirmation | Keep exact fields, editor and accepted App URL; no mutation |
| Changed unsent draft; accept | Complete requested exit once; no save implied |
| Storage write failed before dispatch | Still protect unsent input |
| Submitted unconfirmed command | Leave without unsent-discard prompt; retain exact payload/key for explicit replay |
| Valid acknowledgement / matching recovery cleared | Mark current restored input clean synchronously before onSuccess |

App checks guards before forwarding Sidebar/hash routes to children. Refused
hashchange (including Back) restores the accepted hash using replaceState,
without an extra hash event or changing Browser scope/draft/selection. Accepted
programmatic navigation records its hash before the event, avoiding two prompts.
Cancelled Back replaces the visited history entry; this is not an indexed router.
Same-view Sidebar selection preserves current filters without a prompt.

Good: check a guard before clearing selection. Bad: unmount editing first and
then ask for confirmation. Never interpret an unconfirmed save as an unsent draft
or erase its command when the operator confirms leaving.

Native beforeunload exists only while unsent input is dirty and checks the live
ref. Browser-generated prompts require user activation and are not guaranteed
on mobile/process termination; drafts are not autosaved. See
[MDN beforeunload usage notes](https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeunload_event#usage_notes).

## Request lifecycle

Use apiFetchJson with its existing 15-second fetch/body deadline, caller abort and
default disabled mutation retry. A ref guards synchronous duplicate submission.
Unmount aborts transport while retaining recovery. Before any callback or cleanup,
check active-controller identity and aborted state. A late old response cannot
erase a newer command. Scope changes remount the internal form owner.

## Server authority

ManualJobIntake's receipt/hash check happens before duplicate detection or writes.
Job, Company, evidence, receipt and description lifecycle outbox commit atomically.
The server remains the authority for duplication and replay; do not create a new
client key to bypass an unconfirmed save. Retrying must not produce an additional
Job, Company, receipt or lifecycle event for the same logical command.

## Verification

- AddJobPage and ManualJobForm tests cover lost response/remount, success, definitive
  rejection, duplicate approval, endpoint isolation, field locks, double submission,
  unmount/late response, fetch/body deadline and storage read/write/clear failures.
- `manualJobRecovery.spec.js` uses the isolated `manual_recovery_smoke_api.py`, real
  PostgreSQL, uniquely prefixed Redis and the real embedding worker/model. It sends
  HTTP via route.fetch, waits for a real committed response, then aborts its delivery
  to the browser. Navigation/reload/edit remount must replay the exact payload/key.
- Assert stable Company/Job/receipt/outbox counts, the current embedding document,
  visible detail, text/semantic/hybrid retrieval and CSV after recovered editing.
  Test-only observation routes remain outside the production API.
- `ManualJobExit.test.jsx` and `App.test.jsx` verify all guarded ordinary exits,
  partial Company/optional input, clean/revert/unmount, pre-dispatch storage failure,
  synchronous success cleanup and route accept/refusal. `manualJobUnsavedExit.spec.js`
  verifies actual native confirm/Back/reload, long multilingual desktop/narrow
  forms, preserved unapplied Browser text, real save/worker/read/retrieval/CSV.
