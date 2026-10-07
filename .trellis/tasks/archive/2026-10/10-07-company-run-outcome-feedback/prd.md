# Make Company run outcomes and read recovery truthful

## Goal

Deliver recommendations 4.1 and 15.1 from the accepted 851-line UI/UX document: distinguish execution outcomes from failed reads and preserve useful Company information.

## Requirements

- Render initial and polled terminal runs through one persistent outcome panel: Completed green, Completed With Failures amber, Failed red, Unknown neutral. Include actual counts and mode.
- Started/retrying/empty notices use neutral styling.
- Keep run-read and item-read errors separate from command rejection. Explicit Refresh run status performs GET only and recovers initial, active and terminal reads.
- Preserve known same-run item outcomes on read failure. Clear old membership immediately on a new run ID; ignore superseded responses and errors.
- Show saved descriptions independently of the latest item failure; display its actual error separately with a retained-description explanation.
- Preserve authoritative server modes, counts, statuses, retry eligibility and capability errors.

## Acceptance Criteria

- [x] Initial/polled success, partial failure, failure, unknown and read failure have truthful distinct copy and styling.
- [x] Refresh recovers reads without POST or persisted run/item changes; known outcomes survive failed reads.
- [x] Saved descriptions remain visible during regeneration/failure; failed retry isolates run IDs and preserves old records.
- [x] Focused/full frontend, lint/build, official backend suite, isolated PostgreSQL lifecycle and actual desktop/narrow browser checks pass.
- [x] Loaded frontend serves final source; unrelated owners retained; owned canary/databases drained and removed.

## Constraints

Security excluded. Root implements/verifies; scouts read only. No new Company status or synthetic per-item outcome. Issue stays open for manual QA. No push.
