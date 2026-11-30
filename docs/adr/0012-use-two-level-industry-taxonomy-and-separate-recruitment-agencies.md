# Use a two-level Company Industry taxonomy on Canonical Employers and separate Recruitment Agencies

Status: accepted

Supersedes the deferred five-level HSIC V2.0 review-queue model (and the rejected ADR 0005): Company Industry remains an active search facet backed by a curated two-level bilingual modern job-market taxonomy (~18 Level-1 sectors, ~70 Level-2 sub-sectors) rather than the 19,976-line Hong Kong census hierarchy. Assignments live on the global `Canonical Employer` (merging HK and SG branches of the same multinational while keeping jobs distinguished by `country_code`), are populated automatically from native Source Industry Labels (such as LinkedIn and CTGoodJobs) plus employer-level `PydanticAI` enrichment without a blocking `Company Industry Review Item` queue, and remain overridable by the operator at any time. Each Canonical Employer also carries an explicit `employer_kind` (`direct | agency`) so Recruitment Agencies (such as Michael Page, Hays, or Robert Half) are never misattributed as a client vacancy's business industry and can be excluded in one click during job search.

## Considered Options

- Retain five-level HSIC V2.0 with a blocking operator review queue: rejected because HSIC is over-granular for job-market browsing and blocks industry filtering behind manual taxonomy review for a single-operator workstation.
- Split Canonical Employers by country (`Google HK` vs `Google SG`) or omit an agency distinction: rejected because splitting duplicates multinational descriptions/industries across HK and SG, while omitting `employer_kind` pollutes industry filters when headhunters post engineering or finance roles.
