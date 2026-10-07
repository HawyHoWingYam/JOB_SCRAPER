# Trace CSV download request ownership

## Evidence / value

The previous actual API/browser downloaded correct CSV after POST, but its owned
API logs also show GET /api/jobs/search/export405. This is an observed request,
not an established product defect. User goal requires full-flow verification and
truthful recovery/feedback. Root owns implementation; scout spawn at thread limit.

## Requirements

- Reproduce the exact additional request with an agent-runnable browser loop.
- Attribute requests to product download code vs automation/environment from
  initiator/protocol evidence; do not infer a defect from status/logs alone.
- Preserve actual CSV bytes, single submitted export/read ownership and scope;
  fix the true owner if a reproducible defect exists, otherwise capture a
  reproducible verified disposition and keep the broader UI goal moving.
- Check actual API/PG/browser, shared data untouched, narrow/failure as applicable.

## Acceptance

- [x] Original request symptom reproduced with a deterministic fast loop.
- [x] Ranked falsifiable hypotheses tested, true request owner identified.
- [x] Correct fix/disposition and regression at the actual seam verified.
- [x] Appropriate checks, owned cleanup, source/runtime preservation, root review recorded.
- [x] Specs/parent coverage, local commits, archive and session record completed.

No security changes/provider/model/cache/shared mutation. No unsupported export
GET alias or weakening method/schema ownership just to remove a logged405.
Standing autonomous user authorization covers choices, tasks and local commits.
Parent/goal remain unfinished; no push or issue closure without manual QA.
