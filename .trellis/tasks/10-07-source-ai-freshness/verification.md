# Verification

## Reproduced failures

- Real PostgreSQL: JobsDB detail repair committed Kubernetes Description while
  extraction waited, with the same Source attribute hash. The original service
  returned success for the superseded Python response (`source-ai-race-red.log`).
- Before the read fence, a saved Source snapshot still returned `ai_ranked` after
  Description-only upsert with unchanged attributes (`source-ai-snapshot-red.log`).

## Implementation checks

- Source input fingerprint has its own versioned owner and includes the full
  Description. Attribute projection hashing and Manual evidence hashes are kept.
- All supported origins release the capture transaction before extraction and
  compare current facts under a Job lock held through the atomic output commit.
- PostgreSQL regressions prove all three Sources, complete prior intelligence
  retention, same-facts/metadata success, changes beyond the 2,000-character
  embedding cutoff, missing/deleted/origin/role evidence, stale preloaded objects,
  observed publication lock contention and current/historical snapshot reads.
- Source snapshot SQL reads source facts, projection hash and saved fingerprint
  together. Reads never call extraction or regenerate historical successes.
- The existing unified atomic-output regression was ignored by Git. It is now
  explicitly retained and uses guarded real PostgreSQL instead of SQLite.

## Quality gate

- Complete backend: 709 passed, 6 skipped in 48.53s. A final focused rerun covers
  the last excluded-result ID handling change: 67 passed in 18.56s.
- Complete frontend: 284 passed across 36 files in 11.81s.
- Python Ruff, frontend lint/build and whitespace checks passed; final browser
  selector/readiness changes receive another lint check before commit.
- Dedicated `source_ai_lifecycle_test` and `source_ai_browser_test` databases;
  parsed `_test` guards precede engine/DDL. Redis keys use a UUID test prefix.
  No shared database reset, schema migration, external AI or Source crawl.

## Browser and reviews

- Isolated real-model browser workflow: 1 passed in 9.9s (final visible related-result rerun). Actual Redis enrichment
  worker discards the superseded response, ordinary UI failed-only retry publishes
  current Skills/snapshot, and Job Detail shows current Summary, governed Skill
  and AI-ranked target/reason. No page errors; root inspected
  `/tmp/job-scraper-source-ai-workflow.png`.
- Real embedding worker rebuilds current Source text with cached all-MiniLM-L6-v2.
  Only the external insight extractor is controlled; no browser route interception.
- Harness corrections: all-pending Start handles the classification-free fixture;
  assertions preserve raw HTML Description and compare cleaned indexed text;
  readiness polling waits for model startup. Final run passed without overrides.
- Independent Standards review: no actionable findings. Verified documented
  lock/transaction, Source hash ownership, atomic reader and PostgreSQL guard rules.
- Independent Spec review: no actionable findings. Verified Source projection
  writers, including standalone projection's own Job lock, plus ingest/upsert,
  JobsDB repair and both OfferToday detail/repair paths. Manual hash and authority
  semantics remain compatible; no unclosed publication race found.
- Root spot-checked the projection lock and inspected the final screenshot with
  visible current Summary, Kubernetes Skill, AI-ranked label, target and reason.
- Rebuilt/recreated enrichment-worker and recommendation-api with
  `docker compose --profile workers up -d --no-deps`; restarted backend-api.
  `runtime-verification.json` records 12 matching SHA-256 comparisons for the four
  changed production modules in all three running services.

## Follow-up evidence

The browser canary's Source projection has no classification paths. Its ordinary
AI overview reports one eligible pending Source Job, but
`GET /api/ai/pending/filter-options` returns `{"sources": []}`. The browser uses
existing acknowledged all-pending Start for this task. Investigate Origin choices
for eligible Source Jobs without classification paths as a separate task.

An additional product follow-up is visible in the screenshot: AI-ranked related
results show a `0%` badge although saved AI rows have no similarity score, and
Employment Types text is visually adjacent to the AI reason. Review result-source
presentation separately; this freshness task does not introduce those UI elements.

## Final local verification and cleanup

- Backend API and recommendation API healthy; enrichment worker running current
  code. Production desktop/narrow navigation: 2 passed in 13.9s, no page errors.
- Final browser selector/visibility/readiness lint and changed Python Ruff passed.
  Final whitespace check passed. There is no additional type checker configured
  for this Python/JavaScript task.
- Canary stopped gracefully and removed; both owned databases dropped only after
  asserting zero sessions. Scoped Redis scan found no remaining Source AI canary
  keys. Temporary model cache removed. Shared `jobsdb` was never reset or dropped.
- Required quality gate, independent reviews, local rollout and cleanup completed.
  The broader autonomous exploration goal remains active.
