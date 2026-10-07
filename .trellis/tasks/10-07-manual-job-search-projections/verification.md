# Verification

Baseline: `426d0bd5`. All tests used the final lifecycle implementation.

| Check | Result |
| --- | --- |
| Backend full suite in backend-api | 624 passed, 6 skipped; 22.77s |
| Frontend Vitest full suite | 263 passed in 36 files |
| Frontend eslint | Passed |
| Frontend production build | Passed |
| Ruff on changed Python implementation and regression tests | Passed |
| Whitespace check | `git diff --check` passed |
| Independent standards review | Complete; no blocking findings |
| Independent PRD/spec review | Complete; no blocking findings |
| Real browser Manual Job workflow | 1 passed; 6.1s |

The browser test uses actual HTTP handlers, a fresh PostgreSQL database, scoped
Redis streams, and the real cached SentenceTransformer model. It verifies
create, Manual Entry filter, detail, CSV export, edit, committed-scope list
refresh, semantic/hybrid visibility, reload, and absence of automatic AI
enrichment. Screenshot: `/tmp/job-scraper-manual-workflow.png`.

PostgreSQL/Redis regressions also cover atomic rollback, idempotent receipts,
duplicate events, hash-stable edits, stale AI snapshots, clearing descriptions
with queued events, transient failure followed by stale-pending reclaim, and
worker/edit serialization observed through real PostgreSQL blocking PIDs.
Transient-failure recovery was first verified red against the old consumer.

All destructive schema fixtures validate the parsed database name ends in
`_test`. Browser startup also refuses a nonempty database. Redis cleanup is
limited to UUID-prefixed test streams; the shared application database was not
reset. Read-only preflight found no existing Manual Jobs to backfill.

## Local runtime refresh

- Rebuilt embedding-worker, retrieval-api, and recommendation-api images;
  restarted the source-mounted backend-api. The frontend uses its source mount.
- Preserved the existing cached model for the recreated ML containers.
- backend-api, retrieval-api, and recommendation-api report healthy;
  embedding-worker is running and loaded its real model.
- Shared-app read-only browser navigation: 2 passed (1366px and 760px), 14.4s.
- Shared-app lexical, semantic, and hybrid Manual Entry searches each returned
  HTTP 200 with zero results and the correct zero-count Manual Entry facet.
  Shared data contained no Manual Jobs; mutation visibility was tested in the
  isolated browser environment above.
- Compose start attempted its db-bootstrap dependency; its nonempty-database
  guard refused reinitialization. The existing verified database was retained
  and recreated application containers were started directly, without rerunning
  initialization or migrations.
- Stopped the temporary smoke API and removed only the three databases created
  by this task. UUID-prefixed browser stream cleanup completed at shutdown.
