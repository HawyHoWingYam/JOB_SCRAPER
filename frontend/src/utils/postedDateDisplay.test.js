import { describe, expect, it } from 'vitest';
import { getPostedDatePresentation } from './postedDateDisplay';

const now = Date.parse('2026-04-16T00:00:00Z');

describe('supplied posting-date precision and timezone', () => {
  it.each([
    ['2026-03-08', '8 Mar 2026'], ['2024-02-29', '29 Feb 2024'],
    ['2000-02-29', '29 Feb 2000'], ['0001-01-01', '1 Jan 1'], ['9999-12-31', '31 Dec 9999'],
  ])('preserves calendar-only %s without inventing clock, zone or age', (value, dateLabel) => {
    expect(getPostedDatePresentation(value, now)).toEqual({ dateTime: value, dateLabel, absolute: dateLabel, relative: null });
  });

  it.each(['2026-04-14T23:59', '2026-04-14T23:59:59.123456', '0001-01-01T00:00:00'])(
    'preserves naive clock/machine value %s without claiming a timezone', value => {
      const result = getPostedDatePresentation(value, now);
      expect(result.dateTime).toBe(value);
      expect(result.absolute).toContain('(timezone not supplied)');
      expect(result.absolute).not.toMatch(/HKT|UTC|GMT/);
      expect(result.relative).toBeNull();
    },
  );

  it.each([null, undefined, 123, true, {}, '', 'not-a-date', '2026-02-30',
    '1900-02-29', '2026-00-01', '2026-13-01', '2026-04-00', '0000-01-01',
    '2026-04-14T24:00:00', '2026-04-14T00:60:00', '2026-04-14T00:00:60',
    '2026-04-14Z', '2026-04-14T00:00:00+24:00', '2026-04-14T00:00:00+08:60',
    '2026-04-14T00:00:00garbage'])('rejects invalid posting evidence %j without rollover', value => {
    expect(getPostedDatePresentation(value, now)).toBeNull();
  });

  it.each([
    ['2026-04-14T23:30:00-04:00', '15 Apr 2026 HKT', '15 Apr 2026, 11:30 am HKT'],
    ['2026-04-14T23:30:00+08:00', '14 Apr 2026 HKT', '14 Apr 2026, 11:30 pm HKT'],
    ['2026-04-14T16:00:00.123456Z', '15 Apr 2026 HKT', '15 Apr 2026, 12:00 am HKT'],
  ])('converts only an explicit instant %s and retains its supplied offset/precision', (value, dateLabel, absolute) => {
    const result = getPostedDatePresentation(value, now);
    expect(result.dateTime).toBe(value);
    expect(result.dateLabel).toBe(dateLabel);
    expect(result.absolute).toBe(absolute);
  });

  it.each([
    ['2026-04-15T15:55:00Z', '2026-04-15T16:05:00Z', 'Posted 1 day ago'],
    ['2026-04-15T16:00:00Z', '2026-04-16T00:00:00Z', 'Posted today'],
    ['2026-03-08T01:30:00-05:00', '2026-03-09T00:00:00Z', 'Posted 1 day ago'],
    ['2026-04-14T00:00:00Z', '2026-04-16T00:00:00Z', 'Posted 2 days ago'],
    ['2026-04-16T00:00:01Z', '2026-04-16T00:00:00Z', null],
    ['2026-04-17T00:00:00Z', '2026-04-16T00:00:00Z', null],
  ])('uses HKT calendar days and truthful future labels for %s', (value, current, relative) => {
    expect(getPostedDatePresentation(value, Date.parse(current)).relative).toBe(relative);
  });

  it('keeps valid absolute evidence when a relative clock is unavailable', () => {
    const result = getPostedDatePresentation('2026-04-14T00:00:00Z', NaN);
    expect(result.relative).toBeNull();
    expect(result.absolute).toBe('14 Apr 2026, 08:00 am HKT');
  });
});
