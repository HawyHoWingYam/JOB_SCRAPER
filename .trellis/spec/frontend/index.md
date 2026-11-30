# Frontend Development Guidelines

> Best practices for frontend development in this project.

---

## Overview

This directory contains guidelines for frontend development. Fill in each file with your project's specific conventions.

---

## Guidelines Index

| Guide | Description | Status |
|-------|-------------|--------|
| [Directory Structure](./directory-structure.md) | Module organization and file layout | To fill |
| [Component Guidelines](./component-guidelines.md) | Component patterns, props, composition | To fill |
| [Hook Guidelines](./hook-guidelines.md) | Custom hooks, data fetching patterns | To fill |
| [State Management](./state-management.md) | Local state, global state, server state | To fill |
| [Quality Guidelines](./quality-guidelines.md) | Code standards, forbidden patterns | To fill |
| [Type Safety](./type-safety.md) | Type patterns, validation | To fill |
| [Page Loading](./page-loading.md) | JSON/Blob deadlines, cancellation, export lifecycle, stale responses, and non-overlapping polls | Active |
| [OfferToday Keyword Review](./offertoday-keyword-review.md) | Server-reviewed proposals, truthful confirmation receipts, independent read/download recovery and native narrow controls | Active |
| [Settings Profile Readiness](./settings-profile-readiness.md) | Independent saved/draft/test state, probe metadata, bounded requests and GET-only recovery | Active |
| [Settings Section Reflow](./settings-section-reflow.md) | Visible section destinations, native enlarged values and bounded Settings/pacing forms | Active |
| [Company Browse Reflow](./company-browse-reflow.md) | Native search/card/page/detail readability at narrow enlarged text with real return context | Active |
| [Company List Read Recovery](./company-list-read-recovery.md) | Successful result ownership, unknown/zero counts, retained details and independent GET recovery | Active |
| [Company Run Outcomes](./company-run-outcomes.md) | Truthful terminal tones, separate read recovery, retained descriptions and run-ID item isolation | Active |
| [Scraper Pacing Settings UI](./scraper-pacing-settings-ui.md) | Settings cards, future-plan-only pacing, and active-task warning | Active |
| [Crawl Task Pacing Snapshot UI](./crawl-task-pacing-snapshot-ui.md) | Finite detail snapshot/pacing rendering and cancellation lifecycle controls | Active |
| [Crawl List Read Recovery](./crawl-list-read-recovery.md) | Accepted versus requested snapshots, truthful unknown/zero metrics and guarded native GET focus | Active |
| [Task Control Wizard UI](./task-control-wizard-ui.md) | History-visible authoring, recoverable drafts, server review/plan authority, cancellation, and focus | Active |
| [Task Control Board UI](./task-control-board-ui.md) | Source-scoped operations, normalized Task deep links, lifecycle actions, and acknowledged cancellation | Active |
| [Scheduler Control Reflow](./scheduler-control-reflow.md) | Single page main, enlarged native values, intact scope/summary words and bounded authoring/receipts | Active |
| [AI Enrichment Operations Console](./ai-enrichment-console.md) | Independent console read recovery, truthful metrics, two-slot command authority, scoped preview and cooperative Stop | Active |
| [AI Run Inspection Recovery](./ai-run-inspection-read-recovery.md) | Scoped retained run/item reads, shrink recovery, idle polling and native narrow controls | Active |
| [Source Job Attribute Contracts](../backend/source-job-attributes.md) | Cross-layer filter options, compatibility seam, and code-authoritative Source Job Attribute reads | Active |
| [Ordinary Current Taxonomies](../backend/ordinary-current-taxonomies.md) | Governed Skill routes, stable-code reads, Candidate evidence, and no Company Industry product path | Active |
| [Job Intelligence Product Reads](../backend/job-intelligence-product-surfaces.md) | Source evidence, Company/Skill composition, Candidate visibility, Related Jobs, and fixture parity | Active |
| [Dashboard Operational Statistics](../backend/dashboard-operational-stats.md) | Retained-corpus enrichment, Skill and Candidate cards with partial refresh state | Active |
| [Dashboard Telemetry Read State](./dashboard-telemetry-read-state.md) | Truthful independent AI telemetry, named section freshness, and retained reads | Active |
| [Manual Job Search and Projections](../backend/manual-job-search-projections.md) | Manual Entry filtering, URLs, atomic embedding invalidation, snapshot freshness, and edit refresh | Active |
| [Manual Job Save Recovery](./manual-job-save-recovery.md) | Same-tab submitted command retention, explicit replay, response loss, cancellation and storage failure | Active |
| [Related Job Detail Navigation](./related-job-detail-navigation.md) | Single dialog hops, current rereads, unavailable-target recovery, Manual edit focus and Browser continuity | Active |
| [Modal Interaction](./modal-interaction.md) | Native background isolation, contained keyboard focus, owner-controlled closure and logical return | Active |
| [Primary Navigation](./primary-navigation.md) | Visible full page names, scoped current-entry reveal, native keyboard/touch and remaining main height | Active |
| [Navigation Content Landing](./navigation-content-landing.md) | Accepted top-level content starts after lazy commit, with stable main, same-view context and native focus ownership | Active |
| [Pagination Reflow](./pagination-reflow.md) | Shared native paging styles, canonical applied query authority and bounded Crawl metric labels | Active |
| [Keyboard Content Entry](./keyboard-content-entry.md) | Visible first-keyboard main access without changing routes, drafts or modal ownership | Active |
| [Reduced Motion Feedback](./reduced-motion-feedback.md) | Live CSS motion preference with readable pending work and current progress | Active |
| [Crawl Recovery Presentation](./crawl-recovery-presentation.md) | Current Task/helper operation ownership, bounded observations, native contrast and recovery workflows | Active |
| [Manual Form Reflow](./manual-form-reflow.md) | Native create/edit fields, feedback and actions at narrow enlarged text without lost state | Active |
| [Job Detail Evidence](./job-detail-evidence.md) | Posting-first provenance, governed field states, Manual ownership, section focus and read recovery | Active |
| [Job Browser Search](../backend/job-browser-search.md) | Layered scope, contextual facets, selector behavior, pagination, and same-tab restoration | Active |
| [Browser Search History](./browser-search-history.md) | Versioned local submitted-search history with draft-only restoration and storage failure handling | Active |
| [Browser Saved Searches](./browser-saved-searches.md) | Named complete local criteria, applied/draft ownership, explicit restoration and truthful persistence failures | Active |
| [Browser Session Restoration](./browser-session-restoration.md) | Successful scope/mode identity, explicit route precedence and complete editable failed restoration | Active |
| [Browser Filter Recovery and Reflow](./browser-filter-recovery-reflow.md) | Actual Employment facet IDs, local no-match recovery and complete narrow selected/hierarchical labels | Active |
| [Browser Result Read Recovery](./browser-result-read-recovery.md) | Unknown/zero metrics, mounted retained cards, exact submitted read retry and later draft/focus ownership | Active |
| [Browser Card Readability](./browser-card-readability.md) | Complete posting facts, shared separator word wrapping, visible detail action and native inspect return | Active |
| [Posting Date Presentation](./posted-date-presentation.md) | Supplied date/clock/timezone evidence, shared card/detail/Related semantics and native timezone invariance | Active |
| [Job Deadline Evidence](./job-deadline-evidence.md) | Validated deadline precision, authoritative expiry status and native detail recovery | Active |
| [Browser Draft Action Focus](./browser-draft-action-focus.md) | Native clear/discard, readonly pending search, single-flight draft actions and owned settlement handoff | Active |
| [Keyboard Composition](./keyboard-composition.md) | Native IME and229 input keys, explicit search/Company/page continuation and browser evidence | Active |
| [Editable Field Boundaries](./editable-field-boundaries.md) | Composited input contrast, low-specificity shared tokens, native focus and current create/edit/search flows | Active |
| [Selected Controls in Forced Colors](./selected-control-forced-colors.md) | Visible native-adjusted current-page markers, selected Source/pressed text cues and explicit workflows | Active |
| [Scheduler Source Keyboard](./scheduler-source-keyboard.md) | Manual tab activation, responsive orientation, stable Source focus and labelled read/operations panels | Active |
| [Actual Browser Zoom Verification](./browser-zoom-verification.md) | Isolated automatic page zoom, native receipts/capture, core, operational/Scheduler workflows and Company read/modal recovery at100/200/400% | Active |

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
