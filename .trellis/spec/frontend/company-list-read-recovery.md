# Company list read recovery

## Scope and interfaces

CompaniesPage owns requested appliedQuery/statusFilter/page and one successful
listSnapshot containing items/query/status/page/totalPages. Search input remains
an unapplied draft. CompanyDetailModal receives listReadError/isRefreshingList/
onRetryList separately from saved Description and latest run-item failure.

## Contracts

- Only a successful current apiFetchJson read commits the complete snapshot.
  Failed or pending reads retain its rows, counts, criteria and page. Keep the
  existing bounded request/controller identity and unmount/replacement aborts;
  late success, error or finally cannot affect newer data/loading.
- Null initial snapshot means unknown counts (`—`), not zero. A successful empty
  response means zero. If another request fails after an empty success, explain
  that the last loaded search was empty; do not label the new search successful.
- Always label the shown query/status/page. When requested criteria/page differ,
  label them independently; keep the draft unchanged and disable pagination of
  the mismatched retained cohort. Retry reads the requested applied scope, never
  silently applies the current input draft or navigates the prior cohort.
- Keep current page-shrink correction: reject the intermediate out-of-range
  payload, set the corrected requested page and refetch before committing rows.
  Retain the prior snapshot while that corrective read is pending or fails.
- Refresh companies / Retry company list perform GET only and remain independent
  from run/item reads and generation. An active run may disable authoring controls
  while explicit list recovery remains available. Command success cannot clear
  a list-read failure; the next actual read starts pending feedback, then either
  commits data or records its own failure. Never replay a POST as read recovery.
- Keep cards mounted during refresh, with a named busy result region. Keep a
  selected detail mounted through pending/failure when its retained Company is
  still present. Expose pending/stale feedback and retry inside the native dialog;
  background-only alerts are inaccessible to its modal reader. Successful data
  refresh updates details; successful exclusion may close them normally.
- Saved-description readiness and run/item outcomes remain separate. Reuse
  useModalDialog for focus, inert background and opener/fallback return; a read
  rerender must not reopen the dialog or discard its selected identity.
- Company-only styles wrap scope/error/control text, bound notice padding and
  preserve native control fonts. Retry text/outline fits 320px at200% and forced
  colors; keep full words rather than clipping a label.

## Validation

CompanyListReadRecovery.test.jsx covers pending retention, failure/retry GETs,
initial unknown versus true zero, old-empty versus changed failed search, page
and query/status ownership, inside-dialog background failure/retry/current data,
active-run independent recovery and obsolete200/503 while newer loading remains.
CompaniesPage.test.jsx additionally preserves run/polling/shrink contracts and
requires list-read failure to survive a successful run POST.

companyListReadRecovery.spec.js uses actual public PostgreSQL/API rows and
controlled delivery503 at1366/760/320200%: retained first page, failed next-page,
changed status/query, explicit requested retry with unapplied draft retained,
current saved detail, successful zero and initial unavailable recovery. Its
owned-canary case holds a real terminal run GET while opening saved details,
then holds/fails the resulting real list response. Native dialog identity,
inside retry, Tab/background focus exclusion, Escape/opener and exact saved
Company/run/items/provider-call snapshots hold at1366100%,760200%,320200% and
forced colors. All recovery browser requests are GET.

Run the original Company PG lifecycle and generation/capability rejection/retry/
partial browser consumers, current browse reflow and run-read recovery. Match
loaded owner sources/proxy, compare scoped shared READ ONLY snapshots, preserve
other runtime owners and clean exact guarded owned resources. Delivery failure
injection is not a real database/provider outage; Chromium/text sizing is scoped
evidence rather than whole-product accessibility or browser-zoom conformity.

See [page loading](./page-loading.md), [run outcomes](./company-run-outcomes.md),
[browse reflow](./company-browse-reflow.md) and [native modal](./modal-interaction.md).
