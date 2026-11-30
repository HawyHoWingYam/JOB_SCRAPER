# Tasks

## 1. Alembic Multi-Source, Canonical Employer, Industry & Salary Migration

- [ ] 1.1 Create Alembic migration widening the 5 `source_site` `CheckConstraint`s (`source_classifications`, `crawl_dispatch_plans`, `job_source_attribute_projections`, `job_source_classification_paths`, `job_source_employment_labels`) to allow `jobstreet_sg` and `linkedin`, adding `country_code` index support on `jobs`, adding `canonical_employers` (`employer_kind`, `primary_industry_code`, `industry_override_by_operator`, `ai_description`) + `companies.canonical_employer_id`, seeding the curated 2-level bilingual `company_industries` taxonomy (~18 L1 / ~70 L2), and adding `effective_salary_currency`, `currency_inferred`, `normalized_monthly_salary_min`, and `normalized_monthly_salary_max` on `jobs`
- [ ] 1.2 Retire unused 5-level `backend/app/data/hsic_v2.json` and any blocking `Company Industry Review Item` assumptions; update `build_compat_job_id` and `build_compat_company_id` in `backend/app/utils/source_identity.py` to prefix all sources where `source_site != "jobsdb"` with `<source_site>:<raw_id>`, adding collision regression tests for shared SEEK `advertiser.id` across HK and SG
- [ ] 1.3 Implement `CanonicalEmployer` grouping/linking across Sources and countries (`HK`/`SG`), agency detection bootstrap (`direct | agency`), operator industry/`employer_kind` override endpoints, and non-destructive cross-source `Suspected Duplicate Association` folding in job search responses
- [ ] 1.4 Consolidate hardcoded 3-source tuples across `source_sites.py`, `source_classifications/domain.py`, `crawl_modes.py`, `crawl_control/contracts.py`, `dispatch_plan_contracts.py`, `listing_runtime.py`, `task_control_board_service.py`, `crawl_job_repository.py`, `scraper_pacing_settings_service.py`, `job_urls.py`, and `source_attributes/rebuild.py`

## 2. Shared SEEK Platform Adapter (`jobsdb` + `jobstreet_sg`)

- [ ] 2.1 Extract `SeekSiteConfig` and shared SEEK listing/detail/evidence/classification logic into `backend/app/sources/seek/`, keeping backward-compatible re-exports in `backend/app/sources/jobsdb/`
- [ ] 2.2 Register `jobstreet_sg` (`https://sg.jobstreet.com`, `siteKey=SG-Main`, `locale=en-SG`, isolated profile dir, sticky residential proxy policy) and add `"you are unable to access jobstreet.com"` to `_SOURCE_BLOCK_MARKERS` in `backend/app/scraper/access_block.py`
- [ ] 2.3 Wire `jobstreet_sg` into startup classification synchronization and add live smoke verification for `sg.jobstreet.com` listing & detail parsing

## 3. Multi-Currency (`Source` vs `Effective` + `Normalized Monthly`), Regions & Typed UI Wiring

- [ ] 3.1 Update `backend/app/utils/salary_currency.py` and `data_mapper.py` to parse `"S$"`, `"A$"`, `"CA$"`, and ISO-prefixed ranges (`"SGD 4,000 - 6,000"`), keep bare `$` as `salary_currency = NULL`, project `effective_salary_currency` + `currency_inferred` with bare-`$` high-value outlier guard, and project `normalized_monthly_salary_min/max` (`annual / 12`) while preserving raw salary columns untouched
- [ ] 3.2 Replace hardcoded `Job.salary_currency == "HKD"` filtering in search schemas/queries and Meilisearch filters with explicit `effective_salary_currency` + `normalized_monthly_salary` bounds, `company_industry_code` (excluding `agency` staffing sector on client vacancies), and `employer_kind` (`direct` only toggle)
- [ ] 3.3 Extend `backend/app/utils/location_normalizer.py` with `country_code` (`HK`, `SG`) and Singapore planning region normalization, syncing `country_code`, `canonical_employer_id`, `employer_kind`, `company_industry_code`, `effective_salary_currency`, `currency_inferred`, and `normalized_monthly_salary_*` to Meilisearch
- [ ] 3.4 Regenerate frontend OpenAPI types (`npm run generate:api`) and wire `jobstreet_sg`, `SG`/`SGD`, 2-level `Company Industry`, `Direct Employers Only`, inferred-currency indicator, and cross-source duplicate folding into the `.tsx` `Jobs` & `Companies` workspaces (built after Stage 1 per ADR-0014) plus minimal legacy collection source registry parity; run full `pytest`, `vitest`, `tsc --noEmit`, and `alembic upgrade head` verification
