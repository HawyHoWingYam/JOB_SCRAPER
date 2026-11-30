# Typed Frontend Foundation and UI Component System

## Purpose

Upgrade the existing Vite and React 19 SPA incrementally using TypeScript (`allowJs`), OpenAPI-generated types and hooks from FastAPI, TanStack Query/Router/Table/Virtual, and shadcn/ui + Tailwind CSS v4 to eliminate untyped monoliths, manual polling/abort plumbing, brittle decoders, and 7,100 lines of global CSS without introducing Next.js or NestJS.

## ADDED Requirements

### Requirement: Vite React 19 SPA Upgrade and FastAPI-to-TypeScript Code Generation
The frontend MUST upgrade the existing Vite + React 19 SPA in place (without adopting Next.js SSR or a NestJS BFF per `ADR-0014`) using `TypeScript` (`allowJs: true`) and MUST generate typed DTOs and query hooks from FastAPI `/openapi.json` via `openapi-typescript` (`openapi-fetch` / `openapi-react-query`), retiring manual payload decoders.

#### Scenario: Backend adds new domain fields such as `company_industry_code` or `normalized_monthly_salary_min`
- **WHEN** the developer runs `npm run generate:api` against FastAPI's OpenAPI schema and executes `tsc --noEmit`
- **THEN** all TypeScript hooks and workspace views receive compile-time type checking for the updated request/response DTOs without manual runtime decoder updates or a Node.js BFF layer

### Requirement: TanStack Server-State, Routing, and Virtualized Grid Infrastructure
Migrated workspaces MUST use `@tanstack/react-query` for caching, cancellation, and smart polling; `@tanstack/react-router` with `createHashHistory()` for typed URL params, legacy hash redirects, and `useBlocker`; and `@tanstack/react-table` + `@tanstack/react-virtual` for virtualized job and employer lists.

#### Scenario: Polling an active AI run and navigating away with an unsaved manual job draft
- **WHEN** an AI enrichment run transitions to `completed` while the user is viewing `AI & Leads`
- **THEN** TanStack Query automatically stops polling without custom `setInterval` or visibility boilerplate
- **AND** attempting to navigate away from a dirty manual job drawer invokes `useBlocker` cleanly without custom `window.location.hash` `replaceState` hacks

### Requirement: Accessible `shadcn/ui` and Tailwind CSS v4 Design System
New and migrated views MUST use `shadcn/ui` primitives (`Command`, `Sheet`, `Dialog`, `Tabs`, `Badge`, `Button` variants `primary`/`secondary`/`ghost`/`danger`, `Switch`) styled with Tailwind CSS v4 tokens, establishing distinct visual hierarchy and progressively deleting the 7,100 LOC of unscoped legacy `.css` files.

#### Scenario: Selecting multiple Skills or Company Industries in a filter combobox
- **WHEN** a user opens the Skill, Category, or 2-level Company Industry facet selector in `Jobs`
- **THEN** the UI renders a unified keyboard-accessible `shadcn/ui` `Command` combobox rather than divergent `<select multiple>` or ad-hoc checkbox lists
