# Execution and final ownership

1. Root reproduced actual CSV export using the loaded frontend3000 and owned
   public production API8015/real PostgreSQL. Original page/CDP showed only POST;
   API logs and the eventual in-memory counter showed additional GET405.
2. Ranked hypotheses were shown before distinguishing probes: tracing observer,
   download/browser action, and cross-URL relay. No tracing removed GET; removing
   only the download did not; actual fetch/fulfill retained tracing with no GET.
   A temporary adapter wrapper recorded empty `Network.getResponseBody` followed
   by `Network.loadNetworkResource` at crNetworkManager.js338. No dependency edits.
3. Added shared liveCanaryRoutes helper and changed the two continue relays.
   Added actual API counters and the desktop/narrow CSV/Manual regression.
   Controlled original-helper substitution fails precisely on POST200+GET405;
   helper is restored in finally. Final regression flushes explicit tracing and
   verifies one actual POST, real CSV, preserved read rows and command semantics.
4. Final original Detail/Manual consumer flows, quality gates, root review and
   owned cleanup are recorded in verification.md and cleanup-verification.json.
   Root owns implementation/final review; an independent scout was unavailable
   at the cumulative thread limit. No production deployment is required.
5. Spec records observer ownership and trace caveats. Parent source851/SHA is
   rechecked and retained; child archive/journal/local commits preserve goal
   active and GitHub issue111 open for explicit manual QA.
