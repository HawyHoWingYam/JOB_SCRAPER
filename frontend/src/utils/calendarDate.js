export const MIN_CALENDAR_DATE = '0001-01-01';
export const MAX_CALENDAR_DATE = '9999-12-31';

/** Validate a recorded calendar day; UTC carries components, not a Source instant. */
export function parseCalendarDate(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText), month = Number(monthText), day = Number(dayText);
  const date = new Date(0);
  // Date.UTC and the numeric Date constructor reinterpret years0–99 as1900–1999.
  date.setUTCFullYear(year, month - 1, day);
  if (year < 1 || date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month
    || date.getUTCDate() !== day) return null;
  return date;
}
