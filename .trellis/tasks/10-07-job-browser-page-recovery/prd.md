# Job Browser page recovery

## Goal

When the result set shrinks while a user navigates existing pages, show the last
valid results for the applied search rather than a false empty state. This is a
selected delivery under the autonomous goal and UI/UX recommendations 2.4/13.2.

Baseline `c16a9612`, clean worktree. Two read-only scouts revalidated that the
backend returns truthful `total`/`total_pages` for empty out-of-range pages, but
the frontend commits the empty rows and old requested page. Root inspected the
exact production request/render lifecycle and current search/loading contracts.

## Requirements

1. An empty response with nonzero total and requested page beyond the last valid
   page triggers a new read of that last page, using the same applied scope,
   retrieval mode and page size. Continue recovery if the set shrinks again.
2. Do not commit an intermediate empty page or announce no results during
   recovery. Keep loading/export ownership until final success/failure. Genuine
   zero totals normalize to page one and show the true empty state.
3. Preserve independent facets, unapplied drafts, committed export intent and
   same-tab scope. A newer search/route/unmount cancels the full recovery;
   late success/failure cannot overwrite it or clear newer loading.
4. A failed recovery keeps previous successful rows/scope and shows actionable
   error. A nonzero-total empty response that cannot move to a lower page also
   reports a changed-result error, never a false successful empty state.
5. Verify lexical/semantic/hybrid response consumption in existing component
   tests; verify actual public PostgreSQL search totals and existing real
   database/API/browser workflows, including narrow widths and real CSV export.

## Acceptance

- [x] A focused component regression fails on the exact false-empty symptom,
  then passes through successful recovery of the same applied search intent.
- [x] Multiple shrinking totals, genuine zero, unchanged drafts/modes/facets,
  export loading, failed recovery and late superseded responses are covered.
- [x] Public real-PG HTTP and real-PG/API/browser pagination/export workflows
  pass; applicable full suites/lint/build/Ruff and independent reviews pass.
- [x] Update executable contracts/program, load affected runtime and verify
  actual health/navigation, drain/clean owned resources.
- [ ] Record local work commit, archive only this child, and journal final evidence.

## Authority

Standing user authorization covers root decisions/planning, existing component,
real-PG public HTTP and existing browser canary seams, implementation, owned test
resources, local rollout/commits. Scouts are one-shot read-only; root owns edits
and final checks. Security excluded. Preserve shared jobsdb, model services/caches,
the UI/UX program and ten unrelated tasks. No schema or backend production change
is currently required; current offset pagination is not a frozen snapshot.
