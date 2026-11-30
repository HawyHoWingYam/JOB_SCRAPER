# Proposal: Stage 6 — Holistic Frontend UI/UX Overhaul (5 Cohesive Workspaces + Vite React 19, TypeScript, OpenAPI Codegen, TanStack & shadcn/ui)

## Why

Despite 239+ prior micro-polish tasks (`10-07-ui-ux-improvement-program`), daily operation of the frontend remains exhausting and unintuitive because past polish optimized for defensive contract disclaimers rather than human ergonomics, while the underlying architecture stayed 52,000 LOC of untyped JavaScript and 7,100 LOC of unscoped CSS:

1. **Fragmented Navigation & Broken Entity Flows**: `Sidebar.jsx` brands the multi-source platform as `JobsDB Ops` and scatters two personas (Research vs. System Ops) across 9 flat tabs—splitting Collection across 4 pages (`Scheduler`, `Crawl Tasks`, `OfferToday Keywords` [where toggling a keyword requires downloading and re-uploading a CSV!], and `Settings -> Scraper Pacing`) and AI across 3 pages (where active Company AI runs **disable** the Companies search box!). In `JobDetailModal.jsx`, Company names and Skill tags are non-clickable and missing/stale AI has no 1-click "Enrich this job" button; in `CompanyDetailModal.jsx`, zero linked jobs are shown.
2. **High-Friction `JobBrowser` (1,458 LOC)**: Eight vertically stacked control panels push job cards far below the fold; `FilterPanel` lacks Skill, Company, 2-level Company Industry, Direct-Employers-Only, Country, and Currency/Monthly Salary filters and has no local Apply button (forcing users to scroll back up to click `New search`); Saved/Recent searches only load drafts without executing; everyday searches force multi-layer set-intersection algebra; and reviewing 24 jobs requires 24 modal open/close cycles.
3. **Adversarial Defensive Noise & Jargon**: Raw `CONTEXT.md` terminology (`Canonical Skill Match Coverage`, `Source Classification Paths`, `Immutable authority`, `Finite detail snapshot`), permanent healthy telemetry banners (`Operational overview: Current`), visible `Diagnostic ID`s, and lockout screens demanding **`I have reviewed current runs`** dominate every page.
4. **Untyped Monoliths & Boilerplate**: Zero `.ts`/`.tsx` files, 6 custom `window.location.hash` parsers, dozens of brittle runtime decoders, manual `AbortController`/polling loops across 1,000–1,500-LOC pages, and 7,100 LOC of global CSS with cross-file class leakage.

**Canonical Execution Timing (`ADR-0014`)**: **Slice 0 (Typed Foundation & OpenAPI Codegen)** and **Slice 1 (5-Workspace Shell, `Jobs` Master-Detail Explorer, and `Companies`)** execute **immediately after Stage 1** so Stages 3 (`JobStreet SG`), 4 (`LiteLLM`/`PydanticAI` + `Prefect` + `Company Industry`), and 5 (`LinkedIn` + `Hiring Leads` Inbox) author new UI once in `.tsx`. **Slice 2 (`Collection`)** and **Slice 3 (`AI & Leads`, `Overview`, `Settings`, legacy `.jsx`/`.css` retirement)** execute after Stage 5.

## What Changes

- **UX Spec Reset (Quiet Health & Progressive Disclosure)**: Explicitly supersede over-prescriptive defensive copy, permanent read-telemetry strips, and `"I have reviewed current runs"` manual lockouts with calm, exception-first feedback, plain human terminology, and collapsible *Technical Details* drawers.
- **Locked `Vite + React 19` SPA Stack (`ADR-0014`, No `Next.js` / `NestJS`)**:
  - Upgrade the existing `Vite + React 19` SPA in place with `TypeScript` (`tsconfig.json`, `allowJs: true`) for zero-big-bang Strangler-Fig migration against Python `FastAPI`.
  - Adopt **`openapi-ts/openapi-typescript` (~8.4k★)** + `openapi-fetch` / `openapi-react-query` generating 100% of DTOs and hooks directly from FastAPI `/openapi.json` (retiring manual runtime response decoders).
  - Adopt **`TanStack/query` (~45k★)** (unified caching, cancellation, smart polling, silent retries), **`TanStack/router`** (`createHashHistory` backward compatibility + Zod-validated URL params + `useBlocker`), and **`TanStack/table` + `TanStack/virtual`** (60fps virtualized data lists/tables).
  - Adopt **`shadcn-ui/ui` (~124k★)** + **`Tailwind CSS v4` (~87k★, `@tailwindcss/vite`)** (`Command` comboboxes, `Sheet` slide-over drawers, `Tabs`, `Badge`, `Dialog`, clear button hierarchy) to retire 7,100 LOC of global CSS and split monolithic pages.
- **Consolidate 9 Pages -> 5 Cohesive Workspaces**:
  1. **`Overview`**: Exception-first health across Collection & AI + real `recharts` visualizations.
  2. **`Jobs`**: Sticky Meilisearch bar (Title + Company + Description) + collapsible left Facet Rail (**Country `HK`/`SG`, Source, 2-level Company Industry, 1-click "Direct Employers Only" agency filter, Skill, Company, Category, `Effective Salary Currency` `HKD`/`SGD` + `Normalized Monthly Salary` bounds, Experience, Date, and 1-click Saved/Recent Searches** with instant debounced apply) + virtualized list (with folded cross-source `Suspected Duplicate Association` badges and unobtrusive inferred-currency tags) + right-hand **Master-Detail Split Preview** (`J`/`K` keyboard stepping, clickable Company/Skill chips, **Hiring Contact Evidence** card on `social_post` jobs, 1-click **Enrich This Job**, and slide-over `+ Add Job` drawer).
  3. **`Companies`**: Displays global `Canonical Employers` (grouping cross-source and HK/SG records), keeps search unlocked during active AI runs, shows job counts with 1-click navigation to `Jobs`, and provides inline operator **Company Industry** and **Direct vs Recruitment Agency** overrides (`ADR-0012`).
  4. **`Collection`**: Unified tabbed control plane (`Live & Attention`, `Automations`, `Run History` with Prefect links & collapsible technical drawer, and **`Keywords & Pacing`** featuring **inline switch/add/edit** for OfferToday/LinkedIn keyword packs recording every change to the mutation log while keeping frozen `CrawlDispatchPlan` snapshots immutable per `ADR-0011`, plus CSV bulk import/export and Proxy status).
  5. **`AI & Leads`** + Footer **`Settings`**: Unified Job + `Canonical Employer` AI console (interactive vs 50%-cheaper Batch API mode selector) + **LinkedIn Hiring Posts Lead Inbox** (review, match employer, 1-click promote/dismiss, plus optional `>= 0.90` direct-employer auto-promote toggle per `ADR-0013`).
- **Documentation Closure**: Update `README.md`, `AGENTS.md`, and `CLAUDE.md` to accurately reflect the multi-region, multi-source platform.

## Capabilities

### New Capabilities
- `frontend/typed-foundation-and-ui-system`: Governs the incremental `Vite + React 19` + `TypeScript (allowJs)` upgrade (`ADR-0014`), `openapi-typescript` + `openapi-react-query`, TanStack Query/Router/Table/Virtual, and shadcn/ui + Tailwind CSS v4 architecture replacing untyped monoliths, manual decoders, and global CSS sprawl.
- `frontend/five-workspace-experience`: Governs the consolidated 5-workspace information architecture (`Overview`, `Jobs`, `Companies`, `Collection`, `AI & Leads` + `Settings`), instant facet filtering (including 2-level Industry, Direct Employers Only, and Normalized Monthly Salary), Master-Detail job review with Hiring Contact Evidence and duplicate folding, Canonical Employer overrides, mutation-logged inline keyword management, Lead Inbox triage, and Quiet Health ergonomics.

### Modified Capabilities
None (initial capability baseline).

## Impact

- **Affected Code**: `frontend/package.json`, `frontend/tsconfig.json` (new), `frontend/vite.config.js`, `frontend/src/api/generated/` (OpenAPI codegen), `frontend/src/components/ui/` (`shadcn/ui`), `frontend/src/workspaces/{overview,jobs,companies,collection,aiLeads,settings}/`, backend inline keyword mutation endpoints (`ADR-0011`), removal/replacement of legacy `.jsx`/`.css` monoliths and obsolete defensive-copy specs, and `README.md`.
- **Out of Scope**: Multi-user authentication/RBAC, Next.js SSR, or NestJS BFF (remains a trusted-local single-operator FastAPI + Vite React 19 console per `ADR-0014`).
