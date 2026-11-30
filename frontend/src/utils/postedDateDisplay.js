import { DEFAULT_TIMEZONE } from '../features/taskControl/shared/controlTime';
import { getDateEvidencePresentation } from './dateEvidenceDisplay';

function hongKongDay(date) {
  const parts = new globalThis.Intl.DateTimeFormat('en-GB', {
    year: 'numeric', month: 'numeric', day: 'numeric', timeZone: DEFAULT_TIMEZONE,
  }).formatToParts(date);
  const part = type => Number(parts.find(value => value.type === type).value);
  const calendar = new Date(0);
  calendar.setUTCFullYear(part('year'), part('month') - 1, part('day'));
  return calendar.getTime();
}

/** Posting-relative days are separate from the shared absolute date evidence. */
export function getPostedDatePresentation(value, now = Date.now()) {
  const evidence = getDateEvidencePresentation(value);
  if (!evidence) return null;
  const { instantMs, ...presentation } = evidence;
  let relative = null;
  if (instantMs !== null && Number.isFinite(now) && instantMs <= now) {
    const days = Math.round((hongKongDay(new Date(now)) - hongKongDay(new Date(instantMs))) / 86_400_000);
    relative = days === 0 ? 'Posted today' : `Posted ${days} ${days === 1 ? 'day' : 'days'} ago`;
  }
  return { ...presentation, relative };
}
