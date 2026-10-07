# Design

Keep sections/loadSection/controllers as the data owner; no transport/poll change.
Use existing public endpoints and current timestamp formatter. A private fixed
label map names overview, AI run telemetry and Skills in the top summary; compose
pending, stale-with-data and unavailable-without-data groups independently. The
success summary says latest section update rather than global last refresh.

Choose an independent named AI run telemetry panel instead of patching only two
fallback expressions in the stats-gated action card. Move active/history/failure
metrics out of mixed corpus cards into that panel, and place the existing AI-only
pending/error/timestamp/retry feedback there. Manual readiness keeps its counts,
pending cue and an adjacent retained/stale cue tied to the same section state.
No duplicate error/retry controls or duplicate failed-count cards. The corpus
panel retains coverage/eligible backlog and three corpus cards; all established
navigation callbacks and SkillChart behavior stay intact.

Numeric null/missing differs from zero; the existing active_runs/running_runs
fallback remains. History explicit null means none; absent/missing id means
unknown. A failed refresh keeps the last payload and successful timestamp.
Native section headings/labelled groups, existing tokens/cards/actions and
responsive grid patterns are reused. No new dependency or global component.
New labels must wrap at narrow/enlarged text and forced colors, without hiding
content or shrinking fonts; tune only Dashboard spacing/minima if a measured
selected flow exposes overflow.

Frontend-only rollout: snapshot all12 owners before, restart frontend only,
verify local/container/served changed sources/proxy/health and11 retained owners.
Scoped shared row digests before/after read-only probes. Any PostgreSQL contract
fixture uses one exact owned *_test DB guarded before first connection/DDL;
adminpostgres autocommitTrue, no shared cleanup or Redis/model/provider action.
Rollback is the code commit with frontend reload; no data migration.
