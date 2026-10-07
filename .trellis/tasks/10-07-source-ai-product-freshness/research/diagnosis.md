# Confirmed diagnosis and feedback loops

Public HTTP Source repair regression initially failed current != stale twice
(1.40s and1.17s), then passed1.42s. Hypotheses: Detail Source evidence omitted;
stale ORM reads; saved input marker missing. Root read exact implementation and
confirmed the first: only Manual evidence was compared, Source trusted a timestamp.
Successful Source enrichment already atomically saves complete input in the
snapshot even with zero selected Related Jobs. Refreshing one coherent Job/hash
read also prevents stale preloaded ORM from becoming a second false-current path.

A second real HTTP loop failed pending effective_item_count0 !=1 after repair
(1.48s). Source pending predicate only selected null success time; only Manual
could re-enter from changed input. No single-job public refresh route exists.
The fix uses the existing filtered run, comparing full canonical Source input
inside PostgreSQL before counts/limit/freezing. No timestamp/output is cleared.

Python publication and SQL selection share the field inventory. Native SQL
serializes scalar JSON in sorted-key compact form and hashes UTF-8 with SHA-256.
Official PostgreSQL15 documentation confirms sha256(bytea), convert_to and encode:
https://www.postgresql.org/docs/15/functions-binarystring.html
JSON serialization authority: https://www.postgresql.org/docs/15/functions-json.html
Existing PG deployment reports15.18 and sha256(bytea). Public HTTP lifecycle
covers Unicode/quotes/backslashes/newline/tab and full untruncated tail changes.

Existing run tests moved from SQLite to guarded PostgreSQL so native selection
and constraints run faithfully; no UDF compatibility layer. This uncovered an
old test inserting arbitrary run item IDs without Jobs: PostgreSQL FK correctly
rejected it. Root now seeds real Jobs, preserving the public serialization test.

Modal stale-origin regressions failed2 cases while23 existing passed, then25
passed after origin-neutral refresh copy. Canonical SQL/detail matrix22 passed
across3 Sources; retained output unchanged and metadata-only/identical input stays
current. Broad goal remains active. No shared jobsdb, schema/security changes,
paid calls or Source crawls.
