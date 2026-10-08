# Execution

- [x] Load current state/spec/source and reproduce actual272-item read loss and
  native320px200% overflow; plan narrowed from evidence.
- [x] Add meaningful red component regressions: retention/scope/races/shrink/
  initial malformed/isolated GET retry/stale actions/slow poll and visibility.
- [x] Implement scoped read state, valid page and idle polling; native reflow CSS.
- [x] Run focused tests, then full frontend/lint/build and selected browser flows.
- [x] Verify public actual history/run/items success, controlled503/recovery,
  shrink/zero/filter/route/keyboard/reload at desktop and narrow/enlarged widths.
- [x] Run appropriate actual PostgreSQL run/origin contracts in guarded owned DB;
  verify runtime/data snapshots and cleanup, inspect rendered screenshots.
- [x] Root final check/spec update, work commit, child archive, existing issue
  completion comment evidence, parent goal coverage and session journal.

Commands: npm test -- src/components/ai/AIEnrichmentHistory.test.jsx;
npm test -- --reporter=dot; npm run lint; npm run build;
AI_RUN_INSPECTION_READ_API_URL=http://127.0.0.1:8000 npx playwright test
e2e/aiRunInspectionReadRecovery.spec.js --reporter=line.
No mutations against shared public data; no automatic command retry.
