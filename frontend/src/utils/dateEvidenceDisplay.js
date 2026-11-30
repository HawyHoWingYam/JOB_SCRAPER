import { DEFAULT_TIMEZONE, formatControlDateTime } from '../features/taskControl/shared/controlTime';
import { parseCalendarDate } from './calendarDate';

const calendarOptions = { year: 'numeric', month: 'short', day: 'numeric' };
const isoDateEvidence = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?(Z|[+-]\d{2}:\d{2})?)?$/;

/** Absolute Source/Manual evidence: only an explicit timezone defines an instant. */
export function getDateEvidencePresentation(value) {
  if (typeof value !== 'string') return null;
  const dateTime = value.trim();
  const match = isoDateEvidence.exec(dateTime);
  if (!match) return null;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, fraction, zone] = match;
  const recorded = parseCalendarDate(`${yearText}-${monthText}-${dayText}`);
  if (!recorded) return null;

  const hasClock = hourText !== undefined;
  const hour = Number(hourText || 0), minute = Number(minuteText || 0), second = Number(secondText || 0);
  if (hour > 23 || minute > 59 || second > 59) return null;
  const dateLabel = new globalThis.Intl.DateTimeFormat('en-GB', { ...calendarOptions, timeZone: 'UTC' }).format(recorded);
  if (!hasClock) return { dateTime, dateLabel, absolute: dateLabel, instantMs: null };

  if (!zone) {
    // UTC only carries these calendar/clock components to the formatter.
    recorded.setUTCHours(hour, minute, second, Number((fraction || '').padEnd(3, '0').slice(0, 3)));
    const clockLabel = new globalThis.Intl.DateTimeFormat('en-HK', {
      ...calendarOptions, hour: '2-digit', minute: '2-digit', timeZone: 'UTC',
    }).format(recorded);
    return { dateTime, dateLabel, absolute: `${clockLabel} (timezone not supplied)`, instantMs: null };
  }

  if (zone !== 'Z' && (Number(zone.slice(1, 3)) > 23 || Number(zone.slice(4, 6)) > 59)) return null;
  const instant = new Date(dateTime);
  if (Number.isNaN(instant.getTime())) return null;
  const absolute = formatControlDateTime(instant.toISOString());
  const zonedDate = new globalThis.Intl.DateTimeFormat('en-GB', {
    ...calendarOptions, timeZone: DEFAULT_TIMEZONE,
  }).format(instant);
  const zoneLabel = new globalThis.Intl.DateTimeFormat('en-HK', {
    timeZone: DEFAULT_TIMEZONE, timeZoneName: 'short',
  }).formatToParts(instant).find(part => part.type === 'timeZoneName').value;
  return { dateTime, dateLabel: `${zonedDate} ${zoneLabel}`, absolute, instantMs: instant.getTime() };
}
