# Truthful Related Jobs score presentation

## Goal and confirmed evidence

Job Detail distinguishes saved AI ordering/reasons from scored deterministic
similarity. Missing numeric evidence must not appear as zero relevance.

JobDetailModal:91-98 coerces score with Number(null)=0 and its cards always render
a percentage (510-528). RelatedJobsService:136-153 emits ordered IDs/reasons only;
recommendations schema:19-36 defaults score fields toNone and internal HTTP
construction:30-36 preserves null. Deterministic fallback generates numeric scores,
including legitimate0 (job_recommendation_service:147-180). Product read contract
requires saved order/reasons and distinct AI-ranked/similarity labels.

## Requirements and acceptance

- [x] AI-ranked cards preserve saved order, reasons, titles/company and exact
  AI-ranked label; no percentage or missing-score badge is shown, regardless of
  optional score fields in the payload.
  Render each reason as readable standalone text rather than concatenating it
  with Employment Types/location/date; metadata wraps with clear spacing.
- [x] Similarity cards preserve finite numeric percentages including true0 and
  ordinary rounding. Missing/null/non-numeric score shows Score unavailable;
  do not coerce missing facts to numeric0.
- [x] Real PostgreSQL HTTP serialization regression proves ordered AI targets,
  exact reasons and explicit null score fields at the existing API boundary.
- [x] Browser with actual API/PG/Redis/enrichment+embedding workers proves null AI
  response and no percentage, then stale Source input/rebuilt embeddings causes
  numeric similarity fallback and the exact rounded percentage at desktop/narrow.
  Reads must not cause a second extraction or success event.
- [x] Full frontend/lint/build, relevant PG backend checks, independent reviews,
  specs, local rollout, live reads, owned cleanup and commits/archive/journal.

## Boundaries and authority

Standing user authority covers planning, chosen test seams, root implementation,
local commits and autonomous verification without repeated approval. Seams: actual
JobDetailModal output; existing serialized recommendations HTTP with guarded owned
PG; existing Source AI canary public run/detail/similar/repair and actual workers.
Only external extraction is controlled; no paid AI/crawl, security/schema/ranking
algorithm/API shape change or shared jobsdb reset/drop. Retain source availability,
existing loading/error behavior, fallback semantics and mirrored fixture equality.
