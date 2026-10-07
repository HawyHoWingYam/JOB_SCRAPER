# Verification

Baseline `d9c9d4bf`. Production changes only JobDetailModal JSX and Related Jobs
layout in App.css; backend schema/services/ranking and mirrored fixtures unchanged.

## Regression and complete gates

- Red: the saved-AI null-score regression failed on the original `0%` rendering.
  Green: AI cards retain ordered titles and exact reasons without a score badge,
  even if an optional numeric score is present in an AI payload.
- Similarity coverage includes omitted/null/blank/boolean/string score values,
  genuine numeric zero and ordinary0.976→98% rounding.
- Focused Job Detail: **23 passed**, 1.36s.
- Final full frontend: **314 passed, 37 files**, 20.34s. Final ESLint, production
  build (7.71s), changed-backend-test Ruff and whitespace checks passed.
  Logs: `/tmp/related-score-frontend-final.log`, `/tmp/related-score-lint-final.log`,
  `/tmp/related-score-build-final.log`, `/tmp/related-score-focused.log`.
- Full backend with real guarded PostgreSQL and scoped Redis enabled:
  **727 passed, 6 skipped**, 85.58s. The retained snapshot regression now verifies
  real FastAPI HTTP serialization: saved target order, reasons and explicit null
  combined/semantic/Skill/freshness score fields.
  Log: `/tmp/related-score-backend-full.log`.

## Actual worker, model and browser

Extended `aiOriginWorkflow.spec.js` reuses the existing Source AI canary, real
PostgreSQL/Redis/enrichment+embedding workers and cached real model. Only external
extraction is controlled. Initial flow passed16.9s; screenshot inspection revealed
reason text joined metadata, so root separated the reason paragraph and spaced
wrapping metadata. The final complete flow passed **1 test, 7.9s**.
Log: `/tmp/related-score-browser-final.log`.

- Pathless JobsDB scope submits the exact seeded Job with no all-pending
  acknowledgement; actual enrichment succeeds once.
- Actual public similar HTTP returns AI-ranked target/reason and null score.
  Desktop1366px/narrow760px cards show the reason and no percentage badge.
- Existing repair changes original Python Description to Kubernetes after success.
  Old snapshot fingerprint differs; actual embedding worker publishes a current
  document. Public similar HTTP now returns numeric deterministic similarity,
  no old AI reason; both widths render the exact rounded response score.
- Observed final score0.6689→67%; the test does not hardcode model output. This is
  an observation, not a fixed score invariant. See `canary-verification.json`.
- Repeated reads/repair create no second extraction or enrichment success event:
  exactly one extractor input and one success event remain.
- No browser page errors. Root inspected final visible Related Jobs screenshots:
  `/tmp/job-scraper-related-ai-ranked-1366.png`,
  `/tmp/job-scraper-related-ai-ranked-760.png`,
  `/tmp/job-scraper-related-similarity-1366.png`,
  `/tmp/job-scraper-related-similarity-760.png`.

## Reviews, rollout and cleanup

Independent Standards and Spec reviews reported no actionable findings. See
`reviews.md`; root retained responsibility for all final execution and verification.

The source-mounted frontend was restarted. Both frontend-ui and backend-api are
running and healthy; the runtime JobDetailModal.jsx and App.css SHA-256 hashes
match the working tree. No backend production code or schema changed.
See `runtime-verification.json` for hashes and the verified runtime state.
Final live desktop/narrow navigation: **2 passed**, 16.9s.
Log: `/tmp/related-score-live-browser.log`.

After graceful canary shutdown and worker drain, both owned databases
`related_score_lifecycle_test` and `related_score_browser_test` were dropped with
zero active connections and guarded `_test` names. The exact Redis UUID prefixes
from both browser passes contain zero keys; related-score-canary and the owned
`/tmp/related-score-model-cache` were removed. Shared jobsdb OID 16384 was preserved;
shared data was never reset or dropped. See `cleanup-verification.json`.

Local work commit: `c7d3e9d8`. Archive and session records retain the final
verification and commit references.
The broader exploration goal remains active. The separate Source AI freshness
observation is recorded in research and requires its own investigation.
