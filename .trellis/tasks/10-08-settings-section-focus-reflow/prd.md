# Settings section focus and enlarged-text reflow

## Goal
Make existing Settings sections, forms and actions readable and reachable through keyboard navigation at desktop/narrow widths and enlarged text, under the active autonomous goal and accepted UI/UX sections7.1–7.4/15.2/15.4. Root has standing authority to choose, implement, verify, commit and archive selected improvements; security remains excluded.

## Confirmed evidence
At baseline `cac0b9ae`, actual loaded frontend/public GETs at1366/760/320px and100%/200% root text establish:
- `AISettingsPage.jsx:1119–1120` jump buttons only call section.focus; `:846–850` deep-link focus does the same. Companies section receives focus but its top is above the visible main in all six cases (desktop100% −27.8px;320200% −2207.8px). Its heading is therefore unavailable as the navigation destination.
- `AISettingsPage.css:606–609` sticky jump navigation reaches333px height at320200%, covering a large part of the viewport. Fixed5rem scroll margin cannot establish a visible heading.
- AI main scrollWidth348/clientWidth320 at320200%; summary single `1fr` track/fieldset min-content and unbounded nested spacing/preview text overflow. Pacing scrollWidth344/clientWidth320 at320200%; saved-state badge exceeds its card at1366200% (main1164/client1138).
- Read-only baseline observed zero nonGET commands. `research/baseline.json` records dimensions, destinations and overflow, without payload/credential values.
- Existing independent profile/readiness/test/save/draft/history and source-owned pacing contracts are already implemented and must pass their original flows.

## Requirements and acceptance
1. Every named Jobs/Companies/Throughput jump and matching profile deep link focuses the intended existing section, with its heading and top focus outline visible inside the main viewport. Navigation must preserve URL, draft values and request/command identity, and must not trigger probes/saves.
2. Existing native form controls, full labels, provider group legends, result/validation messages, source badges and actions stay within their containers at1366/760/320px and100%/200% root text. Single-line input values may use native internal scrolling; ordinary content must not require horizontal page/panel scrolling. Preserve native select scaling and keyboard interaction, convey complete long selected API-format labels with a wrapping exact-catalog caption, and retain long/mixed-language labels.
3. Edit/test/save/fail/retest/read-recovery/reload semantics remain independent for Jobs/Companies. Source pacing draft/validation/discard/save/reset/history/return controls retain source ownership and future-task-only behavior.
4. Verify causal baseline versus final geometry; frontend suite/lint/build; existing and enlarged controlled pacing consumers; actual production Settings routes/PostgreSQL/profile flows with deterministic external provider probes; loaded frontend behavior; runtime/shared data preservation and exact owned-resource cleanup.

## Boundaries
No backend/schema/query/security changes, new settings policy, new provider calls or shared settings mutations. No extra cost/readiness promises. Evidence is scoped Chromium/root-text sizing, not blanket WCAG/AT/browser zoom conformance. Parent and broad goal remain unfinished; linked issue stays OPEN pending explicit manual QA.
