# Design: Stage 3 — JobStreet Singapore (`sg.jobstreet.com`) & Multi-Region / Multi-Currency Corpus Support

## Context

`hk.jobsdb.com` and `sg.jobstreet.com` share SEEK's unified APAC `houston` platform. However, the existing backend assumes a Hong Kong-only universe across `source_identity.py`, 5 SQL `CheckConstraint`s, `salary_currency.py`, `jobs.py` (`salary_currency == "HKD"`), `location_normalizer.py`, and ~20 hardcoded `("jobsdb", "ctgoodjobs", "offertoday")` registries, while lacking a cross-source `Canonical Employer` layer and relying on an unused 19,976-line 5-level `hsic_v2.json` file.

## Goals / Non-Goals

**Goals:**
- Share 90%–95% of SEEK code between `jobsdb` and `jobstreet_sg` through `SeekSiteConfig`.
- Eliminate multinational `advertiser.id` collisions via mandatory `<source_site>:` prefixing while grouping source companies globally under `Canonical Employer` (`direct | agency`) with a curated 2-level bilingual `Company Industry Taxonomy` (`ADR-0008`, `ADR-0012`) and non-destructive cross-source duplicate folding.
- Separate `Source Salary Currency` from `Effective Salary Currency` (`currency_inferred` + bare-`$` outlier guard) and project `Normalized Monthly Salary` (`annual / 12`) alongside `HK`/`SG` country & region normalization across PostgreSQL and Meilisearch (`ADR-0007`, `ADR-0013`).

**Non-Goals:**
- Real-time FX currency conversion between HKD and SGD (keep salary windows strictly same-currency so raw employer numbers are never distorted by stale exchange rates).
- Onboarding other SEEK markets (`MY-Main`, `ID-Main`, `AU-Main`) in this stage—though `SeekSiteConfig` makes them trivial config entries later.

## Decisions

1. **Shared `backend/app/sources/seek/` Package**:
   - Move parameterized SEEK request builders, `SEEK_REDUX_DATA` parsers, canonical job builders, classification adapters, and `SeekSourceEvidenceAdapter` into `backend/app/sources/seek/`, with thin re-exports in `backend/app/sources/jobsdb/` so existing imports and tests keep passing.
   - Define `SEEK_SITES = {"jobsdb": SeekSiteConfig(...), "jobstreet_sg": SeekSiteConfig(...)}`.
2. **Global `Canonical Employer`, Two-Level `Company Industry` & Agency Separation (`ADR-0008`, `ADR-0012`)**:
   - Each Source retains its immutable prefixed `Company` row (`jobstreet_sg:998877`, `ctgoodjobs:...`, `linkedin:...`), linked via `companies.canonical_employer_id` to one global `Canonical Employer` (merging HK and SG branches of a multinational while jobs keep their own `country_code`).
   - Seed a curated 2-level bilingual modern job-market `Company Industry Taxonomy` (~18 L1 sectors, ~70 L2 sub-sectors) on `Canonical Employer` and retire `backend/app/data/hsic_v2.json` and any blocking `Company Industry Review Item` queue. Operator overrides take effect immediately.
   - Store `employer_kind` (`direct | agency`) on `Canonical Employer` (bootstrapped with known HK/SG agency patterns + operator/AI updates in Stage 4); when `employer_kind == "agency"`, Meilisearch omits staffing industry from client-vacancy industry facets and exposes a 1-click **"Direct Employers Only"** filter.
   - Job search folds cross-source `Suspected Duplicate Association` items behind the primary card (exposing linked alternate sources without deleting source rows).
3. **`Source` vs `Effective` Salary Currency & `Normalized Monthly Salary` (`ADR-0007`, `ADR-0013`)**:
   - Raw `salary_min`, `salary_max`, `salary_period`, and `salary_currency` (`Source Salary Currency`) remain untouched; bare `$` without an explicit regional prefix (`HK$`, `S$`, `US$`, `HKD`, `SGD`, `USD`) stores `salary_currency = NULL`.
   - Derived columns `effective_salary_currency` + `currency_inferred: bool` inherit `salary_currency` (`currency_inferred = false`) when explicit, or infer local currency (`HKD` on HK sources, `SGD` on SG sources) with `currency_inferred = true` ONLY when bare `$` passes a high-value outlier guard (withholding inference -> `effective_salary_currency = NULL, currency_inferred = false` for ambiguous bare-`$` USD-style packages).
   - Derived columns `normalized_monthly_salary_min` / `normalized_monthly_salary_max` normalize explicit pay periods (`annual / 12`, `monthly * 1`) for apples-to-apples monthly filtering within one selected `effective_salary_currency`.
4. **Centralized Source Registry**:
   - Consolidate scattered hardcoded 3-source tuples across `source_sites.py`, `domain.py`, `crawl_modes.py`, `crawl_control/contracts.py`, `scraper_pacing_settings_service.py`, and `job_urls.py` onto a single authoritative `SUPPORTED_SOURCE_SITES` registry so Stage 5 (`linkedin`) adds only one entry.

```text
  [SeekSiteConfig]
     +-- jobsdb       (hk.jobsdb.com, HK-Main, en-HK, HKD, profile/jobsdb)
     +-- jobstreet_sg (sg.jobstreet.com, SG-Main, en-SG, SGD, profile/jobstreet_sg)
           |
           v
  [Shared SeekPlatformAdapter + Stage 2 StealthHttpTransport]
           |
           v
  [source_identity.py: jobstreet_sg:<id>] --> [Company -> CanonicalEmployer (direct|agency, L1/L2 Industry)]
           |
           v
  [Postgres + Meilisearch: country_code, effective_salary_currency, normalized_monthly_salary, employer_kind]
```

## Risks / Trade-offs

- **Risk**: SEEK SG may expose slightly different active top-level classification IDs than SEEK HK.
  - *Mitigation*: Run live classification discovery/smoke sync against `sg.jobstreet.com` during `synchronize_source_classifications_on_startup()` and store SG's own `jobstreet_sg:<id>` rows in `source_classifications`.
- **Risk**: `backend/app/job_intelligence/source_attributes/rebuild.py:465-503` uses an `if source_site == "jobsdb" ... else: OfferTodaySourceEvidenceAdapter` fallback that would silently misparse `jobstreet_sg`.
  - *Mitigation*: Replace `if/else` with an explicit adapter dispatch map keyed by `source_site` that raises `KeyError` on unknown sources.
- **Risk**: Heuristic name matching for `Canonical Employer` could occasionally over-merge two unrelated SMEs with similar names.
  - *Mitigation*: Auto-link only on normalized exact name + verified domain/brand match, keep source `Company` rows non-destructive, and allow operator split/reassign at any time.
