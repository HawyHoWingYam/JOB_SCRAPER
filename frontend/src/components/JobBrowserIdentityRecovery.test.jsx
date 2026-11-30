import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import product from '../fixtures/job_intelligence_product_surfaces.json';
import { apiFetchJson } from '../api/client';
import JobBrowser from './JobBrowser';
import { JOB_BROWSER_SESSION_KEY } from './jobBrowserSessionStorage';
import { JOB_BROWSER_SEARCH_HISTORY_KEY } from './jobBrowserSearchHistory';

vi.mock('../api/client', async original => ({ ...await original(), apiFetchJson: vi.fn() }));
vi.mock('../api/capabilities', () => ({ fetchCapabilities: async () => ({ search: {} }) }));
const row = index => ({ ...product.job_search.jobs[0], id: `opaque/Job-${index}`, title: 'Shared role', company_name: 'Shared company' });
const response = (jobs = [row(1), row(2)]) => ({ ...product.job_search, jobs, total: jobs.length, total_pages: jobs.length ? 1 : 0 });
const searchCalls = () => apiFetchJson.mock.calls.filter(([url]) => url.endsWith('/jobs/search'));
const facets = { sources: [], employment_types: [], source_classifications: [] };
beforeEach(() => {
  window.history.replaceState(null, '', '#jobs'); sessionStorage.clear(); localStorage.clear();
  apiFetchJson.mockImplementation(async (url, options) => url.endsWith('/jobs/filters') ? product.job_filters
    : url.endsWith('/jobs/search/facets') ? facets
      : { ...response(), applied_scope: JSON.parse(options.body).scope });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it.each([null, {}, { ...row(2), id: undefined }, { ...row(2), id: null },
  { ...row(2), id: ' ' }, { ...row(2), id: 1 }, { ...row(2), id: row(1).id },
])('keeps initial identity failure unavailable and retries the captured search: %j', async damaged => {
  const user = userEvent.setup();
  apiFetchJson.mockImplementation(async (url, options) => url.endsWith('/jobs/filters') ? product.job_filters
    : url.endsWith('/jobs/search/facets') ? facets
      : { ...response([row(1), damaged]), applied_scope: JSON.parse(options.body).scope });
  render(<JobBrowser />);
  const retry = await screen.findByRole('button', { name: 'Retry job results' });
  expect(screen.queryAllByRole('article')).toHaveLength(0);
  expect(screen.queryByRole('status', { name: 'Empty job results' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Export results' })).toBeDisabled();
  const captured = searchCalls().at(-1)[1].body;
  await user.type(screen.getByRole('textbox', { name: 'Search Job Description', exact: true }), 'Later draft');
  apiFetchJson.mockImplementation(async (url, options) => url.endsWith('/jobs/search')
    ? { ...response(), applied_scope: JSON.parse(options.body).scope } : facets);
  await user.click(retry);
  await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(2));
  expect(searchCalls().at(-1)[1].body).toBe(captured);
  expect(screen.getByRole('textbox', { name: 'Search Job Description', exact: true })).toHaveValue('Later draft');
});

it('retains whole accepted cards, scope, stored bytes and later draft on ambiguous replacement', async () => {
  const user = userEvent.setup(); render(<JobBrowser />);
  await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(2));
  const cards = screen.getAllByRole('article');
  const stored = sessionStorage.getItem(JOB_BROWSER_SESSION_KEY);
  await user.type(screen.getByRole('textbox', { name: 'Search Job Description', exact: true }), 'Submitted query');
  apiFetchJson.mockImplementation(async (url, options) => url.endsWith('/jobs/search')
    ? { ...response([row(1), { ...row(1), title: 'Wrong other card' }]), applied_scope: JSON.parse(options.body).scope }
    : facets);
  await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
  const retry = await screen.findByRole('button', { name: 'Retry job results' });
  expect(screen.getAllByRole('article')).toEqual(cards);
  expect(screen.queryByText('Wrong other card')).not.toBeInTheDocument();
  expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(stored);
  const captured = searchCalls().at(-1)[1].body;
  const field = screen.getByRole('textbox', { name: 'Search Job Description', exact: true });
  await user.clear(field); await user.type(field, 'Later draft');
  apiFetchJson.mockImplementation(async (url, options) => url.endsWith('/jobs/search')
    ? { ...response(), applied_scope: JSON.parse(options.body).scope } : facets);
  await user.click(retry);
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Retry job results' })).not.toBeInTheDocument());
  expect(searchCalls().at(-1)[1].body).toBe(captured);
  expect(field).toHaveValue('Later draft');
});

it('discards an obsolete ambiguous page before decoding or changing a newer route', async () => {
  let finish;
  apiFetchJson.mockImplementation(url => url.endsWith('/jobs/search')
    ? new Promise(resolve => { finish = resolve; }) : Promise.resolve(url.endsWith('/jobs/filters') ? product.job_filters : facets));
  render(<JobBrowser />);
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  window.history.replaceState(null, '', '#add-job');
  await act(async () => finish(response([row(1), row(1)])));
  expect(window.location.hash).toBe('#add-job');
  expect(screen.queryByRole('button', { name: 'Retry job results' })).not.toBeInTheDocument();
  expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBeNull();
});

it('keeps malformed initial result counts unknown until exact read retry succeeds', async () => {
  const user = userEvent.setup();
  apiFetchJson.mockImplementation(async (url, options) => url.endsWith('/jobs/search')
    ? { ...response([]), total: '0', applied_scope: JSON.parse(options.body).scope }
    : url.endsWith('/jobs/filters') ? product.job_filters : facets);
  render(<JobBrowser />);
  const retry = await screen.findByRole('button', { name: 'Retry job results' });
  expect(screen.queryByRole('status', { name: 'Empty job results' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Export results' })).toBeDisabled();
  expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBeNull();
  const captured = searchCalls().at(-1)[1].body;
  apiFetchJson.mockImplementation(async (url, options) => url.endsWith('/jobs/search')
    ? { ...response(), applied_scope: JSON.parse(options.body).scope } : facets);
  await user.click(retry);
  await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(2));
  expect(searchCalls().at(-1)[1].body).toBe(captured);
});

it.each([{ total: { value: 2 } }, { total_pages: '2' }, { applied_scope: { layers: {} } },
  { total: 25, page_size: 24, total_pages: 1 }, { page_size: 1, total: 1, total_pages: 1, jobs: [row(1), row(2)] },
  { page: 2, total_pages: 1 }, { total: 2, result_kind: 'ranked', result_limit: 1 },
  { total: 2, result_kind: 'ranked', ranked_candidate_count: 1 },
])(
  'rejects all malformed result metadata before replacing accepted state: %j', async damage => {
    const user = userEvent.setup(); render(<JobBrowser />);
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(2));
    const field = screen.getByRole('textbox', { name: 'Search Job Description', exact: true });
    await user.type(field, 'Accepted criteria');
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await waitFor(() => expect(field).toHaveValue(''));
    const cards = screen.getAllByRole('article');
    const stored = sessionStorage.getItem(JOB_BROWSER_SESSION_KEY);
    const history = localStorage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY);
    const hash = window.location.hash;
    const facetReads = apiFetchJson.mock.calls.filter(([url]) => url.endsWith('/jobs/search/facets')).length;
    await user.type(field, 'Damaged criteria');
    apiFetchJson.mockImplementation(async (url, options) => url.endsWith('/jobs/search')
      ? { ...response([row(3)]), applied_scope: JSON.parse(options.body).scope, ...damage } : facets);
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    const retry = await screen.findByRole('button', { name: 'Retry job results' });
    expect(screen.getAllByRole('article')).toEqual(cards);
    expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(stored);
    expect(localStorage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY)).toBe(history);
    expect(window.location.hash).toBe(hash);
    expect(apiFetchJson.mock.calls.filter(([url]) => url.endsWith('/jobs/search/facets'))).toHaveLength(facetReads);
    const captured = searchCalls().at(-1)[1].body;
    await user.clear(field); await user.type(field, 'Later draft');
    apiFetchJson.mockImplementation(async (url, options) => url.endsWith('/jobs/search')
      ? { ...response(), applied_scope: JSON.parse(options.body).scope } : facets);
    await user.click(retry);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Retry job results' })).not.toBeInTheDocument());
    expect(searchCalls().at(-1)[1].body).toBe(captured);
    expect(field).toHaveValue('Later draft');
    expect(JSON.parse(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).scope.layers[0].text_expression).toBe('Damaged criteria');
  },
);
