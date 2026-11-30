# Group Source Companies under Canonical Employers

Status: accepted

Each external Source retains its own immutable, source-prefixed `Company` record (`<source_site>:<id>`) to prevent cross-platform SEEK `advertiser.id` collisions and preserve source provenance, while an upper-level `Canonical Employer` entity groups matching Company records across Sources. Shared employer intelligence—including AI descriptions and Company Industry assignments—is authored and enriched once per Canonical Employer rather than paid and duplicated across five sources, and job search folds cross-source `Suspected Duplicate Association` listings without deleting underlying Source records.

## Considered Options

- Keep every Source's Company rows completely isolated: rejected because expanding to five platforms (`jobsdb`, `ctgoodjobs`, `offertoday`, `jobstreet_sg`, `linkedin`) would duplicate employer profiles, multiply company AI enrichment costs, and fragment Jobs/Companies browsing.
- Merge Source Company rows destructively into a single table row: rejected because it breaks per-Source ingest identity and provenance.
