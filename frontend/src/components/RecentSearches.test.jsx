import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RecentSearches from './RecentSearches';

const entry = submitted_at => ({
    scope: { layers: [] },
    retrieval_mode: 'lexical',
    submitted_at,
});

function renderHistory(submitted_at) {
    return render(
        <RecentSearches
            entries={[entry(submitted_at)]}
            error={null}
            status={null}
            facets={{}}
            onSelect={vi.fn()}
            onClear={vi.fn()}
            onRetry={vi.fn()}
        />,
    );
}

describe('RecentSearches timestamp evidence', () => {
    it.each([
        ['2026-10-11T01:30:00.000Z', 'HKT'],
        ['2026-10-11T01:30:00', 'timezone not supplied'],
        ['2026-10-11', '11 Oct 2026'],
    ])('renders %s with its date evidence context', async (submitted_at, expectedLabel) => {
        const user = userEvent.setup();
        renderHistory(submitted_at);
        await user.click(screen.getByText('Recent searches', { exact: true }));

        const time = screen.getByText(new RegExp(`Submitted .*${expectedLabel}`)).closest('time');
        expect(time).toHaveAttribute('dateTime', submitted_at);
        expect(time).toHaveAttribute('title', expect.stringContaining(expectedLabel));
    });

    it('does not fabricate a semantic time for invalid evidence', async () => {
        const user = userEvent.setup();
        renderHistory('2026-02-30T01:30:00.000Z');
        await user.click(screen.getByText('Recent searches', { exact: true }));

        expect(screen.getByText('Submitted time unavailable')).toBeInTheDocument();
        expect(screen.queryByRole('time')).not.toBeInTheDocument();
    });
});
