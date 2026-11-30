# Multi-Region and Multi-Currency Corpus Contracts

## Purpose

Ensure multi-country job ingestion across Hong Kong and Singapore prevents cross-source ID collisions, groups employers under global Canonical Employers with a curated two-level bilingual Company Industry taxonomy and agency separation, separates raw from effective/normalized monthly salaries, and normalizes HK/SG locations cleanly.

## ADDED Requirements

### Requirement: Mandatory Source Prefixing on Compatibility Job and Company IDs
`build_compat_job_id` and `build_compat_company_id` in `backend/app/utils/source_identity.py` MUST prefix all non-legacy-JobsDB sources with `<source_site>:<raw_id>` (`jobstreet_sg:<id>`, `linkedin:<id>`) while preserving unprefixed legacy `jobsdb` IDs for backward compatibility.

#### Scenario: Ingesting a multinational employer present on both JobsDB HK and JobStreet SG
- **WHEN** JobsDB HK ingests an employer with SEEK `advertiser.id = "998877"` (`company_id = "998877"`) and JobStreet SG subsequently ingests the same SEEK `advertiser.id = "998877"`
- **THEN** JobStreet SG writes `company_id = "jobstreet_sg:998877"` with `source_site = "jobstreet_sg"`
- **AND** PostgreSQL accepts both records without raising an `IntegrityError` on `companies_company_id_key`

### Requirement: Global Canonical Employer Grouping and Cross-Source Duplicate Folding
Source-scoped `Company` records MUST link to a global cross-country `Canonical Employer` carrying `employer_kind` (`direct` | `agency`) and shared employer metadata without merging raw source identities, and job search MUST fold cross-source `Suspected Duplicate Association` listings non-destructively.

#### Scenario: Grouping HK and SG branches of a multinational and folding duplicate postings
- **WHEN** the same employer posts jobs on both `jobsdb` (`HK`) and `jobstreet_sg` (`SG`) or posts the same role on `jobsdb` and `ctgoodjobs`
- **THEN** both `Company` rows link to one global `Canonical Employer` while jobs preserve distinct `country_code` values
- **AND** job search folds suspected cross-source duplicates behind one primary card showing alternate source badges without deleting underlying records

### Requirement: Two-Level Bilingual Company Industry Taxonomy and Agency Separation
A curated two-level bilingual `Company Industry Taxonomy` (~18 L1 / ~70 L2) MUST replace 5-level `hsic_v2.json` on `Canonical Employers` without a blocking review queue, remain operator-overridable, and MUST NOT propagate a `Recruitment Agency`'s staffing sector onto client vacancies.

#### Scenario: Filtering jobs by Company Industry with Direct Employers Only enabled
- **WHEN** a recruitment agency (`employer_kind = "agency"`) posts an engineering role and a user filters by `Company Industry` or toggles `Direct Employers Only`
- **THEN** the agency's staffing industry does not pollute client-vacancy industry facets and `Direct Employers Only` excludes agency postings immediately
- **AND** operator industry or `employer_kind` overrides apply immediately with zero blocking review queue

### Requirement: Widened Multi-Source Database Constraints
An Alembic migration MUST widen the 5 PostgreSQL `source_site` `CheckConstraint`s (`source_classifications`, `crawl_dispatch_plans`, `job_source_attribute_projections`, `job_source_classification_paths`, `job_source_employment_labels`) to allow `jobstreet_sg` and `linkedin`, and `job_urls.py` MUST build `https://sg.jobstreet.com/job/{raw_id}`.

#### Scenario: Persisting JobStreet SG classification paths and dispatch plans
- **WHEN** a `jobstreet_sg` crawl plan is authored and its collected jobs project `JobSourceClassificationPath` and `JobSourceEmploymentLabel` rows
- **THEN** PostgreSQL commits all rows cleanly and `build_job_url("jobstreet_sg", "jobstreet_sg:12345")` returns `"https://sg.jobstreet.com/job/12345"`

### Requirement: Source vs Effective Salary Currency and Bare-Dollar Outlier Guard
`salary_currency.py` MUST recognize `"S$"` and ISO-prefixed `"SGD ..."` while leaving `salary_currency` (`Source Salary Currency`) `NULL` for bare `$`; jobs MUST project `effective_salary_currency` and `currency_inferred`, inferring local currency (`HKD`/`SGD`) only when unambiguous and withholding inference on bare-`$` high-value outliers.

#### Scenario: Parsing explicit SGD, unambiguous bare-dollar SGD, and ambiguous bare-dollar outliers
- **WHEN** JobStreet SG reports `"S$5,000 - S$7,000 per month"`, `"$5,000 - $7,000 per month"`, and an ambiguous bare-`$` high-value USD-style outlier package
- **THEN** explicit `"S$"` sets `salary_currency="SGD"` and `currency_inferred=false`, unambiguous bare `$` keeps `salary_currency=NULL` with `effective_salary_currency="SGD"` and `currency_inferred=true`, and the outlier withholds local inference (`effective_salary_currency=NULL`, `currency_inferred=false`)

### Requirement: Normalized Monthly Salary Filtering Without Cross-Currency Conversion
Jobs MUST preserve raw `salary_min`, `salary_max`, and `salary_period` untouched while projecting `normalized_monthly_salary_min` and `normalized_monthly_salary_max` (e.g. `annual / 12`), and search filters MUST evaluate monthly bounds strictly within a selected `effective_salary_currency` without FX conversion.

#### Scenario: Comparing annual and monthly SGD postings on one monthly scale
- **WHEN** Job A states `"S$5,000 - S$6,000 per month"` and Job B states `"SGD 72,000 - 84,000 per annum"` and a user filters `effective_salary_currency="SGD"` and monthly minimum `5500`
- **THEN** both jobs retain their raw `salary_min/max/period` values while projecting `normalized_monthly_salary_min/max` (`5000..6000` and `6000..7000`)
- **AND** Meilisearch and PostgreSQL return both matching `SGD` jobs without mixing `HKD` postings or applying FX conversion

### Requirement: Country-Aware Location Normalization (`HK` and `SG`)
Jobs MUST persist and index a normalized `country_code` (`HK`, `SG`, etc.) derived from source metadata (`locations[0].countryCode` or source default), and `location_normalizer.py` MUST classify Singapore regions (`Central`, `East`, `North`, `North-East`, `West`, `Islandwide`) rather than collapsing them into `"Other"`.

#### Scenario: Normalizing a Singapore job location
- **WHEN** a JobStreet SG job has `location = "Jurong East, West"` and `countryCode = "SG"`
- **THEN** the normalizer stores `country_code = "SG"` and region `"West"` so users can filter by Country (`SG`) and Singapore regions in the `Jobs` workspace
