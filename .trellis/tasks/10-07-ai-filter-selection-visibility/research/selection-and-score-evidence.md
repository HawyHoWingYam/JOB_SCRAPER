# Scout evidence and decisions

Baseline7b75d8e3. Independent read-only one-shot scouts located:

- /root/ai_filter_persistence_exploration: hydration/filter-options/preview/create
  evidence in PRD; source absence is dynamic, while unknown source receives422.
  Removing the last predicate implicitly can widen scope. Retain all conditions
  and expose individual removal, following existing visible chip behavior.
- /root/related_jobs_score_exploration: RelatedJobsService:137-152 returns saved
  ordered IDs/reasons with no score. API recommendations schema:19-36 serializes
  combined_score:null. JobDetailModal:91-98 applies Number(null)=0 and always
  renders a percentage (510-512,526-528). Existing test covers omitted field only,
  not null. Separate later presentation fix should distinguish AI ordinal ranking
  from calibrated similarity and preserve real numeric similarity scores.

Root directly read exact UI persistence, option generation, preview, run creation,
selection handlers/markup and existing chip owner before choosing this design.
