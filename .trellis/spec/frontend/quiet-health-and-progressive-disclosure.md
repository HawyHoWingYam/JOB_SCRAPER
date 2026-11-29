# Quiet Health and Progressive Disclosure UI Guidelines

> Supersedes legacy defensive-disclaimer, permanent read-telemetry strip, and manual review-checkbox lockout patterns across `.trellis/spec/frontend/*-read-recovery.md` and `company-run-outcomes.md` per OpenSpec Stage 6 and `ADR-0014`.

## Core Principles

1. **Quiet Health by Default**:
   - When API reads and background workers succeed normally, render workspace content immediately with **zero** healthy status banners (`"Operational overview: Current"`), zero population disclaimer paragraphs, and zero visible request/diagnostic IDs.
   - Surface alerts **only** on real exceptions (network/API failure, blocked crawl, unreadable encrypted secret), always paired with a plain-language reason and a 1-click **Retry** action.
2. **Progressive Disclosure**:
   - Keep everyday labels concise and human-readable (`Source Categories`, `Skill Match Rate`, `Export CSV`, `Direct Employers Only`).
   - Tuck low-level metadata (`Diagnostic ID`, `X-Request-ID`, frozen `CrawlDispatchPlan` fingerprints, raw source payload JSON, evidence hashes) inside a collapsed-by-default **Technical Details** `Collapsible` section.
3. **Never Lock Out Research During Background Operations**:
   - Active AI enrichment runs or crawl jobs MUST NEVER disable search inputs, filter rails, or navigation in `Jobs` or `Companies`.
   - Never gate operator actions behind manual acknowledgement checkboxes such as `"I have reviewed current runs"`. Rely on automatic idempotent reconciliation and server-side state instead.
4. **Instant, Keyboard-Friendly Research Flows**:
   - Debounced instant facet filtering in `Jobs` (no mandatory scroll-to-top `New search` click).
   - Master-Detail split preview with `J`/`K` keyboard stepping, clickable Company and Skill chips, 1-click **Enrich This Job**, and slide-over `Sheet` drawers for `+ Add Job` / `Edit Job`.
5. **Typed Stack (`ADR-0014`)**:
   - Keep `Vite + React 19` SPA with `TypeScript (allowJs: true)` strict mode on all `.ts`/`.tsx` files.
   - Generate all DTOs from FastAPI `/openapi.json` (`npm run generate:api` -> `src/api/generated/schema.d.ts`).
   - Use `@tanstack/react-query`, `@tanstack/react-router` (`createHashHistory`), `@tanstack/react-table`, `@tanstack/react-virtual`, and `shadcn/ui` + `Tailwind CSS v4` tokens (`@layer` scoped cleanly during Strangler-Fig migration).
