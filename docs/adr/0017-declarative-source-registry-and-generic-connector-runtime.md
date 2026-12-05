---
status: accepted
---

# Use a Declarative SourceSpec Registry, Generic Connector Runtime, and Slug-Format Database Constraints

To scale external job collection from 5 to 30+ Hong Kong job boards, public/tech ecosystem portals, and recruitment agency websites without duplicating ~20 boilerplate integration points per Source, we centralize Source metadata in a single declarative `SourceSpec` registry (`backend/app/sources/registry.py`), execute newly onboarded Sources through a shared `SourceConnector` + `generic_source_flows` Prefect runtime (supporting both HTTP-only connectors and Playwright browser-backed connectors with `GlobalBrowserWorkerBudgetCoordinator` and `manual_action_required` recovery), replace the five hardcoded PostgreSQL `source_site IN (...)` CHECK constraints with a slug-format CHECK constraint (`^[a-z][a-z0-9_]{1,31}$`) while preserving strict application-layer allowlist validation, and serve enriched source metadata (including `Source Group`, browser-backed flag, agency hint, pacing presets, and proxy policies) over `GET /api/capabilities` so the frontend renders grouped source controls dynamically.

## Considered Options

- **Per-Source Boilerplate Expansion**: Copy the standalone script / dedicated Prefect flow pattern, extend all 5 PostgreSQL `source_site IN (...)` CHECK constraints on every addition, and maintain hardcoded source arrays across 8 frontend files. Rejected because onboarding 25 new Sources (plus future recruitment agencies) creates severe drift risk, unnecessary Alembic migrations for every new agency, and unmanageable flat UI lists.
- **Collapse Multiple Sites Into One Composite Source (e.g., one `agencies` or `hkstp` super-source)**: Rejected because it violates `CONTEXT.md`'s core invariant that each external platform owns an independent `Source Taxonomy`, couples unrelated WAF/pacing profiles, and breaks single-Source pause/recovery boundaries (ADR-0010, ADR-0016).
- **Declarative `SourceSpec` Registry + Generic Connector Runtime + Slug CHECK + Dynamic Capabilities UI (chosen)**: Keeps every external platform as an independent `Source` with its own `Source Taxonomy`, cuts new-Source onboarding to one connector module + one `SourceSpec` entry, preserves universal `listing → detail` `Dispatch Plan` and `Backlog Snapshot` semantics (using zero-HTTP **Feed-Hydrated Detail** for feed-complete sources), and allows onboarding future recruitment agencies with zero Alembic migrations and zero frontend edits.

## Consequences

- All legacy Sources (`jobsdb`, `ctgoodjobs`, `offertoday`, `jobstreet_sg`, `linkedin`) continue running their battle-tested specialized runners while deriving shared metadata (`source_sites`, `crawl_modes`, pacing, proxy policies, URLs, default country codes) from `ALL_SOURCE_SPECS`.
- All newly onboarded generic Sources run through `generic_source_flows.py`, automatically inheriting `IsolatedWorkerPoolCoordinator`, `SourceProxyRuntime`, `ScraperPacingSettingsService`, `BatchedMeilisearchSyncBuffer` (25-item flush + guaranteed `finally` flush), `JobIngestService`, and `CanonicalEmployerService`.
- HTTP-only generic Sources (including Open Data JSON feeds, public JSON APIs, SSR HTML portals, and `python-jobspy`-backed boards) never consume slots from `GlobalBrowserWorkerBudgetCoordinator`; browser-backed generic Sources run through `GenericBrowserSourceRunner` and release their browser slot immediately on `ManualActionRequiredError`, cancellation, or error.
- Recruitment agency connectors inherit from `RecruitmentAgencyConnector`, attributing `company_name` to the canonical agency brand (`employer_kind="agency"` under ADR-0012), mapping disciplines strictly to `Source Classification` (never `company.industry`), and preserving consultant/reference metadata in `raw_data`.
- Application layers (Pydantic contracts, FastAPI routes, `is_supported_source_site`) remain the authoritative source allowlist; PostgreSQL enforces structural slug integrity (`^[a-z][a-z0-9_]{1,31}$`) so schema migrations are no longer coupled to onboarding another agency website.
