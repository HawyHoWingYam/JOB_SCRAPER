---
status: accepted
---

# Fan-Out Multi-Source Launch, Elastic Browser Worker Budget, and Batched Search Sync

Multi-source parallel collection uses a fan-out **Multi-Source Launch** orchestrator that previews, confirms, and dispatches independent single-Source **Dispatch Plans** in parallel rather than introducing a composite multi-Source Dispatch Plan, pairs all browser-backed **Isolated Crawl Workers** against a hard **Global Browser Worker Budget** (default `6`, configurable `1..16`, `1 slot` per active browser worker with immediate release on pause/stop and exemption for HTTP-only sources), and batches Meilisearch indexing during bulk detail runs (flushing every `25` saved jobs and unconditionally at run completion, pause, or cancellation) while replacing fixed post-navigation sleeps with readiness-based waiting and opt-in headless-only **Lightweight Page Mode**. We made these decisions to enable safe unattended multi-source crawling on an 8 GiB Docker VM without OOM crashes, eliminate ~30–40% redundant per-item latency, and preserve single-Source taxonomy, pause, recovery, and cancellation boundaries established by ADR-0004, ADR-0010, and ADR-0015.

## Considered Options

- **Composite Multi-Source Dispatch Plan / Automation**: One entity spanning multiple Sources with shared status, but couples unrelated Source Taxonomies, Backlog Snapshots, and Cloudflare manual-action pauses so one blocked Source complicates recovery for healthy Sources.
- **Whole-Run Slot Reservation (`occupy = detail_concurrency`)**: Simpler upfront gating, but launching two Sources with concurrency `4` under a budget of `6` forces the second Source to wait completely idle until the first finishes instead of running both concurrently at `4 + 2`.
- **Per-Item Synchronous Meilisearch Sync**: Sub-second search freshness per job, but currently triggers redundant double syncs (`after_commit` hook plus explicit `sync_job_id_best_effort`) and adds repeated 6-table projection queries inside every worker item loop.
- **Fan-Out Multi-Source Launch + Elastic Per-Worker Budget + Batched Detail Sync (chosen)**: Preserves strict single-Source Dispatch Plans, allows multiple browser Sources to run immediately in parallel up to the exact hard memory ceiling (even if a single Source requests concurrency `> budget`), releases slots immediately when a run pauses for human verification, and cuts Meilisearch write-path overhead by ~96% during bulk runs.

## Consequences

- Every browser-backed Isolated Crawl Worker—whether container-launched or attached to a desktop `reuse_open_browser` host window—must acquire `1` global browser slot before launching/running, wait interruptibly (respecting `CrawlCancellationToken` and sibling Stop-All braking), renew its lease while active, and release the slot immediately upon `manual_action_required`, cancellation, error, or completion.
- HTTP-only sources (`linkedin`) never acquire browser budget slots and execute concurrently with browser runs without competing for Chromium memory.
- Bulk detail persistence must suppress per-item `after_commit` Meilisearch hooks inside bulk worker sessions and flush collected job IDs via `sync_job_ids` in batches of `25` plus a guaranteed `finally` flush so paused or cancelled runs never leave saved jobs unindexed.
- **Lightweight Page Mode** (blocking `image`, `media`, and `font` subresources) is configured per browser Source (default `false`) and strictly bypassed in `headed` and `reuse_open_browser` modes so interactive verification and visual inspection always render intact.
- Changing per-source concurrency or pacing still applies only to newly dispatched runs (preserving ADR-0004 frozen plan authority), whereas changing **Global Browser Worker Budget** takes effect immediately across active and queued workers.
