# Bound CSV exports and keep applied search scope explicit

## Goal

CSV exports must settle with a download or recoverable error, and must always
correspond to an explicitly committed Job Browser scope and retrieval mode.

## Requirements

- Share monitored request handling between JSON reads and successful Blob reads,
  preserving existing JSON parsing/error/retry/cancellation behavior.
- Use a 60-second CSV request deadline covering headers, successful body and
  failure body consumption; abort the underlying request. Export may legitimately
  take longer than ordinary page reads and the retrieval proxy's 30-second limit.
- Show a readable export error and restore the retry button after any failure.
- Abort exports when leaving Job Browser or replacing results; late responses
  must not download a superseded scope or write state after unmount.
- Disable export while new results are loading. Unapplied drafts continue to use
  committed results; unsuccessful search keeps the previous scope exportable.
- Keep POST exports single-attempt and preserve structured backend error codes.
- No backend/schema/security change or live browser writes.

## Acceptance Criteria

- [x] Component regression reproduces hanging export and export-while-applying.
- [x] Shared Blob transport handles success, structured errors, timeout including
      body consumption, and caller cancellation; all JSON tests remain green.
- [x] Browser component covers timeout/retry, unmount/replacement cancellation,
      superseded completion, and latest committed scope/mode after apply.
- [x] Desktop and narrow browser fixture downloads CSV after timeout/retry and
      verifies replacement scope; full frontend lint/build/tests pass.
- [x] Independent Standards/Spec review passes; changes/specs committed.

## Notes

- Baseline `fef1bb10`; scout evidence is JobBrowser.handleExport's raw fetch
  without signal and export button lacking isLoading disablement.
- Autonomous exploration remains active; no fixed completion budget exists.
