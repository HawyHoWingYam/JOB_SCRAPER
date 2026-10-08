# OfferToday Keyword CSV Review and Reflow

## 1. Scope / Trigger

Apply when changing the keyword catalog, CSV review, confirmation feedback or
native controls in `OfferTodayKeywordPacksPage`. Backend CSV authority remains
in [OfferToday production contracts](../backend/offertoday-production-crawl.md).

## 2. Signatures

```text
GET  /api/offertoday-keyword-packs
GET  /api/offertoday-keyword-packs/csv
POST /api/offertoday-keyword-packs/csv/preview {csv_content}
POST /api/offertoday-keyword-packs/csv/confirm {confirmation_token,csv_hash}
```

Preview diff rows contain `row`, `classification_id`, `keyword`,
`normalized_keyword`, `enabled`, `notes`, and `action` (`add`, `update`,
`disable`, `unchanged`). Confirmation returns added/updated/disabled counts,
CSV hash and resulting enabled counts; there is no `applied` boolean.

## 3. Contracts

- Render proposed authored values from the server review before an explicit
  confirm. Do not invent old values from the current catalog. Keep full notes
  as text, including newlines and commas.
- `diff.length` is reviewed rows, not changes. Exclude `unchanged` from the
  change count; show those rows in a native details disclosure. A no-change
  preview disables confirm and sends no command.
- Render server enabled counts/workload delta without generating dispatch
  targets. Explain omitted-row preservation and runtime-owned evidence columns.
- Preview may persist review authorization, but must not mutate catalog rows
  or the mutation audit log. Confirmation sends the exact token/hash once;
  never opt into automatic command retries.
- Known `KEYWORD_CSV_REVIEW_STALE` invalidates token usability, retains proposed
  text and requires a new explicit upload. Invalid preview errors remain readable.
- Use the server `row` field, including in tests: quoted embedded newlines mean
  physical CSV line numbers differ from an array index plus two.
- Zero page/panel grid minima and bounded native file/filter controls keep
  1366/760/320px at 100%/200% root text size within available width. Native input
  values and file selector button use inherited rem text (14/28px).
- The catalog is a named, focusable horizontal scroll region. The table owns
  its genuine two-dimensional width. Normal table words stay intact; arbitrary
  long notes may wrap. A page-level `overflow-wrap:anywhere` must be overridden
  on the table, or width checks can pass while readable words are fragmented.

## 4. Validation & Error Matrix

| Condition | Required behavior |
|---|---|
| Mixed add/update/disable/unchanged CSV | Accurate count and full proposed rows before confirm |
| Unchanged round trip | No catalog changes; disabled confirm; no audit mutation |
| Duplicate normalized CSV identity | Row error; disabled confirm; unchanged catalog |
| Stale/consumed review | Server409; no mutation; fresh-upload guidance |
| Native controls at narrow enlarged text | Bounded controls, readable enlarged values, preserved keyboard picker/filter |
| Wide catalog columns | Named region scrolls by keyboard; main remains bounded |

## 5. Good / Base / Bad Cases

- Good: three changed rows and one unchanged row display three changes, with
  separate readable proposals and disclosure before one explicit confirmation.
- Base: download and upload unchanged CSV explain no changes and send no confirm.
- Bad: raw JSON counts and `diff.length` conceal proposals and overstate changes.
- Bad: an otherwise bounded table splits `Technology` across lines because it
  inherits page-wide arbitrary wrapping.

## 6. Tests Required

`OfferTodayKeywordPacksPage.test.jsx` covers proposed values/counts, no-op block,
stale-token recovery, current-label warnings and invalid feedback/inspection.
`e2e/offertodayKeywordReview.spec.js` requires explicit `KEYWORD_READONLY_API_URL`
for actual catalog reads and `KEYWORD_CANARY_API_URL` for actual writes. The
standalone canary refuses any name except `keyword_review_browser_test` before
app database import and requires an empty owned database at startup.

Verify actual download/edit/preview/catalog non-mutation/confirm/reload,
omitted/unchanged rows, runtime evidence, audit summary, consumed token and
409 replay. Verify invalid/no-op/stale recovery, six-size geometry, native
keyboard chooser/disclosure/scroll, intact table words, shared row digests and
cleanup. Opt-in skips and interrupted/harness-failed runs are not passing evidence.

## 7. Wrong vs Correct

```javascript
// Wrong: unchanged reviewed rows are reported as changes.
const changeCount = preview.diff.length;
// Correct: render these proposed rows and disclose unchanged rows separately.
const changes = preview.diff.filter(row => row.action !== 'unchanged');
```
