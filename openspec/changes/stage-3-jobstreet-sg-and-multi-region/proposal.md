# Proposal: Stage 3 — JobStreet Singapore (`sg.jobstreet.com`) & Multi-Region / Multi-Currency Corpus Support

## Why

Expanding coverage to Singapore via **JobStreet Singapore (`sg.jobstreet.com`)** has exceptional engineering leverage because SEEK unified `hk.jobsdb.com` and `sg.jobstreet.com` onto the exact same SEEK APAC `houston` platform (`/api/jobsearch/v5/search`, identical 25 numeric classifications, identical `window.SEEK_REDUX_DATA` detail pages, and identical Cloudflare WAF)—meaning **90%–95% of JobsDB code can be parameterized and shared**.

However, direct codebase inspection and domain modeling (`ADR-0007`, `ADR-0008`, `ADR-0012`, `ADR-0013`) revealed **5 critical multi-region/multi-currency/employer traps** that would break ingest, distort salaries, or fragment companies if ignored:

1. **Global Unique ID Collision & Fragmented Multinationals (`IntegrityError`)**: `jobs.job_id` and `companies.company_id` enforce global `unique=True`, yet `build_compat_job_id` and `build_compat_company_id` (`backend/app/utils/source_identity.py:20-38`) only prefix `ctgoodjobs:`. Multinational employers (DBS, Shopee, Standard Chartered) share SEEK `advertiser.id` values across HK and SG—causing `companies_company_id_key` crashes without `<source_site>:` prefixing—while isolating rows without an upper-level `Canonical Employer` duplicates descriptions, industry labels, and cross-source vacancies.
2. **Legacy 5-Level HSIC & Agency Industry Pollution**: `backend/app/data/hsic_v2.json` (19,976 lines) and a blocking review-queue workflow are over-granular for job-market search, and recruitment agencies (Michael Page, Hays) posting client roles pollute business-sector filters unless separated via `employer_kind`.
3. **Hardcoded `source_site` DB Constraints & Registries**: Five PostgreSQL `CheckConstraint`s (`source_classifications`, `crawl_dispatch_plans`, `job_source_attribute_projections`, `job_source_classification_paths`, `job_source_employment_labels`) and ~20 backend/frontend source lists hardcode `('jobsdb', 'ctgoodjobs', 'offertoday')`.
4. **SGD / `S$`, Bare `$`, & Annual vs Monthly Salary Traps**: `salary_currency.py:17` misses `"S$"` and ISO-prefixed `"SGD 4,000 - 6,000"`; JobStreet SG emits bare `"$4,000 - $6,000 per month"` (which must never overwrite raw `Source Salary Currency` or blindly mislabel ambiguous bare-`$` USD-style annual outliers); `jobs.py:379-385` hardcodes `Job.salary_currency == "HKD"`; and annual vs monthly postings are incomparable without a derived monthly projection.
5. **Hong Kong-Only Location Normalizer**: `location_normalizer.py` maps all non-HK strings (`Singapore`, `Central`, `Jurong East`) into `"Other"`.

## What Changes

- **Parameterized `SeekPlatformAdapter` (~90–95% Reuse)**: Extract a shared SEEK engine (`SeekSiteConfig` + parameterized `request.py`, `parsers.py`, `contracts.py`, classification adapter, `SeekSourceEvidenceAdapter`, and `StealthHttpTransport` integration) powering both `jobsdb` (`HK-Main`, `en-HK`) and `jobstreet_sg` (`SG-Main`, `en-SG`), with isolated browser profiles and `"you are unable to access jobstreet.com"` block markers.
- **Global `Canonical Employer`, Two-Level `Company Industry` & Duplicate Folding (`ADR-0008`, `ADR-0012`)**: Prefix all non-legacy-`jobsdb` IDs (`jobstreet_sg:<id>`, `linkedin:<id>`); introduce `canonical_employers` (merging HK/SG multinational branches while keeping jobs distinguished by `country_code`) with `employer_kind` (`direct | agency`), curated 2-level bilingual `Company Industry Taxonomy` (~18 L1 / ~70 L2, retiring `hsic_v2.json` and blocking review queues, never propagating agency staffing sector onto client jobs), operator overrides, and non-destructive cross-source `Suspected Duplicate Association` folding in job search.
- **Schema & Multi-Currency / Normalized Monthly Salary Support (`ADR-0007`, `ADR-0013`)**: Widen all 5 `source_site` `CheckConstraint`s; parse `"S$"` and ISO-prefixed `"SGD ..."`; keep raw `salary_min/max/period` and `salary_currency` (`Source Salary Currency`, bare `$` stays `NULL`); project `effective_salary_currency` + `currency_inferred` (withholding local inference on bare-`$` high-value USD-style outliers) and `normalized_monthly_salary_min/max` (`annual / 12`) indexed in PostgreSQL and Meilisearch; extend `location_normalizer.py` with `HK`/`SG` country & region mapping.
- **Typed Frontend & Control-Plane Registration (`ADR-0014`)**: Register `jobstreet_sg`, `SG`/`SGD` facets, 2-level `Company Industry`, and **"Direct Employers Only"** filtering across the centralized backend registry and the `.tsx` `Jobs` & `Companies` workspaces built after Stage 1.

## Capabilities

### New Capabilities
- `sources/seek-jobstreet-sg`: Governs the shared parameterized SEEK platform adapter powering both `jobsdb` (`HK-Main`) and `jobstreet_sg` (`SG-Main`) over Stage 2's stealth transport and sticky residential proxy policy.
- `corpus/multi-region-and-currency`: Governs source-namespaced compatibility IDs, global `Canonical Employer` grouping (`direct | agency`), 2-level bilingual `Company Industry Taxonomy`, cross-source duplicate folding, widened multi-source schema constraints, `Source` vs `Effective` salary currency + `Normalized Monthly Salary` filtering, and HK/SG country-aware location normalization.

### Modified Capabilities
None (initial capability baseline).

## Impact

- **Affected Code**: `backend/alembic/versions/` (new migration), `backend/app/sources/seek/`, `backend/app/models/` (`canonical_employers`, `company_industries`, `jobs`, `companies`), retirement of `backend/app/data/hsic_v2.json`, `backend/app/utils/{source_identity,salary_currency,data_mapper,location_normalizer,job_urls}.py`, `backend/app/scraper/access_block.py`, `backend/app/services/source_sites.py`, `backend/app/crawl_control/*`, `backend/app/api/jobs*` & Meilisearch sync, and typed `.tsx` `Jobs`/`Companies` workspaces + source registries.
- **Out of Scope**: `PydanticAI` automated employer enrichment & Prefect migration (Stage 4), LinkedIn Jobs & Posts (Stage 5), and remaining Collection/AI & Leads frontend slices (Stage 6 Slices 2–3).
