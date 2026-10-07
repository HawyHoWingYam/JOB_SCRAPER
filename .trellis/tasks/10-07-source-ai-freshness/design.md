# Design

Extend JobEnrichmentInput with a detached input fingerprint. For Manual it remains
the existing evidence hash; for Source use version-tagged canonical SHA-256 over
Source identity, title, full Description, role-relevant legacy classification
labels and Source attribute evidence hash. Do not reuse the 2,000-character search
document hash or alter the Source attribute projection hash.

Generalize existing Manual capture/publication fencing to every supported origin.
Refresh/lock Job before inspection, refresh relevant evidence reads, copy scalar
prompt inputs, and roll back the read transaction before awaiting extraction.
After strict full response validation, lock/reload and compare captured/current
origin, fingerprint and operator authority before any mutation; hold through commit.

Record the AI input fingerprint in existing snapshot source_evidence_hash and Skill
job_evidence_hash provenance. Manual hashes remain identical to existing behavior.
Source-only historical attribute hashes fail the new current-fingerprint check;
do not pretend their title/Description was proven current or queue replacement AI.

Read Source snapshot hash and its source Job facts plus current Source projection
hash in the same SQL statement, reload identity-map entities, and compare with the
same fingerprint owner before returning AI-ranked rows. Keep Manual SQL equality
against Manual evidence. Missing/stale evidence falls back to existing deterministic
recommendations. This adds no schema column or product metadata surface.
