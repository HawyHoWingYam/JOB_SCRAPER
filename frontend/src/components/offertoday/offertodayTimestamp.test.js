import { describe, expect, it } from 'vitest';
import { getOfferTodayTimestampPresentation } from './offertodayTimestamp';

describe('OfferToday timestamp evidence', () => {
    it.each([
        ['2026-10-11T01:30:00.000Z', 'HKT'],
        ['2026-10-11T01:30:00', 'timezone not supplied'],
        ['2026-10-11', '11 Oct 2026'],
    ])('formats %s through shared date evidence', (value, expected) => {
        expect(getOfferTodayTimestampPresentation(value, 'fallback')).toEqual({
            dateTime: value,
            label: expect.stringContaining(expected),
        });
    });

    it.each([null, '', 'invalid', '2026-02-30T01:30:00.000Z'])('uses a truthful fallback for %s', value => {
        expect(getOfferTodayTimestampPresentation(value, 'Not available')).toEqual({
            dateTime: null,
            label: 'Not available',
        });
    });
});
