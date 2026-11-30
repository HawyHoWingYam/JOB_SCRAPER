# Job deadline evidence

## 1. Scope / Trigger

Use this contract when changing Job Detail deadline metadata or the shared date
formatter. Deadline evidence and API expiry status have separate owners. See
[backend product reads](../backend/job-intelligence-product-surfaces.md) for raw
projection and [posting dates](./posted-date-presentation.md) for relative age.

## 2. Signatures

```javascript
getDateEvidencePresentation(value)
// null or { dateTime, dateLabel, absolute, instantMs }
ExpiryDate({ expiryDate, isExpired })
```

`GET /api/jobs/{id}` supplies nullable `expiry_date` text and nullable
`is_expired` boolean. `JobDetailModal.jsx` renders `ExpiryDate` beside `PostedDate`.
The shared absolute formatter lives in `utils/dateEvidenceDisplay.js`;
`postedDateDisplay.js` alone adds posting-relative days.

## 3. Contracts

- Date-only preserves the supplied calendar day without adding a clock or zone.
  A naive datetime preserves its clock and says `timezone not supplied`; it does
  not define an instant. Explicit Z/offset values use the existing HKT display.
- Validate Gregorian dates, hours/minutes/seconds and offsets before parsing.
  Support years 0001–9999 and up to six fractional digits. The displayed clock
  uses existing minute precision; `<time datetime>` retains the supplied valid
  string, including offset and fraction. Outer whitespace may be trimmed.
- Only strict `true` or `false` establishes status. Unknown status must remain
  distinct from confirmed open. Do not compare a deadline with `Date.now()` in
  the frontend: explicit Source status may contradict its date.
- A valid deadline has exact visible, accessible and title text on one semantic
  `time` element. Metadata retains normal wrapping and `min-width: 0` behavior.
- Deadline rendering introduces no command, fetch, relative timer, source repair
  or business-rule change. Manual editing, Related navigation, Browser scope,
  later drafts, request recovery and focus retain their existing owners.

## 4. Validation & Error Matrix

| Evidence | API status | Required label / machine state |
|---|---|---|
| Valid date/clock/instant | true | `Expired on <absolute>`; original validated datetime |
| Valid date/clock/instant | false | `Application closes <absolute>`; original validated datetime |
| Valid date/clock/instant | null/unknown | `Application deadline <absolute>`; original validated datetime |
| Missing/null/blank | true | `Posting marked expired`; no time element |
| Missing/null/blank | false/null | Omit deadline metadata |
| Nonempty invalid date or non-string | true | `Expired · Application deadline unavailable`; no time element |
| Nonempty invalid date or non-string | false/null | `Application deadline unavailable`; no time element |

A malformed raw non-string normally projects to API null, so a real public
response with explicit true displays `Posting marked expired`. The defensive
client non-string case is separate and does not claim that the typed API emits it.

## 5. Good / Base / Bad Cases

- Good: `2026-03-08` stays `8 Mar 2026` in UTC, Hong Kong and New York contexts.
- Good: a naive fractional clock retains its original machine value and states
  that its timezone was not supplied; an offset instant displays HKT.
- Base: unknown status with a valid date says `Application deadline`.
- Bad: letting `2026-02-30` roll into March, inventing midnight for a date-only
  display, or interpreting API null as confirmed open.

## 6. Tests Required

- `JobDeadlineEvidence.test.jsx` exercises the real detail component/shared
  client, exact machine/title/accessibility values, status contradictions,
  invalid calendars, non-string and missing evidence. Preserve original posting,
  Detail and Related consumers when extracting the formatter.
- `jobDeadlineEvidence.spec.js` runs controlled shapes and opt-in `DEADLINE_API`
  public PostgreSQL reads against `expiry_date_smoke_api.py`. The canary inherits
  parsed `_test`/empty-schema guards before writes and uses saved deterministic
  Related snapshots. Controlled unknown/non-string shapes prove defensive
  presentation; real reads prove raw projection and full 19-table stability.
- Run development and verified loaded frontend owners under UTC, Hong Kong and
  New York, checking actual browser timezone and 16/32px root text. Inspect every
  deadline, Related hop/Back, refresh/retry, Escape/opener focus, complete narrow
  labels and retained applied session/draft/hash with no extra search or commands.
- Keep original posting and Manual detail edit/recovery workflows green. Native
  Chromium evidence does not establish every browser, assistive technology,
  OS zoom behavior, Source crawling or historical timezone provenance.

## 7. Wrong vs Correct

```javascript
// Wrong: browser-local parsing loses calendar provenance and null means open.
const label = `${isExpired ? 'Expired on' : 'Application closes'} ${new Date(value).toLocaleDateString()}`;

// Correct: validate absolute evidence and keep status authority separate.
const presentation = getDateEvidencePresentation(value);
const prefix = isExpired === true ? 'Expired on'
  : isExpired === false ? 'Application closes' : 'Application deadline';
// Render semantic time only when presentation exists; use the matrix otherwise.
```
