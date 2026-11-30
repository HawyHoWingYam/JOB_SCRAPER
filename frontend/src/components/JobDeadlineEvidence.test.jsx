import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import fixture from '../fixtures/job_intelligence_product_surfaces.json';
import JobDetailModal from './JobDetailModal';

function setup(value, status) {
  const detail = { ...structuredClone(fixture.job_detail), title: 'Deadline evidence role',
    expiry_date: value, is_expired: status };
  vi.stubGlobal('fetch', vi.fn(async url => ({ ok: true, status: 200, json: async () =>
    String(url).endsWith('/similar') ? { result_source: 'similarity', recommendations: [] } : detail })));
  render(<JobDetailModal jobId={detail.id} apiUrl="" onClose={vi.fn()} />);
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('deadline evidence and API status authority', () => {
  it.each([
    ['2026-03-08', false, 'Application closes 8 Mar 2026'],
    ['2026-03-08', null, 'Application deadline 8 Mar 2026'],
    ['2026-07-15T23:59:59.123456', false, 'Application closes 15 Jul 2026, 11:59 pm (timezone not supplied)'],
    ['2026-04-14T23:30:00-04:00', true, 'Expired on 15 Apr 2026, 11:30 am HKT'],
    ['2026-05-01T00:00:00Z', false, 'Application closes 01 May 2026, 08:00 am HKT'],
    ['9999-12-31', true, 'Expired on 31 Dec 9999'],
  ])('retains supplied %s and independent status %s', async (value, status, text) => {
    setup(value, status);
    await screen.findByRole('heading', { name: 'Deadline evidence role' });
    const deadline = screen.getByText(text, { exact: true });
    expect(deadline.tagName).toBe('TIME');
    expect(deadline).toHaveAttribute('datetime', value);
    expect(deadline).toHaveAttribute('aria-label', text);
    expect(deadline).toHaveAttribute('title', text);
    expect(globalThis.fetch.mock.calls).toHaveLength(2);
    if (status === null) expect(deadline).not.toHaveTextContent(/closes|Expired/);
  });

  it.each([
    ['2026-02-30', false, 'Application deadline unavailable'],
    ['not-a-date', true, 'Expired · Application deadline unavailable'],
    [null, true, 'Posting marked expired'],
    [{ invalid: true }, false, 'Application deadline unavailable'],
  ])('does not invent a deadline for %j with status %s', async (value, status, text) => {
    setup(value, status);
    const role = await screen.findByRole('region', { name: 'Role Evidence' });
    expect(role).toHaveTextContent(text);
    expect(role.querySelector('.modal-meta')).not.toHaveTextContent(/2 Mar|Invalid Date|1970/);
    expect(role.querySelector('.modal-meta')).not.toHaveTextContent('Application closes');
  });

  it.each([false, null])('omits an absent date with non-expired status %s', async status => {
    setup(null, status);
    const role = await screen.findByRole('region', { name: 'Role Evidence' });
    expect(role.querySelector('.modal-meta')).not.toHaveTextContent(/Application|Expired|marked expired/);
  });
});
