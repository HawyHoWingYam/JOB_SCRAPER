# Current-state evidence at baseline 27aae803

Root consumed three independent one-shot read-only final reports, then personally
read the foundational specs and exact changed code. Root chose the scope.

## Manual counts

`EnrichmentRunService.get_job_queue_counts` is one retained-corpus aggregate.
AI `/overview` already includes Manual pending and missing-description counts;
stats overview exposes pending AI-eligible total only. Manual pending is the
non-reserved, described pending-evidence subset; missing-description is Manual
with evidence and trimmed blank description, disjoint from pending and not an
active-reservation count. Existing PG snapshot test has literal total10,
eligible6,pending3,Manualpending2,needs-description1. No backend count defect.

## Repair navigation

`appRoute.js` only encoded Skills. Browser route scope had the same restriction.
`FilterPanel.jsx:8-14` offered Manual Entry, whereas
`jobBrowserQueryUtils.js:22` supported only three collected Sources and erased
Manual during scope/session normalization. Backend public search/facets/export
already support Manual. Existing detail form owns the idempotent Manual PATCH.
No exact missing-description search filter exists; chosen action explicitly
opens all Manual Entry Jobs. No backend query/schema expansion is needed.

## Skill candidate disposition

`SkillChart.jsx:20-25` intentionally skips empty buckets. Its test fixture has
seven HTTP rows, one legacy Other/null row hidden, and calls six accepted rows
returned. Current canonical taxonomy has no Other root. This is a naming/display
candidate, not proof current governed production Skills are omitted. Preserve
existing contract in this child; parent retains the follow-up candidate.

## Public seams and root verification

Dashboard component: independent readiness/navigation, partial error/stale,
missing fields, timeout and late cancellation. Shared route: normalized source
and exact Skills. Browser: actual submitted scope/source selection, URL, export
and tab restore. Existing PG HTTP fixture: actual overviews and Manual repair.
Existing real PG/Redis/EnrichmentWorker/browser: blank description to saved
current AI intelligence after explicit run; only external extraction controlled.
