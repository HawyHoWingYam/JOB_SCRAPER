# Independent reviews

Both one-shot read-only reviewers completed after code/spec/test gates converged.
Fixed baseline `c303313c`, worktree diff of the six API/UI/test files and two
concrete specs. Root waited without workspace edits while reviewers ran.

## Standards

`/root/company_retry_standards_review`: no documented-rule violations and no
compelling judgment smells. Reviewed backend Company execution/database/error
contracts, frontend component/page request lifecycle and task artifacts. Shared
create/retry capability gate avoids duplicated behavior; cross-layer changes
are coupled to this one lifecycle. No new speculative production abstraction.

Root checked the important source points directly: `companies.py:181-190` owns
the shared gate; `:236-255` retains active-run authority and validates the current
runtime plus original intent before creating/committing/scheduling. The hook
clears projections at `:195-204`, ownership-gates item commits at `:302-316`, and
uses the shared explicit POST at `:551-568`.

## Spec

`/root/company_retry_spec_review`: no missing, partial or wrong implementation
requirement; no unintended production schema/security/provider/shared-setting
scope. Verified source intent and original frozen cohort delegation, actionable
409 and explicit recovery, new-ID isolation, same-ID retention and existing
real-PG/API/browser seams. Reviewed the additive UI/UX program: accepted reference
areas remain candidates/to-audit, not falsely reported as completed proposals.

Reviewers did not rerun tests or independently verify runtime/screenshots; root
owns those checks and their evidence is in `verification.md` and JSON reports.
Independent findings: Standards **0**, Spec **0**. No follow-up reviewer turn or
reviewer edits were used.
