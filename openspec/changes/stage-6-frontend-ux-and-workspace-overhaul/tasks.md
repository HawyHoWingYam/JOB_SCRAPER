# Tasks

## 1. Slice 0 — Typed Foundation, OpenAPI Codegen & `shadcn/ui` Setup (Execute Immediately After Stage 1 per ADR-0014)

- [ ] 1.1 Configure `frontend/tsconfig.json` (`allowJs: true`, strict mode for `.ts`/`.tsx`) on the existing `Vite + React 19` SPA (no `Next.js` / `NestJS`) and update `frontend/vite.config.js` with `@tailwindcss/vite` (Tailwind CSS v4) and `@/` path alias
- [ ] 1.2 Install `@tanstack/react-query`, `@tanstack/react-router`, `@tanstack/react-table`, `@tanstack/react-virtual`, `openapi-typescript`, `openapi-fetch`, `openapi-react-query`, and `shadcn/ui` primitives (`Button`, `Input`, `Badge`, `Tabs`, `Sheet`, `Dialog`, `Command`, `Switch`, `Collapsible`)
- [ ] 1.3 Add `npm run generate:api` script generating `frontend/src/api/generated/schema.d.ts` from FastAPI `/openapi.json` and wrap `<App />` with `QueryClientProvider` and hash-history `TanStack Router` (preserving legacy hash redirects)
- [ ] 1.4 Document the **Quiet Health & Progressive Disclosure** UI guideline superseding legacy defensive-disclaimer frontend specs

## 2. Slice 1 — 5-Workspace Shell, `Jobs` Master-Detail Explorer & `Companies` (Execute Immediately After Stage 1 per ADR-0014)

- [ ] 2.1 Rebuild `Sidebar` into Dual-Zone 5-Workspace navigation (**Research**: `Overview`, `Jobs`, `Companies` | **System Ops**: `Collection`, `AI & Leads` | Footer: `Settings`), rebranding away from `JobsDB Ops`
- [ ] 2.2 Build `Jobs` workspace (`frontend/src/workspaces/jobs/`): sticky Meilisearch bar (Title + Company + Description) and collapsible left Facet Rail (`Country HK/SG`, `Source`, 2-level `Company Industry`, 1-click `Direct Employers Only` toggle, `Skill` combobox, `Company` combobox, `Category`, `Effective Currency` + `Normalized Monthly Salary` bounds, `Experience`, `Date`, 1-click `Saved/Recent Searches`) with instant debounced apply
- [ ] 2.3 Build virtualized `Jobs` list (`TanStack Table` + `TanStack Virtual`) with folded cross-source duplicate badges and inferred-currency indicators, plus right-hand Master-Detail split preview with `J`/`K` keyboard stepping, clickable Company & Skill chips, `Hiring Contact Evidence` card for `social_post` jobs, 1-click **Enrich This Job**, collapsible *Technical Details*, and `+ Add Job` / `Edit Job` slide-over `Sheet` drawer
- [ ] 2.4 Rebuild `Companies` workspace (`frontend/src/workspaces/companies/`) displaying global `Canonical Employers` (grouped across Sources & HK/SG), keeping search/filters unlocked during active AI runs, showing job counts with 1-click links to `Jobs`, and providing inline operator overrides for 2-level `Company Industry` and `employer_kind` (`direct` | `agency`)

## 3. Slice 2 — Unified `Collection` Control Plane (Execute After Stage 5)

- [ ] 3.1 Consolidate `Scheduler`, `Crawl Tasks`, `OfferToday/LinkedIn Keywords`, `Scraper Pacing`, and Proxy Policy status into tabbed views under `frontend/src/workspaces/collection/` with Prefect Web UI run links and collapsible technical metadata drawers
- [ ] 3.2 Add backend inline keyword mutation endpoints (`PATCH`/`POST`/`DELETE` logging every change to the keyword mutation log while preserving frozen `CrawlDispatchPlan` snapshots per ADR-0011) and inline switch/add/edit UI controls for OfferToday and LinkedIn keyword packs while retaining CSV download/upload for bulk edits

## 4. Slice 3 — `AI & Leads`, `Overview`, `Settings`, Cleanup & Docs (Execute After Stage 5)

- [ ] 4.1 Build unified `AI & Leads` workspace (`frontend/src/workspaces/aiLeads/`) combining Job & `Canonical Employer` AI batch consoles (with interactive vs 50%-cheaper Batch API toggle, eliminating `"I have reviewed current runs"` lockouts) and the **LinkedIn Hiring Posts Lead Inbox** (`Review`, `Match Employer`, `Promote to Jobs`, `Dismiss`, plus opt-in `>= 0.90` direct-employer auto-promote setting toggle per ADR-0013)
- [ ] 4.2 Upgrade `Overview` with exception-first operational cards and visual `recharts` skill/source/region charts, and modernize `Settings` (LLM Providers, Proxy Policy, Search backend, Lead Inbox auto-promote policy)
- [ ] 4.3 Delete retired legacy `.jsx`/`.css` monoliths and hand-written response decoders; update Vitest and Playwright E2E suites to assert behavioral outcomes; update `README.md` to reflect the multi-region, multi-source platform
- [ ] 4.4 Run full frontend verification (`tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`, and core Playwright E2E workflows)
