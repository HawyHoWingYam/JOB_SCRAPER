# Recover Manual Job saves after lost responses

## Goal

An operator can recover a submitted Manual Job create/edit after a lost response,
form remount or same-tab reload without creating a second Job/Company or executing
the edit as a new command.

## Confirmed facts

ManualJobForm keeps its idempotency key and attempted payload only in refs. A
network failure retains them within that mount, but closing/reopening Edit or
leaving/returning to Add Job creates a new key. The server atomically retains
Manual mutation receipts and replays the original command with the same key.
New-key create instead reaches duplicate review and Add anyway can create another
record after the original already committed.

## Acceptance criteria

- [x] Save the complete submitted command and its identity before sending it.
  Recover the same values/key across form remount, route navigation and same-tab
  reload for both create and per-Job update.
- [x] Recovery is explicit. Replay the original command, including a previously
  confirmed duplicate payload, rather than silently dispatching or creating a
  new command. Unconfirmed commands cannot be replaced by changed facts.
- [x] A confirmed success clears recovery and shows the saved Job. A known
  rejection leaves fields editable; duplicate review and explicit confirmation
  keep their existing meaning. A new logical save gets a new command identity.
- [x] Network/body failure, bounded timeout and unmount preserve recovery.
  Abort/discard stale callbacks; one active form cannot submit twice before
  React updates. Late responses cannot erase a newer pending command.
- [x] Scope recovery by API endpoint/method and Job so create and edits cannot
  reuse each other's identities. Storage failure cannot launch a save that
  cannot be recovered; malformed stored state must not crash the application.
- [x] Component regressions prove lost-response/remount recovery, ordinary
  success, definitive rejection, duplicate confirmation, changed-command
  protection, cancellation/deadline and late-response handling.
- [x] Real PostgreSQL/Redis/worker browser flow drops responses only after real
  commits, then remounts/reloads and recovers. Assert identical Job/Company,
  receipt and outbox counts, current detail/search/export and updated indexing.
- [x] Full relevant checks, independent Standards/Spec review, local service
  update, isolated-resource cleanup, commits/archive/journal preserve evidence.

## Authority and boundaries

Standing autonomous authorization covers task creation, design/test-seam choices,
implementation and local commits without repeated questions. No security change,
shared database reset, schema migration, paid provider call or Source crawl.
Manual duplicate review and server transaction/receipt semantics remain authority.
Only submitted unconfirmed commands are retained; this is not general draft sync.

## Test seams

Actual AddJobPage and JobDetailModal user flows; the public Manual create/PATCH
HTTP boundary and existing receipt behavior; a guarded owned PostgreSQL database,
UUID-prefixed Redis and real description embedding worker/model. Browser response
loss is controlled after the production endpoint has committed, not by replacing
persistence or returning fake saved Jobs.
