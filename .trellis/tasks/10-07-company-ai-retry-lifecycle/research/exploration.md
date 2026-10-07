# Exploration findings

Three one-shot read-only scouts completed before root resumed work.

- `/root/company_run_lifecycle_gaps`: API retry omits readiness/search gate;
  new run ID leaves prior failed outcomes visible during item fetch. Source
  references are retained in PRD. Root verified exact API/hook and selected these
  connected defects for a public HTTP/UI lifecycle implementation.
- `/root/job_browser_pagination_gaps`: verified next candidate. Backend
  jobs.py524/589-593 returns true total on an empty out-of-range page, while
  JobBrowser.jsx312-320 commits it and885-890 shows No Jobs Found. Existing PG
  test_job_search_facets.py583-589 proves the API; JobBrowser.test.jsx480-508
  supplies page navigation seam. Fix should recover the same committed scope/mode
  under existing request ownership, then verify zero totals and late responses.
  Separate from already completed CrawlTasks shrink recovery.
- `/root/company_job_reads_gaps`: no current Company Job count/collection schema
  or UI exists; live-job prompt query already excludes deleted Jobs. No existing
  product requirement proves that absence a bug. Company list pagination/status
  query and recovery tests are consistent. No new Company Job feature is selected.

No security changes. No historical active task modifications.
