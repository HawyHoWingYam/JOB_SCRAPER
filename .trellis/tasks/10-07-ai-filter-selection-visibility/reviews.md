# Independent reviews

Baseline `7b75d8e3`, tracked diff plus untracked browser/task artifacts. Root
froze the workspace while two independent one-shot read-only scouts reviewed.

## Standards

`/root/ai_filter_visibility_standards_review`: **no findings**. Checked explicit
state versus metadata ownership, exact functional removal, acknowledgement reset,
preview identity, accessible summary/list/buttons, narrow wrapping and behavior
coverage against frontend AI-console/page-loading contracts and smell baseline.

## Spec

`/root/ai_filter_visibility_spec_review`: **one actionable finding**. Summary
labels used selector-scoped metadata, so persisted Manual/other-Origin combinations
could show raw classification IDs even when labels existed elsewhere in hierarchy.

Root reproduced the issue with a failing Manual-only plus known JobsDB IDs test,
then normalized full-hierarchy label choices once and filtered them for selectors.
Summary lookup uses complete choices independently of the cascade. Existing
selector filtering, authored-cascade behavior and exact request payload remain.

## Fix verification

Fresh `/root/ai_filter_label_fix_review`: **finding resolved, no material regression**.
Checked complete-hierarchy labeling, equivalent selector filters, Manual hiding,
unchanged preview/create payload and the new behavior regression. Root reran full
frontend gates: 308 tests/37 files, ESLint/build and whitespace all passed.

Reviews were static. Root owns execution of the recorded real PostgreSQL, Redis,
worker, browser and full gates; reviewers did not independently rerun them.
