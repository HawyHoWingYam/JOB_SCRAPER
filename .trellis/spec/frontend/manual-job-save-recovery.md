# Manual Job Save Recovery

## Trigger and ownership

A Manual create/PATCH can commit before its response reaches the browser. Closing
Edit, navigating away or reloading must preserve the submitted command identity.
`components/jobs/manualJobSaveRecovery.js` owns versioned sessionStorage recovery;
`ManualJobForm` owns explicit replay and the active request. This retains only
submitted unconfirmed commands, scoped by HTTP method and API URL including Job
ID. It does not persist every draft or synchronize unrelated tabs.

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
