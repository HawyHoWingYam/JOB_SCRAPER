# Use a current keyword catalog with frozen Dispatch Plans

Status: accepted

OfferToday supplemental keywords are operator-governed ordinary current state.
The catalog has no releases, user-visible versions, rollback snapshots, or
restore operation. Operators maintain it through atomic CSV preview and
confirmation, while a lightweight mutation log retains only actor, time, CSV
hash, and change counts.

Historical correctness belongs to the execution authority, not the catalog.
Every listing `CrawlDispatchPlan` freezes the exact resolved taxonomy and
keyword Query Targets that were reviewed. Later taxonomy refreshes or CSV
uploads affect only future plans and never rewrite prepared plans or run
evidence.

This supersedes ADR 0001 for newly authored OfferToday listing plans: new plans
use one top-level no-keyword target, current child no-keyword targets, and
top-level-plus-enabled-keyword targets. Existing frozen A-Z/0-9 plans remain
readable and executable but are never newly emitted.
