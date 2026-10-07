# Company list snapshot and recovery

## Ownership

CompaniesPage retains one immutable successful list snapshot containing items,
query, status, page and totalPages. Requested state remains the existing
appliedQuery/statusFilter/page; searchInput remains the unapplied draft.
One current controller still owns each bounded apiFetchJson request. A successful
current read commits the complete snapshot; failure commits only its read error.
Initial snapshot is null. No shared cache or new hook is needed for this owner.

## Rendering and recovery

Render retained cards during pending/error states, under a named busy result
region. Always identify the successful result scope. If requested scope differs,
show it separately and disable retained pagination until a matching success.
Initial loading/error renders no invented counts; successful zero is explicit.
An independent Refresh companies / Retry company list button uses current request
state and remains a read-only action during an active generation run.

CompanyDetailModal receives list pending/error/retry props. Its existing Company
identity and native dialog remain mounted because retained snapshot rows remain.
Inside-dialog feedback explains last loaded details and offers explicit list retry;
the native hook continues initial focus, containment, cancellation and return.
Current item outcome remains separate from list availability and saved description.
Remove the command-success shortcut that clears list error without another
list read; adjust its existing component regression to require independent state.

Page shrink retains the existing state-based correction, rejecting the intermediate
empty page before snapshot commit. Requested corrected page triggers its owned
read. Snapshot labels/pagination remain attached to the last successful page
until that read succeeds. Do not introduce a second page correction state machine.

## Tradeoffs and compatibility

Retaining only matching-query rows loses useful prior results during a failed new
search; retaining every prior snapshot with explicit scope labels preserves review
without presenting old data as new. Mismatched pagination is disabled to avoid
navigating an old cohort with new criteria. Search/status controls stay available
under their existing run constraints. No route/API/command shape changes.

Existing status/card/details/run behavior and native modal primitives are reused.
New styles stay Company-scoped and use existing tokens/native buttons, wrapping
and bounded padding. Feedback must fit 320px at 200% text, including modal retry.
Rollback is reverting these owned frontend/spec/test changes and restarting only
frontend; database and other runtime owners are untouched.
