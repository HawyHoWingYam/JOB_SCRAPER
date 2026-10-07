# Complete Manual Job search and projection lifecycle

## Goal
Make Manual Entry usable through create, browse, filter, export, detail, edit,
semantic retrieval, and Related Jobs without treating it as an external Source.
The user authorized autonomous exploration, implementation, and full-flow testing;
security work is excluded.

## Requirements and evidence
1. Manual Jobs have no invented original Source URL in create/detail/edit responses
   or CSV exports (`app/models/job.py:256`, `app/api/jobs.py:627`). Preserve the
   existing collected-Source URLs through one shared resolver.
2. Manual Entry is selectable in Job Browser facets and accepted by legacy GET,
   layered POST, facet, retrieval, and export request contracts
   (`app/schemas/job_search.py:14`, `app/services/job_search_facets.py:29`).
3. Manual creation and description changes enter the durable embedding lifecycle
   without requiring AI enrichment (`app/services/manual_job_intake.py:93,175`).
   Old description vectors cease to be eligible as part of the edit transaction.
   Idempotent replay and unchanged descriptions do not duplicate projection work.
   A missing/cleared description has no searchable vector.
4. AI-ranked Related Jobs based on superseded Manual evidence are unusable and
   fall back to the existing deterministic service
   (`app/services/related_jobs_service.py:78`). Unchanged evidence preserves them.

## Acceptance
- Isolated PostgreSQL HTTP tests cover create/replay, detail, manual-only search,
  facets, CSV, edit/replay, blank-description edits and rollback of projection work.
- Real outbox/Redis/embedding worker integration verifies current description
  vectors, re-delivery idempotency, and semantic/hybrid results before enrichment.
- Browser test covers Add Job -> Manual Entry filter -> detail -> export -> edit
  -> filtered result/detail refresh against an isolated backend/database.
- Frontend tests, lint/build and appropriate backend regression checks pass.
- No schema reset, external AI call, or security changes are needed.

## Other exploration findings
Defer until this deliverable is verified: Crawl Tasks page recovery after total
shrinks; whitespace-only Company descriptions excluded by missing-generation scope.
Company soft-deletion semantics need stronger product evidence before changing them.
