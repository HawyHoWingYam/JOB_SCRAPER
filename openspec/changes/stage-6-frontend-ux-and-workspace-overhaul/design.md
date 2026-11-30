# Design: Stage 6 — Holistic Frontend UI/UX Overhaul (5 Cohesive Workspaces + Vite React 19, TypeScript, OpenAPI Codegen, TanStack & shadcn/ui)

## Context

The current frontend (`frontend/src/`) consists of 111 untyped `.js`/`.jsx` product files (18.5k LOC), 107 test files (27.2k LOC), and 16 unscoped `.css` files (7.1k LOC). Because 239+ earlier tasks prioritized defensive server-distrust copy and legalistic disclaimers over workflow design, the core `JobBrowser` stacks 8 control panels above job cards and lacks Skill, Company, 2-level Company Industry, Direct-Employers-Only, Country, and Currency/Monthly Salary filters, Master-Detail preview, and instant facet updates.

## Goals / Non-Goals

**Goals:**
- Deliver a fast, calm, high-density operator workstation modeled around 5 workspaces (`Overview`, `Jobs`, `Companies`, `Collection`, `AI & Leads` + `Settings`).
- Keep `FastAPI` + upgrade `Vite + React 19` in place via Strangler-Fig (`tsconfig.json` `allowJs: true`) onto `openapi-typescript`, `TanStack Query / Router / Table / Virtual`, and `shadcn/ui` + `Tailwind CSS v4` (`ADR-0014`, explicitly rejecting `Next.js` SSR and `NestJS` BFF).
- Execute **Slice 0 + Slice 1 immediately after Stage 1** so Stages 3, 4, and 5 author new UI directly in `.tsx` once, and execute **Slice 2 + Slice 3 after Stage 5**.
- Preserve accessibility fundamentals (keyboard navigation, skip links, focus management, WCAG contrast) via Radix/`shadcn/ui` primitives without cluttering visual layouts with permanent announcement banners.

**Non-Goals:**
- Adopting `Next.js` App Router / Node SSR container or `NestJS` backend (`ADR-0014`).
- Preserving obsolete defensive copy assertions from legacy `.trellis/spec/frontend/*-read-recovery.md` specs (those test assertions are intentionally superseded by behavioral workflow tests).

## Decisions

1. **Target Shell & Jobs Master-Detail Layout**:

```text
+-----------------------------------------------------------------------------+
| SIDEBAR (220px)  | MAIN WORKSPACE: JOBS EXPLORER                            |
+------------------+----------------------------------------------------------+
| [Research]       | [ Search title, company, description... ] [Mode] [+Add]  |
|  * Overview      +------------------+--------------------+------------------+
|  > Jobs          | FACET RAIL 240px | VIRTUALIZED LIST   | DETAIL PREVIEW   |
|  * Companies     | - Country: HK|SG | [Card 1 - Active]  | Senior Python    |
|                  | - Direct Only[x] |   Title / Company  | Acme Corp (Link) |
| [System Ops]     | - Industry L1/L2 |   Salary (~HKD/mo) | HK$60k-80k | HK  |
|  * Collection    | - Source (5)     |   [+1 alt source]  | [Hiring Contact] |
|  * AI & Leads    | - Skills (cmdk)  |   2-line AI sum.   | [Enrich Job]     |
|                  | - Company (cmdk) | [Card 2]           | Skills (clicks)  |
| ---------------- | - Category       | [Card 3]           | Description HTML |
|  * Settings      | - Curr+Mo.Salary | ... (J/K step)     | AI Insights      |
|                  | - Saved Searches |                    | > Tech Details   |
+------------------+------------------+--------------------+------------------+
```

2. **Canonical Strangler-Fig Delivery Slices (`ADR-0014`)**:
   - **Slice 0 — Execute Immediately After Stage 1 (Foundation)**: Add `tsconfig.json` (`allowJs: true`), `tailwindcss` v4 + `@tailwindcss/vite` (scoped cleanly without breaking legacy unmigrated CSS), `shadcn/ui` primitives, `@tanstack/react-query`, `@tanstack/react-router` (`createHashHistory`), and `openapi-typescript` + `openapi-react-query` npm script.
   - **Slice 1 — Execute Immediately After Stage 1 (`App Shell` + `Jobs` + `Companies`)**: Ship the 5-workspace Sidebar with legacy hash redirects, rebuild `Jobs` as the 2-column Facet Rail (ready for Stage 3's Country/Industry/Direct-Only/Monthly-Salary facets, duplicate folding, and Stage 5's `Hiring Contact Evidence` card) + Master-Detail Explorer + `+ Add Job` `Sheet` drawer, and rebuild `Companies` unlocked during AI runs with `Canonical Employer` grouping, company-to-jobs links, and inline operator Industry / Direct-vs-Agency override (`ADR-0008`, `ADR-0012`).
   - **Slice 2 — Execute After Stage 5 (`Collection`)**: Unify `Scheduler`, `Crawl Tasks`, `OfferToday/LinkedIn Keywords` (with mutation-logged inline switch/add/edit APIs + CSV bulk preserving frozen `CrawlDispatchPlan` snapshots per `ADR-0011`), `Scraper Pacing`, and Proxy status into tabbed views under `Collection` with Prefect UI deep links.
   - **Slice 3 — Execute After Stage 5 (`AI & Leads` + `Overview` + `Settings`)**: Merge Job & `Canonical Employer` AI consoles (adding interactive vs Batch API toggle), add the LinkedIn Hiring Posts Lead Inbox tab (default 1-click promote/dismiss + optional `>= 0.90` direct-employer auto-promote toggle per `ADR-0013`), upgrade `Overview` with real `recharts` charts and exception-only alerts, modernize `Settings` (LLM + Proxy + Search + Lead Inbox policy), and retire remaining legacy `.jsx`/`.css` files.

## Risks / Trade-offs

- **Risk**: Many of the 107 existing Vitest files and Playwright E2E specs assert verbatim legacy strings (e.g., `"CSV prepared; download requested"`, `"I have reviewed current runs"`).
  - *Mitigation*: Retire brittle copy-assertion tests per migrated workspace and replace them with semantic workflow tests (`Testing Library` + Playwright E2E verifying real search, filtering, promotion, and recovery outcomes).
- **Risk**: Running Tailwind CSS v4 alongside legacy global stylesheets during incremental migration can cause CSS specificity collisions.
  - *Mitigation*: Use CSS `@layer` boundaries during the transition window, delete each legacy `.css` file as its workspace completes migration, and keep zero legacy `.css` files by Slice 3 completion.
