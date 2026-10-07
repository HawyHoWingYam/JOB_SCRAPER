# Design

The existing `fetchJobs` request owns a single sequence/controller, loading,
export invalidation and eventual result commit. Keep that owner while sequentially
refetching strictly lower pages derived from an empty response's latest total.
Reuse the captured scope/mode/page size. Commit only the final response and actual
resolved page; zero results normalize to page one without an unnecessary request.
Independent facets refresh only when the original request intended it. Current
request guards apply after each await and in final/error handling.

Strictly lower pages bound recovery by the original page; concurrent collection
changes may require more than one read. This is recovery of ordinary offset
pagination, not snapshot isolation. If nonzero-empty cannot descend, report
changed results and preserve prior successful rows rather than inventing emptiness.
Use existing bounded JSON calls/cancellation, not recursion with new owners or a
parallel effect that prematurely releases loading/commits old metadata.

Tests use the existing public component and guarded real PostgreSQL Job search
HTTP suite. Extend the existing collected-description browser harness with a
test-only cohort fixture/shrink control; public search/facets/export remain actual
APIs, existing Redis worker/model lifecycle remains real. Desktop/narrow browser
proves page3 -> last-valid page2, repeated shrink to page1, truezero and actual CSV.
Component tests additionally control deferred/ranked/error responses and route
races. Do not add a duplicate canary or alter production query contracts.

Only frontend runtime consumes the production change. Source-mounted frontend
restart/hash/health plus live page reads prove loading; other runtime owners remain
unchanged. Dedicated guarded *_test databases, own canary/UUID Redis/cache copy
are drained and removed. Rollback is code-only; persisted user data is unchanged.
