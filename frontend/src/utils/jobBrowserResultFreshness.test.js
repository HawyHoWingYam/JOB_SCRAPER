import { describe, expect, it } from 'vitest';
import { getJobBrowserResultFreshness } from './jobBrowserResultFreshness';

describe('Job Browser result freshness', () => {
    it('keeps the raw UTC instant and exposes an absolute timezone label', () => {
        const value = '2026-10-11T01:30:00.000Z';
        const result = getJobBrowserResultFreshness(value);

        expect(result.dateTime).toBe(value);
        expect(result.label).toContain('HKT');
        expect(result.label).toContain('11 Oct 2026');
    });

    it.each([null, '', 'not-a-date', '2026-02-30T01:30:00.000Z'])('does not fabricate invalid freshness: %s', value => {
        expect(getJobBrowserResultFreshness(value)).toEqual({
            dateTime: null,
            label: 'Last loaded time unavailable',
        });
    });
});
