# Backend Development Guidelines

> Best practices for backend development in this project.

---

## Overview

This directory contains guidelines for backend development. Fill in each file with your project's specific conventions.

---

## Guidelines Index

| Guide | Description | Status |
|-------|-------------|--------|
| [Directory Structure](./directory-structure.md) | Module organization and file layout | To fill |
| [Database Guidelines](./database-guidelines.md) | Empty-schema bootstrap, destructive sandbox safety, and PostgreSQL test isolation | Active |
| [Error Handling](./error-handling.md) | IP/manual-action recovery plus acknowledged manual crawl cancellation | Active |
| [Trellis GitHub Issue Lifecycle](./github-issue-task-lifecycle.md) | Trellis task hooks, GitHub issue binding, and explicit manual QA closure | Active |
| [Quality Guidelines](./quality-guidelines.md) | Code standards, forbidden patterns | To fill |
| [Logging Guidelines](./logging-guidelines.md) | Cross-source crawl cadence, correlation, bounded fields, and secret-safe URLs | Active |
| [Crawl Task Detail Metrics](./crawl-task-detail-metrics.md) | Cross-source detail denominators, outcomes, remaining work, and UI projection | Active |
| [Manual Listing Identity Exclusion](./manual-listing-identity-exclusion.md) | Cross-source Published Job and historical listing ownership for manual runs | Active |
| [Manual Job Detail Pacing](./scraper-detail-pacing.md) | Source settings, immutable task snapshots, dispatch exclusion, and per-attempt pacing | Active |
| [AI Enrichment Run Operations](./ai-enrichment-runs.md) | Filter candidates, single-active scheduling, waiting promotion, monitor, retry, and cooperative Stop | Active |
| [Enrichment Worker I/O Ownership](./enrichment-worker-io-ownership.md) | Cancellation-drained Redis consume/ACK, complete event/maintenance SQL and startup ownership | Active |
| [Embedding Worker I/O Ownership](./embedding-worker-io-ownership.md) | Cancellation-drained poll/transaction/model/ACK and preserved current-description locks | Active |
| [Ingest Worker I/O Ownership](./ingest-worker-io-ownership.md) | Complete Source persistence/invalid settlement/dead-letter phases and cancellation-drained Redis ownership | Active |
| [Durable Ingest Settlement](./ingest-event-settlement.md) | Stable input identities, transaction fencing, replay-safe counters/facts and durable dead-letter publication | Active |
| [Source Salary Currency](./source-salary-currency.md) | Explicit/unknown currency persistence, preserved raw units and shared HKD salary-window scope | Active |
| [AI Run History Metadata](./ai-run-history-metadata.md) | Compatible membership projection, query-local JSON loading and measured history/detail reads | Active |
| [List Read Validation](./list-read-validation.md) | PostgreSQL Skill alias membership without JSON DISTINCT and compatible public count/offset errors | Active |
| [Settings Cache Dispatch](./settings-cache-dispatch.md) | Framework Settings/health dispatch, per-profile cache transitions and mixed async cache waits | Active |
| [Settings Probe Dispatch](./settings-probe-dispatch.md) | Async profile Test SQL phases and cancellation-drained request Session ownership | Active |
| [Company Generation Dispatch](./company-generation-dispatch.md) | Async SQL phases, serialized run Session and sibling teardown | Active |
| [Search and Export Worker Ownership](./search-export-worker-ownership.md) | Complete retrieval workers, cancellation drain and read-only native search/CSV verification | Active |
| [Gemini SDK Dispatch](./gemini-sdk-dispatch.md) | Synchronous SDK initialization/request threads, per-client ownership and preserved retries/cancellation | Active |
| [Zhipu SDK Compatibility](./zhipu-sdk-dispatch.md) | Verified v4 dependency, synchronous completion threads and actual Settings/publication flows | Active |
| [Company Enrichment Runs](./company-enrichment-runs.md) | Krill Chat/Responses routing, explicit Company-only Web Search, capability probes, persistence, and safe diagnostics | Active |
| [CTGoodJobs Transport Research](./ctgoodjobs-transport-research.md) | Bounded HTTP/headless/headed comparison, sanitized evidence, viability replay, and WAF hard stops | Active |
| [OfferToday Production Crawl](./offertoday-production-crawl.md) | Cursor listing, partial caps, finite detail scope, normalized progress, and hard-stop contracts | Active |
| [OfferToday Keyword Coverage Review](./offertoday-keyword-coverage-review.md) | Read-only Job Detail corpus analysis, bounded listing probes, and evidence-limited recommendations | Active |
| [OfferToday Research Artifacts](./offertoday-research-artifacts.md) | Historical artifact parent, verification, replay, and exit-code contracts | Preserved |
| [Ordinary Source Classifications](./ordinary-source-classifications.md) | Current top-level classifications, direct synchronization, and unversioned crawl scope | Active |
| [Crawl Control Automation Review](./crawl-control-automation-review.md) | Read-only scheduled-run review, fingerprint fencing, and non-frozen detail preview | Active |
| [Task Control Board Projections](./task-control-board-projections.md) | Current Board, per-Source authority, normalized Task Details, and safe action contracts | Active |
| [Source Job Attributes](./source-job-attributes.md) | Source-owned classification paths, governed Employment Types, atomic projection, APIs, and rebuild evidence | Active |
| [Ordinary Current Taxonomies](./ordinary-current-taxonomies.md) | Stable current Skill assignment/evidence contracts without releases or Company Industry state | Active |
| [Job Intelligence Product Reads](./job-intelligence-product-surfaces.md) | Ordinary current composition, safe Job Detail serialization, bulk recommendations, and fixture contracts | Active |
| [Dashboard Operational Statistics](./dashboard-operational-stats.md) | Retained-corpus enrichment, Skill, and Candidate denominators with refresh isolation and accessibility | Active |
| [Manual Job Search and Projections](./manual-job-search-projections.md) | Manual Entry filtering, URLs, atomic embedding invalidation, snapshot freshness, and edit refresh | Active |
| [Job Description Search Lifecycle](./job-description-search-lifecycle.md) | Atomic vector invalidation and durable rebuild across collected upsert, detail repair, and Manual intake | Active |
| [Job Browser Search](./job-browser-search.md) | Layered scope, contextual facets, selectors, pagination, and same-tab restoration | Active |
| [Literal Company Name Search](./company-name-search.md) | Shared literal LIKE escaping, Company browsing and exact Manual Company association | Active |
| [Retained Classification Catalog Reads](./classification-catalog-reads.md) | Shared deterministic paths, compatible filter metadata and bounded result transfer | Active |
| [Posted-date Search](./posted-date-search.md) | Stored calendar-day boundaries, extreme dates, shared pending selection and measured timestamp predicates | Active |
| [Read Workflow Measurements](./read-workflow-measurements.md) | Named PostgreSQL/HTTP and native lexical read/CSV baselines, sample methodology and owned cleanup | Active |
| [Unversioned Sandbox Cutover](./job-intelligence-cutover.md) | Transient retention export, destructive rebuild, exact verification, and history removal | Active |

---

## How to Fill These Guidelines

For each guideline file:

1. Document your project's **actual conventions** (not ideals)
2. Include **code examples** from your codebase
3. List **forbidden patterns** and why
4. Add **common mistakes** your team has made

The goal is to help AI assistants and new team members understand how YOUR project works.

---

**Language**: All documentation should be written in **English**.
