import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import JobBrowser from './JobBrowser';
import product from '../fixtures/job_intelligence_product_surfaces.json';

describe('Job posting date evidence across Browser and Detail', () => {
  let requests;
  beforeEach(() => {
    window.location.hash = '#jobs';
    window.sessionStorage.clear();
    window.localStorage.clear();
    requests = [];
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-04-16T00:00:00Z'));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const mount = async postedDate => {
    const detail = { ...product.job_detail, id: 'posting-root', title: 'Posting evidence',
      company_name: 'Date Company', posted_date: postedDate };
    vi.stubGlobal('fetch', vi.fn(async (input, init = {}) => {
      const path = new URL(input, 'http://localhost').pathname;
      requests.push({ path, method: init.method || 'GET', body: init.body });
      let value;
      if (path === '/api/capabilities') value = {
        search: { lexical: { available: true }, semantic: { available: false }, hybrid: { available: false } },
        recommendations: { similar_jobs: { available: true } },
      };
      else if (path === '/api/jobs/filters') value = product.job_filters;
      else if (path === '/api/jobs/search/facets') value = { sources: [], employment_types: [], source_classifications: [] };
      else if (path === '/api/jobs/search') value = {
        ...product.job_search, jobs: [{ ...product.job_search.jobs[0], ...detail }], total: 1, total_pages: 1,
      };
      else if (path === '/api/jobs/posting-root') value = detail;
      else if (path === '/api/jobs/posting-root/similar') value = {
        source_job_id: detail.id, result_source: 'similarity', recommendations: [{ ...product.job_recommendations.recommendations[0],
          id: 'posting-peer', title: 'Same date peer', posted_date: postedDate }],
      };
      else throw new Error(`Unexpected read ${path}`);
      return { ok: true, status: 200, headers: new Headers(), json: async () => value };
    }));
    render(<JobBrowser />);
    const opener = await screen.findByRole('button', { name: 'View Posting evidence at Date Company' });
    return { opener, card: opener.closest('article') };
  };

  it.each([
    ['2026-03-08', 'Posted 8 Mar 2026', 'Posted 8 Mar 2026', '8 Mar 2026'],
    ['2026-07-15T23:59:59.123456', 'Posted 15 Jul 2026', 'timezone not supplied', '15 Jul 2026, 11:59 pm (timezone not supplied)'],
    ['2026-04-14T23:30:00-04:00', 'Posted 15 Apr 2026 HKT', 'Posted 1 day ago', '15 Apr 2026, 11:30 am HKT'],
  ])('preserves the supplied form %s through cards, current detail and Related Jobs', async (value, compact, full, absolute) => {
    const user = userEvent.setup();
    const { opener, card } = await mount(value);
    expect(card.querySelector('.meta-item-date')).toHaveTextContent(compact);
    const draft = screen.getByPlaceholderText('Search Job Description...');
    await user.type(draft, 'unapplied date draft');
    const searches = requests.filter(request => request.path === '/api/jobs/search').length;
    const hash = window.location.hash;
    await user.click(opener);
    const dialog = await screen.findByRole('dialog', { name: 'Posting evidence' });
    expect(within(dialog).getByRole('region', { name: 'Role Evidence' })).toHaveTextContent(full);
    const related = await within(dialog).findByRole('article');
    expect(related).toHaveTextContent(full);
    for (const time of [card.querySelector('time'), dialog.querySelector('.modal-meta-item time'), related.querySelector('time')]) {
      expect(time).toHaveAttribute('datetime', value);
      expect(time).toHaveAttribute('title', `Posted ${absolute}`);
      const isCompact = time === card.querySelector('time');
      expect(time).toHaveAttribute('aria-label', !isCompact && full === 'Posted 1 day ago'
        ? `${full}; Posted ${absolute}` : `Posted ${absolute}`);
      if (!/[Z]|[+-]\d\d:\d\d$/.test(value)) {
        expect(time).not.toHaveTextContent('HKT');
        expect(time).not.toHaveTextContent('days ago');
      }
    }
    if (value.length === 10) expect(dialog.querySelector('.modal-meta-item time')).not.toHaveTextContent('00:00');
    await user.click(within(dialog).getByRole('button', { name: 'Refresh job details', exact: true }));
    await waitFor(() => expect(within(dialog).getByRole('region', { name: 'Role Evidence' })).toHaveTextContent(full));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    expect(draft).toHaveValue('unapplied date draft');
    expect(window.location.hash).toBe(hash);
    expect(requests.filter(request => request.path === '/api/jobs/search')).toHaveLength(searches);
  });

  it.each(['2026-02-30', 'not-a-date'])('keeps invalid %s neutral in all three surfaces', async value => {
    const user = userEvent.setup();
    const { opener, card } = await mount(value);
    expect(card.querySelector('.meta-item-date')).toHaveTextContent('Posted date unavailable');
    expect(card.querySelector('time')).toBeNull();
    await user.click(opener);
    const dialog = await screen.findByRole('dialog', { name: 'Posting evidence' });
    expect(within(dialog).getByRole('region', { name: 'Role Evidence' })).toHaveTextContent('Posted date unavailable');
    const related = await within(dialog).findByRole('article');
    expect(related).toHaveTextContent('Posted date unavailable');
    expect(dialog.querySelector('time')).toBeNull();
  });

  it('preserves missing-card omission and neutral detail/Related Jobs fallbacks', async () => {
    const user = userEvent.setup();
    const { opener, card } = await mount(null);
    expect(card.querySelector('.meta-item-date')).toBeNull();
    await user.click(opener);
    const dialog = await screen.findByRole('dialog', { name: 'Posting evidence' });
    expect(within(dialog).getByRole('region', { name: 'Role Evidence' })).toHaveTextContent('Posted date unavailable');
    expect(await within(dialog).findByRole('article')).toHaveTextContent('Posted date unavailable');
    expect(dialog.querySelector('time')).toBeNull();
  });

  it('counts known instants by Hong Kong calendar day across midnight', async () => {
    vi.mocked(Date.now).mockReturnValue(Date.parse('2026-04-15T16:05:00Z'));
    const user = userEvent.setup();
    const { opener } = await mount('2026-04-15T15:55:00Z');
    await user.click(opener);
    expect(await screen.findByRole('region', { name: 'Role Evidence' })).toHaveTextContent('Posted 1 day ago');
  });

  it('does not describe a known future instant as Posted today', async () => {
    const user = userEvent.setup();
    const { opener } = await mount('2026-04-16T01:00:00Z');
    await user.click(opener);
    const role = await screen.findByRole('region', { name: 'Role Evidence' });
    expect(role).toHaveTextContent('Posted 16 Apr 2026');
    expect(role).not.toHaveTextContent('Posted today');
  });
});
