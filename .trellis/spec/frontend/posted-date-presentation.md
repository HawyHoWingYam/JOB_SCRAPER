# Job posting-date presentation

## Scope and owner

Browser cards, current Job Detail and Related Jobs use `PostedDate.jsx` backed by
`utils/postedDateDisplay.js:getPostedDatePresentation(value, now)`. Posting dates
are Source/Manual evidence, distinct from collection, update or analysis times.
Do not reuse naive run-time assumptions for this field.

Absolute/calendar validation lives in
`utils/dateEvidenceDisplay.js:getDateEvidencePresentation(value)` and is shared
with [deadline evidence](./job-deadline-evidence.md). It returns an internal
`instantMs` only for explicit timezones. The posting wrapper removes that field
and retains its public `{dateTime, dateLabel, absolute, relative}` shape and
Hong Kong calendar-relative rules. Deadlines do not use posting-relative labels.

The API returns nullable posted_date text. Search isoformats Job.posted_date and
Detail/Related read the same nullable timestamp-without-time-zone storage. Source
date-only or approximate values may already have become naive midnight; original
timezone and precision cannot be reconstructed. Repository UTC normalization
only compares values for equality and is not a universal persistence rule.

## Supplied-evidence contract

| API value | Presentation | Machine value |
|---|---|---|
| YYYY-MM-DD | Supplied calendar date; no clock/zone/relative age | Same validated date |
| ISO datetime without offset | Supplied date/clock, timezone not supplied; no relative age | Same validated naive datetime |
| ISO datetime with Z/offset | Existing absolute Asia/Hong_Kong context and HKT calendar-relative days for past instants | Same supplied offset/fraction string |
| Missing/invalid | Posted date unavailable; no time element | None |

Browser uses compact calendar text; explicit instants include HKT on that date.
Its title and accessible name expose the full absolute clock/zone evidence.
Detail and Related show full context and relative age where justified. Different
text granularity is intentional; the three surfaces share the same calendar
interpretation. Do not add invented timezone/clock to date-only values or parse
naive values as browser-local instants just to produce a relative label.

The utility validates Gregorian dates and clock/offset components before Date
parsing. Impossible dates such as2026-02-30 must not roll into March. Support
Python calendar years0001 through9999 without Date.UTC's1900 year adjustment,
leap days and up to six fractional digits. Preserve valid supplied datetime
strings in `<time datetime>`; normalization to `.000Z` is unnecessary and can
destroy the evidence distinction. Displayed clocks use the established minute
format while the machine value retains all supplied precision.

For explicit instants, relative days compare Hong Kong calendar dates rather
than floor elapsed24-hour blocks. Yesterday remains yesterday across midnight.
A future instant shows absolute evidence without claiming Posted today. No
relative timer/read is introduced. Browser missing dates retain their existing
optional omission; nonempty malformed dates use the neutral fallback.

Search/filter/CSV/intake/schema/ranking ownership does not change. Date filters
continue to compare stored calendar days as defined in
[posted-date search](../backend/posted-date-search.md).

## Verification

`postedDateDisplay.test.js` covers valid/invalid calendars, leap/extreme years,
naive clocks/fractions, explicit offsets/HKT dates, midnight relative days and
future values. `JobPostingDates.test.jsx` uses the real shared client with a
controlled fetch boundary to link card/current/Related values, exact machine and
auxiliary labels, neutral fallbacks and inspect/refresh/Escape/return retention.
Keep original JobDetailModal/JobBrowser/JobDetailEvidence consumers green.

`jobPostingDates.spec.js` includes controlled input-shape cases and opt-in
POSTING_DATE_API cases against `posted_date_smoke_api.py`. The owned canary
inherits parsed `_test` and empty-schema guards before writes, uses real Manual
intake, production search/detail/Related routes and full19-table snapshots.
Date-only intake becoming naive midnight is explicitly checked, not represented
as retained original precision. Saved Related snapshots are deterministic
fixtures; no provider/model quality claim is made.

Run development and verified loaded Docker owners under UTC, Asia/Hong_Kong and
America/New_York browser contexts, asserting actual context timezone and16/32px
root text at desktop/narrow widths. Check exact machine/title/accessible labels,
scrolled text containment, saved Related navigation/Back/focus, applied session,
draft/hash/no extra search and complete before/after state. Controlled offset
responses prove client interpretation; real storage cases prove retained naive
calendar behavior. They do not restore historical timezone provenance or prove
per-client presentation zones, OS/provider execution or blanket AT/browser zoom.

The original browserCardReadability geometry selector includes both metadata
span and time elements. Preserve normal wrapping/min-width0 for semantic time
elements alongside other card metadata.
