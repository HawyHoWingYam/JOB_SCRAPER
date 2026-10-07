# Verified request initiator

This is a test observer correction. A GET405 in the owned canary log did not
establish a product download defect. Actual CSV bytes were correct throughout.

| Probe | Page export | Extra API GET | Finding |
| --- | --- | --- | --- |
| Original cross-URL continue, no tracing | one POST200 | 0 | Product download alone does not reproduce |
| Original relay with tracing | one POST200 | 1,405 | Red-capable loop |
| Same tracing/relay; Blob consumed without download | one POST200 | 1,405 | Download anchor is not the initiator |
| Same tracing/download, actual fetch/fulfill relay | one POST200 | 0 | Relay correction removes observer request |
| Formal regression with original helper substituted | one POST200 | 1,405 | API-side exact-counter assertion fails |
| Final helper, explicit flushed tracing,1366/760 | one POST200 each | 0 | Actual bytes/metadata/read snapshots pass |

Root instrumented CRSession.send only in a temporary diagnostic process. It
observed an empty Network.getResponseBody result followed by
Network.loadNetworkResource for the export URL. The captured stack points to
playwright-core/lib/server/chromium/crNetworkManager.js338: response body fallback
after expected Content-Length but empty body, unless route is fulfilled. Local
har/harTracer.js request-finished handling invokes response.body for collection.
Ordinary page/CDP request listeners do not report that observer resource load.
No node_modules/dependency/version edits were made or needed.

Keep the public export POST-only contract. The real canary response is delivered
at the original browser URL, with maxRetries0 and original method/body/headers.
Private in-memory method counters capture actual server arrivals, including405.

Secondary runner experiment: force trace:on for existing full-flow tests caused
archive teardown to exceed120/180s despite completed body/assertion hooks; one
Manual runner was terminated after confirmed finished-body trace records. These
runs are not passing evidence. Original retain-on-failure completes both real
Detail tests and both real model/Redis Manual tests. The new regression owns and
flushes explicit tracing itself; both final CSV ZIPs are valid. The general
archive teardown cause remains undetermined and is not a product finding.

Temporary reproducible evidence:
/tmp/csv-download-red-loop.log, /tmp/csv-download-no-download.log,
/tmp/csv-download-fulfill.log, /tmp/csv-download-initiator.log,
/tmp/csv-ownership-formal-red.log, /tmp/csv-detail-debug.log.
Tracked verification records final checks and the actual-vs-controlled boundary.
