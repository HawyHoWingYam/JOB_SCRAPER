# Browser card readability

## 1. Scope / trigger

JobBrowser card presentation and its existing native detail opener. Keep posting
facts readable during Browse/Inspect at narrow and enlarged text. Preserve
server data authority, Browser result ownership and native modal lifecycle.

## 2. Interfaces

JobBrowser still reads title/company_name/location/posted_date, salary fields,
employment_types[{code,label}] and experience fields from POST /api/jobs/search.
The card opener retains `View {title} at {company}` and its Job-ID ref/callback.
GET /api/jobs/{id} remains the detail read. The additive nullable
`job_intelligence_freshness` card field follows the shared backend product-read
contract; no scheduling or posting-availability state is inferred.

`utils/readableText.jsx: readableJoinedText(value)` returns non-strings unchanged.
Strings split at consecutive slash/+ separator groups, preserving exact text and
adding only an empty wbr after a group. Reuse for card Title/Company/location/
salary and governed selector labels/chips; existing accessible names stay exact.

## 3. Contracts

- Remove title line clamps and Company/location/date ellipsis. Keep complete
  original field text, native enlarged fonts and normal word boundaries. Empty
  optional fields retain their original semantics, rather than becoming strings
  such as null/undefined. Existing salary/experience formatters stay authoritative.
- A wide grid header gives Title flexible width and a visible native action.
  At760px and below, Title and action occupy separate rows so the control cannot
  squeeze Title. Natural card height may increase; retain vertical main scrolling
  and keep the action near Title rather than beyond all metadata.
- Card/grid children have zero minimum width, bounded padding and complete
  metadata/tag wrapping. Metadata icons align with the first line. Tags use
 14px/28px native token text. The detail control has at least44px width/height,
  rem font, wrapping label and inherited visible focus/hover feedback.
- Actual slash/plus joined titles can fragment ordinary words under emergency
  wrapping even after removing ellipsis. Add separator break opportunities using
  readableJoinedText, preserving groups such as C++ and every original character.
  Bound unusually long identifiers with break-word; do not shrink ordinary text
  or use word-break:break-all to force geometry checks green.
- Keep governed Employment labels/codes, salary source units/structured zero and
  experience unknown/not-specified/estimated states. No invented per-month unit,
  job-state pill, posting availability or undocumented action.
- Display recognized saved-analysis states as text: current → `AI analysis
  matches saved job facts`, stale → `AI analysis may be out of date`, and
  not_enriched → `No saved AI analysis yet`. Missing/null/unrecognized values
  render neutral `AI analysis status unavailable`, including old responses with
  a success timestamp. Do not derive queue state, eligibility or expiry here.
  Use wrapping native `--text-sm` text with local current/stale colors; meaning
  remains available without color and does not add a tab stop or per-card live
  announcement. Failed/pending reads retain status with their accepted cards.
- Posting dates use shared PostedDate compact presentation and validated
  supplied-evidence semantics. Preserve calendar-only and naive dates across
  browser timezones; only explicit instants convert to HKT. Title/accessible name
  retain full context, invalid dates are neutral, and missing dates stay optional.
  Semantic time elements share span min-width/wrapping rules and geometry checks.
  See [posting-date presentation](./posted-date-presentation.md).
- Keep the card a native article and the opener a native button. Inspect/refresh/
  Close preserve applied criteria/page, later draft, same DOM card and focus;
  no search, facet or export replay. Existing retained-result and modal fallback
  contracts still apply. Equal Title/Company does not mean equal Job identity.

## 4. Validation matrix

| Condition | Required evidence |
| --- | --- |
| Actual24-row page at six layouts | No clipped text/range bounds/ordinary word split or horizontal main overflow |
| Long Title/Company/location/date | Complete visible original values and full accessible article/opener names |
| Slash/+ joined title | Break at separators; keep ordinary words and text content |
| Full-time apply/page2 with draft | Actual governed rows; inspect return keeps exact page/scope/draft |
| Detail refresh/keyboard close | Actual Job GETs, native containment, same connected opener and no search replay |
| Posting salary / Manual0 / experience states | Actual units,0 bounds, types and unknown/estimated labels remain distinct |
| Missing or unknown AI state, even with timestamp/expired=true | Neutral unavailable label; no Queued/Expired inference |
| Failed replacement followed by exact retry | Accepted card analysis retained; later draft preserved |

## 5. Good / base / bad

Good: Sales Coordinator/Sales Executive wraps after slash with complete names.
Base: a multi-line Company/location/date increases card height without clipping.
Bad: clamping Title to two lines, ellipsizing Company, or a32px icon-only action
forces detail navigation just to read basic facts or find the action.

## 6. Required tests

browserCardReadability.spec.js has six actual public browse/facet/detail cases
and six fully intercepted field-state cases over1366/760/320 ×100/200% root text.
Actual cases opt in via BROWSER_CARD_READ_API and optional absolute
BROWSER_CARD_EVIDENCE_DIR; relay real200 payloads unchanged except a recorded
browser-only recommendation-capability override. Similar reads/commands are
blocked; unrelated retrieval/provider work is outside this card audit. Verify
every actual card, ID-ordered duplicate Title/Company postings, governed apply/
page2, actual detail/refresh, Enter/Escape/focus/background and retained draft.

Controlled long multilingual/slash/+ cards cover real posting-unit text,
structured0/currency, multiple types and unavailable/not-specified/estimated
experience.

Also hold the Add Job lazy module during a pending Browser result, release the
old response after native Sidebar navigation and prove it cannot reclaim the
URL or prevent actual form entry before cleanup. This deferred navigation case
is separate from actual card data and uses intercepted API responses.
Repeat same cases on loaded owner with original Browser filter,
result recovery/loading/usability consumers and full frontend/lint/build.
The actual cross-page read consumer types a Manual Company lookup before leaving;
assert and explicitly accept its single native discard confirmation. Unhandled
browser confirms are dismissed and correctly keep the unsaved Manual view.
Verify mounted/served sources, proxy bytes, scoped full-row digests and original
owners; remove only owned Vite/config resources. Chromium/root text sizing is
scoped evidence, not full AT/browser-zoom conformance.

`browserAiFreshness.spec.js` opts in with `BROWSER_AI_FRESHNESS_API` to an owned
PostgreSQL evidence API. Assert actual page/Detail agreement, all three states,
retained503/exact retry with later draft, native inspect/close/opener identity,
full applied CSV, unchanged complete saved rows and status geometry at1366px/
320px with100%/200% root text on development and loaded owners. Only delivery
failure is controlled; reads/CSV use production endpoints. Component tests cover
unknown/future response values independently of timestamps and expiry.

## 7. Wrong / correct

Wrong: `.job-title{-webkit-line-clamp:2}` and `.meta-item span{white-space:nowrap;
text-overflow:ellipsis}`. Correct: full natural text with normal wrapping,
separator-only wbr opportunities, bounded card padding and a visible native
detail action that retains the existing Job-ID owner.

See [Browser results](./browser-result-read-recovery.md),
[filter recovery](./browser-filter-recovery-reflow.md) and
[native modal interaction](./modal-interaction.md).
