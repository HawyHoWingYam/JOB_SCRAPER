# Project normalized monthly salary and preserve Hiring Contact Evidence on promoted social posts

Status: accepted

Extending ADR 0007, every Job retains its raw `salary_min`, `salary_max`, and `salary_period` untouched while projecting `normalized_monthly_salary_min` and `normalized_monthly_salary_max` (for example, `annual / 12`) so annual and monthly postings can be filtered on one comparable monthly scale; when a bare `$` salary lacks an explicit regional currency prefix and exhibits an ambiguous high-value outlier profile (such as a bare `$` USD-style annual package on an HK/SG board), local currency inference is withheld (`effective_salary_currency = NULL`, `currency_inferred = false`) rather than mislabeled as HKD or SGD. Separately, extending ADR 0009, `Social Hiring Leads` default to an operator triage inbox with one-click promotion (with an optional setting to auto-promote high-confidence `>= 0.90` direct-employer leads), and every promoted `social_post` Job preserves and surfaces structured `Hiring Contact Evidence` (`author_name`, `author_headline`, `author_profile_url`, `application_cta`) so operators can act directly on DM, email, or referral instructions.

## Considered Options

- Overwrite raw salary columns with normalized monthly figures or cross-convert currencies via live FX rates: rejected because mutating raw bounds destroys source provenance and FX conversion introduces silent time-varying drift.
- Auto-promote all extracted social hiring leads directly into the Published Job Corpus or drop poster metadata after promotion: rejected because social posts contain high-noise engagement bait and losing poster/CTA metadata removes the primary value of hiring posts over standard job boards.
