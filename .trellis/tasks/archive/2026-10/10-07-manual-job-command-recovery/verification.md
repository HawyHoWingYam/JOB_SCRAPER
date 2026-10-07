# Verification

## Reproduction and behavior

The original AddJobPage lost-response/remount regression failed because the title
and command identity disappeared on remount. It passes with stored submitted
commands and explicit replay. The final focused set passed all 38 cases. Full frontend and backend output is
retained under /tmp/manual-recovery-*.log.

## Real infrastructure

The isolated browser workflow passed (1 test, 19.6 seconds) against owned
manual_recovery_browser_test PostgreSQL, UUID-prefixed Redis and a real
all-MiniLM-L6-v2 embedding worker using the local cached model.
route.fetch completed each real mutation before route.abort dropped its response.
Create navigation/reload recovery returned the identical Job with one new Company,
one receipt and one creation event. PATCH Cancel/reopen/reload recovery retained
one update receipt/event and a current embedding. Detail, description search,
semantic/hybrid retrieval and CSV showed the current edited facts. Explicit Add
anyway followed by response loss/reload/replay created exactly the deliberate
second Job, never a third Job or Company. No page errors; root inspected the
success screenshot /tmp/job-scraper-manual-recovery.png.

## Quality gate

- Complete frontend: 299 passed across 37 files in 9.01 seconds. No new act warnings.
- Complete backend with guarded owned real PostgreSQL and Redis: 709 passed,
  6 skipped in 54.63 seconds. No production backend source changed.
- Frontend ESLint/build, Python Ruff for the harness and git diff --check passed.
- Test setup uses parsed *_test database guards before connection/DDL. The smoke
  API refuses non-empty schemas; Redis cleanup uses only its UUID prefix.

## Independent reviews

### Standards

No actionable violation. Reviewer verified shared fetch/body deadline, caller
identity/abort guards, scoped exact command storage, compare-and-clear, existing
server authority and test-only real PostgreSQL/Redis/worker observation boundary.
Optional future extraction of the growing request lifecycle was not justified
for this bounded change; root retained the existing form/storage ownership.

### Spec

No missing/incorrect requirement or scope creep. Reviewer traced exact wire/key
replay, approved duplicates, editable definitive rejection, ambiguous retention,
storage errors, endpoint isolation, and stable counts/current product surfaces in
the real-browser regression. Server receipt replay remains before duplicate/write.

## Runtime and cleanup

- Restarted frontend-ui. runtime-verification.json records all three changed
  production frontend files matching running-container SHA-256 values.
- Local UI and backend healthy. Live desktop/narrow read-only navigation:
  2 passed in 13.5 seconds, no page errors; Manual lookup and options still work.
- Canary stopped gracefully and removed; manual_recovery_browser_test and
  manual_recovery_lifecycle_test dropped only after asserting zero sessions.
  No manual-browser-test Redis keys remain. Owned temporary model cache removed.
- Shared jobsdb was never reset/dropped. No schema migration, security change,
  paid provider call or Source crawl. The broader autonomous goal remains active.
