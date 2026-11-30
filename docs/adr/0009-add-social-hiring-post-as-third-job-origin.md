# Add Social Hiring Post as a third Job Origin

Status: accepted

Extending ADR 0003, promoted vacancies originating from `Social Hiring Posts` enter the `Published Job Corpus` under a dedicated third `Job Origin` (`social_post`) backed by `social_post_job_evidence`, rather than being forced through `Manual Entry` (`manual`) or treated as a structured `Source`. Unstructured social posts can describe zero or many vacancies and rely on LLM extraction before operator triage; routing them through `ManualJobIntake` would falsely stamp AI-extracted drafts as `Operator-Authored Job Facts` and block downstream AI skill and attribute enrichment.

## Consequences

- `JobEnrichmentEvidence` gains a `social_post` branch inspecting `social_post_job_evidence` while keeping `Source` tables and constraints strictly for structured job boards.
- Only fields explicitly edited by the operator during Lead Inbox review are marked authoritative; untouched AI-extracted fields remain enrichable.
