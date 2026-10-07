# Preserve Company browsing through list read failures

## Problem and authority

The standing autonomous goal authorizes root to choose, implement, test and locally
commit improvements without routine confirmation, excluding security changes.
The accepted 851-line recommendation source remains SHA
f1e00c8427d157c0be7220dc185df352bc260175a2bf5a0f621222cbf6b14b20.
This child addresses read recovery and modal continuity in 5.4/7.1/13.1/15.1.

At baseline 706a0fa3, loaded frontend3000 / real API PostgreSQL returned 25 Ready
cards. An explicit same-query Search with controlled list503 removed all 25.
The browser assertion failed with 0 !== 25. This is a reproducible read-delivery
failure, not a database/provider failure. Initial read errors already avoid a
false empty-search message; successful-refresh preservation is the missing flow.

## Acceptance

- Keep the last successful Company list and its known counts reviewable through
  pending or failed refreshes. Initial unavailable counts are unknown, not zero;
  successful empty searches remain truthful zero/empty results.
- Preserve an open Company detail through background list loading/failure, with
  accessible pending/stale feedback inside the native dialog and explicit GET-only
  retry. Success refreshes saved facts; a successful cohort that excludes the
  Company may close that detail through the existing owner lifecycle.
- Bind visible results to their successful query/status/page. After a different
  request fails, clearly identify both requested scope and retained result scope;
  keep draft fields and disable pagination of a mismatched retained scope. Retry
  requests exactly the current authored query/status/page.
- Provide explicit list Refresh/Retry independently from run/item reads and
  generation commands. Starting a run does not erase a failed list read. Never
  automatically replay POSTs or use read failures as execution failures.
- Preserve bounded cancellation, stale response/error/finally exclusion, page
  shrink correction, native dialog focus/return and run/item identity rules.
- Verify initial error, zero results, same/different-scope failures, request races,
  opened detail, retry and success through components and actual PG/API/browser
  flows at desktop/narrow sizes and enlarged text. Preserve real saved descriptions,
  generation/rejected retry/accepted retry/partial outcomes; only external model
  output and selected HTTP delivery failures may be controlled.
- Run frontend/lint/build and relevant guarded PG lifecycle checks, verify loaded
  sources/runtime/health, preserve shared data/unrelated tasks, remove exact owned
  resources and record local commits/issue completion without closing manual QA.

## Scope

Frontend Company list/detail presentation and tests; supporting specs and task
evidence. Keep current database/query/API/LLM contracts and shared request/modal
primitives. No new cache, schema, provider, security, persistence or live crawl.
This child does not complete the parent program or broad goal.
