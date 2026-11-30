# Separate Source Salary Currency from Effective Salary Currency

Status: accepted

Job records retain strict provenance in `salary_currency` (`Source Salary Currency`), storing only explicit currency markers (`HK$`, `S$`, `SGD`, `USD`, etc.) and leaving bare `$` labels as `NULL`. To prevent 80%+ of bare-dollar Singapore postings on `sg.jobstreet.com` and bare-dollar Hong Kong postings from disappearing under numeric salary filters, a separate projection stores `effective_salary_currency` alongside a `currency_inferred` flag (`HKD` on HK sources, `SGD` on SG sources when unambiguous) so search remains accurate without fabricating raw evidence.

## Considered Options

- Overwrite `salary_currency` with the source's local currency on bare `$`: rejected because it erases the distinction between explicit employer evidence and country-based inference.
- Keep bare `$` excluded from all numeric salary windows: rejected because most JobStreet SG listings use bare `$` and would become unfilterable by salary.
