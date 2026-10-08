# AI run inspection read recovery

## Goal and authority

Keep persisted AI run outcomes available for inspection through pending/failed
reads and result shrink, with native outcome selection usable at narrow enlarged
text. The autonomous goal and updated UI/UX recommendations5.4/7.3–7.4/15.3/16.2
authorize root to choose, implement and fully verify this work; security excluded.

## Confirmed facts

- Loaded baseline8b124d72: actual cancelled run7cdf1e49-8b72-427e-be88-6f3bc29fb167
  contains272 failed items. Page2 shows50; explicit Refresh history with controlled
  item503 removes all50. No mutation request occurred. See research/baseline.json.
- `AIEnrichmentHistory.jsx:56–65` clears items before every same-scope refresh.
  `:120–124` slices current page without correcting when a fetched list shrinks.
- At320px200% text, main scroll370/client320; outcome select right325.8 exceeds
  panel right274.2. CSS`:647–648` keeps label/select in a single unwrapped flex row.
- Strict final320px200% verification exposed remaining main370/client320 after
  the outcome select itself fit. The title word, metric auto columns and narrow
  1fr track/panel intrinsic minima cause the remaining console overflow; include
  those same-page constraints in acceptance6.
- Exact run-ID selection and caller-abort guards already exist. Latest20 history,
  run-specific failed-only retry/Stop and outcome distinctions remain contracts.
- Current fixed5-second interval can replace an outstanding15-second item read;
  selected read polling must honor the existing non-overlap contract.

## Requirements and acceptance

1. Same run/outcome refresh retains prior items/page while pending and
   failed, with named refreshing/stale feedback. Initial unknown is distinct from
   a successful empty array; missing response arrays must not invent zero.
2. Run/outcome changes cannot show old-scope rows or errors. Replacement/unmount
   abort and late success/failure cannot corrupt newer scope or loading.
3. GET-only recovery is explicit: item-only failure retries only selected item
   GET; run-detail recovery does not reload history or replay commands. Known
   stale run details cannot enable a retry/Stop command until a successful read.
4. Successful shrink clamps to the latest last valid client page; zero moves to
   page1 and renders truthful empty state. New scope starts page1.
5. Selected live polling waits for current reads to settle, pauses hidden, resumes
   visible, and cannot repeatedly cancel a slow read at each5-second tick.
6. At1366/760/320 normal/enlarged text, inspected history/outcome/paging/recovery
   controls and text fit available width, remain native and keyboard reachable.
7. Existing run-specific callbacks, Settings/crawl routes and history navigation
   remain correct; actual browser reads preserve shared persisted state/runtime.

## Out of scope

Backend/schema/query/provider/model/security changes, run scheduling/ranking,
server pagination, new mutation retries, external provider outages, and blanket
WCAG/assistive-technology/browser-zoom conformance. Browser delivery failures and
shrink responses are controlled; source run/items/data are actual public reads.
