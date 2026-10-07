# Verification

- Regression before production change: `manual-ai-red.log` contains 6 failed,
  1 passed. Changed facts incorrectly returned success; stale preloaded title
  reached the provider; the real persisted run incorrectly completed.
- Focused PostgreSQL/API/Redis suites: 44 passed before the additional final
  publication lock-contention regression.
- Complete backend suite including that regression: 648 passed, 6 skipped in
  40.67 seconds. Owned database `manual_ai_concurrency_test`; URL parsed and
  `_test` checked before fixture engine/DDL. Skips are environment-bound optional
  integrations, not the new concurrency scenarios.
- Complete frontend suite: 272 passed in 36 files. ESLint and production build
  passed. Backend Ruff and `git diff --check` passed.
- Isolated real browser flow: 1 passed in 6.8 seconds using fresh
  `manual_ai_browser_test`. Production HTTP routes, PostgreSQL, scoped Redis,
  outbox publisher, enrichment worker, run execution and retry are real. Only
  external extraction is substituted. No paid AI/model/search calls occur.
- Browser verified committed edit before provider release; old response failed
  with stable code and no summary, Skills, snapshot, freshness or success event;
  Retry Failed used Kubernetes evidence and preserved operator years 7–9.
- Screenshot `/tmp/job-scraper-manual-ai-workflow.png` inspected by root.
- Standards review found no documented violations. Spec review found two
  assertion gaps; strengthened retained Skill/experience/snapshot content and
  identical-facts full publication checks. Focused post-review suite: 45 passed.
- Rebuilt/recreated enrichment-worker with `--no-deps`, restarted backend-api,
  and verified the running worker contains `job_evidence_changed`. No active
  AI/crawl runs existed before refresh. Live browser read-only navigation at
  1366 and 760 widths: 2 passed in 13.4 seconds.
- Both owned databases and the canary container were removed after tests;
  database cleanup first verified no live sessions for those exact owned names.

Logs are under `/tmp/manual-ai-*.log`. Shared `jobsdb` was never cleared and
Redis cleanup addresses only uniquely prefixed test keys.
