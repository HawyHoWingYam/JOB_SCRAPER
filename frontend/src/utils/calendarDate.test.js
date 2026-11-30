import { describe, expect, it } from 'vitest';
import { parseCalendarDate } from './calendarDate';

describe('recorded calendar days', () => {
  it.each(['0001-01-01', '0099-12-31', '2000-02-29', '9999-12-31'])('carries %s without reinterpreting early years', value => {
    expect(parseCalendarDate(value).toISOString()).toBe(`${value}T00:00:00.000Z`);
  });

  it.each([null, 20261010, '', ' 2026-10-10', '2026-10-10T00:00:00Z', '10000-01-01', '0000-01-01', '1900-02-29', '2026-02-30', '2026-13-01', '2026-01-00'])('rejects malformed day %s without rollover', value => {
    expect(parseCalendarDate(value)).toBeNull();
  });
});
