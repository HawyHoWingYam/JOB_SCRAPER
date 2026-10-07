# Execution

- [x] Company HTTP regression red, shared whitespace contract, green.
- [x] Real run execution and provider-output rejection regressions.
- [x] Migrate Company persistence fixture to guarded PostgreSQL.
- [x] Crawl page recovery regression red, implementation, race coverage green.
- [x] Browser flows for Company generation and Crawl shrink/zero/route recovery.
- [x] Backend/frontend full checks, independent Standards/Spec review.
- [x] Spec sync, commit, archive and accurate journal.

Use disposable databases whose parsed name ends in `_test`; never clear jobsdb.
Read-only live navigation follows local service refresh after all gates pass.

Company details also use the shared frontend predicate to display a missing
description message for whitespace. The component regression failed in three
whitespace cases before this fix and passed afterward.
