import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiFetchJson } from '../api/client';
import product from '../fixtures/job_intelligence_product_surfaces.json';
import JobBrowser from './JobBrowser';

vi.mock('../api/client', async original => ({ ...await original(), apiFetchJson: vi.fn() }));
vi.mock('../api/capabilities', () => ({ fetchCapabilities: async () => ({ search: Object.fromEntries(
  ['lexical', 'semantic', 'hybrid'].map(mode => [mode, { available: true }]),
) }) }));
const facets = { sources: [], employment_types: [], source_classifications: [] };
const deferred = () => { let resolve, reject; const promise = new Promise((done, fail) => { resolve = done; reject = fail; }); return { promise, resolve, reject }; };
const calls = () => apiFetchJson.mock.calls.filter(([url]) => url.endsWith('/jobs/search'));
const updates = () => screen.getByRole('status', { name: 'Job result updates', exact: true });
const field = () => screen.getByRole('textbox', { name: 'Search Job Description', exact: true });
const rows = [1, 2].map(index => ({ ...product.job_search.jobs[0], id: `read-status-${index}`, title: `Read status ${index}` }));
function payload(body, { total = 2, jobs = rows, kind = 'exhaustive' } = {}) {
  return { ...product.job_search, jobs, total, page: body.page, page_size: body.page_size,
    total_pages: Math.ceil(total / body.page_size), applied_scope: body.scope, result_kind: kind,
    result_limit: kind === 'ranked' ? 1000 : null, ranked_candidate_count: kind === 'ranked' ? total : null };
}
function reads(handler) {
  apiFetchJson.mockImplementation(async (url, options) => url.endsWith('/jobs/filters') ? product.job_filters
    : url.endsWith('/jobs/search/facets') ? facets : handler(JSON.parse(options.body)));
}
beforeEach(() => {
  window.history.replaceState(null, '', '#jobs'); sessionStorage.clear(); localStorage.clear();
  reads(body => payload(body));
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it('keeps one persistent initial and completion status outside every busy ancestor', async () => {
  const first = deferred(); reads(() => first.promise); render(<JobBrowser />);
  const status = updates(); expect(status).toHaveTextContent('Loading job results.');
  expect(status).toHaveAttribute('aria-live', 'polite'); expect(status).toHaveAttribute('aria-atomic', 'true');
  expect(status.closest('[aria-busy="true"]')).toBeNull();
  const result = screen.getByRole('region', { name: 'Job results', exact: true }); expect(result).toHaveAttribute('aria-busy', 'true');
  expect(screen.getByRole('status', { name: 'Loading job results', exact: true })).toHaveAttribute('aria-live', 'off');
  await act(async () => first.resolve(payload(JSON.parse(calls()[0][1].body))));
  await waitFor(() => expect(status).toHaveTextContent('Search complete. 2 matching jobs. Page 1 of 1.'));
  expect(updates()).toBe(status); expect(result).toHaveAttribute('aria-busy', 'false');
  expect(screen.getByRole('status', { name: 'Job results freshness', exact: true })).toHaveAttribute('aria-live', 'off');
});

it('keeps completion quiet on later text/mode edits and independent facet failure', async () => {
  const user = userEvent.setup(), facet = deferred();
  apiFetchJson.mockImplementation(async (url, options) => url.endsWith('/jobs/filters') ? product.job_filters
    : url.endsWith('/jobs/search/facets') ? facet.promise : payload(JSON.parse(options.body)));
  render(<JobBrowser />); await waitFor(() => expect(updates()).toHaveTextContent('Search complete. 2 matching jobs. Page 1 of 1.'));
  const status = updates(), text = status.textContent;
  await act(async () => facet.reject(new Error('Independent facet unavailable')));
  await user.type(field(), 'Later draft 中文'); await user.selectOptions(screen.getByRole('combobox', { name: 'Search mode', exact: true }), 'hybrid');
  expect(updates()).toBe(status); expect(status.textContent).toBe(text); expect(calls()).toHaveLength(1);
});

it('clears polite read feedback on failure and retains the same node through exact retry to zero', async () => {
  const user = userEvent.setup(), failed = deferred(); let readCount = 0;
  reads(body => ++readCount === 2 ? failed.promise : payload(body, readCount > 2 ? { total: 0, jobs: [] } : {}));
  render(<JobBrowser />); await waitFor(() => expect(updates()).toHaveTextContent('Search complete. 2 matching jobs. Page 1 of 1.'));
  const status = updates(), card = screen.getAllByRole('article')[0];
  await user.type(field(), 'Python'); await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
  expect(status).toHaveTextContent('Updating job results. Previous results remain visible.');
  expect(status.closest('[aria-busy="true"]')).toBeNull(); expect(screen.getAllByRole('article')[0]).toBe(card);
  await act(async () => failed.reject(new Error('Current read unavailable')));
  expect(await screen.findByRole('alert', { name: 'Job results read', exact: true })).toHaveTextContent('Current read unavailable');
  expect(status).toBeEmptyDOMElement(); await user.clear(field()); await user.type(field(), 'Later unapplied');
  const captured = calls()[1][1].body; await user.click(screen.getByRole('button', { name: 'Retry job results', exact: true }));
  await waitFor(() => expect(status).toHaveTextContent('Search complete. No jobs matched the applied search.'));
  expect(updates()).toBe(status); expect(calls()[2][1].body).toBe(captured); expect(field()).toHaveValue('Later unapplied');
  expect(screen.getByRole('status', { name: 'Empty job results', exact: true })).toHaveAttribute('aria-live', 'off');
});

it.each(['lexical', 'semantic', 'hybrid'])('announces only the final strict-descending %s correction', async mode => {
  const user = userEvent.setup(), final = deferred(); let shrinking = false;
  reads(body => !shrinking ? payload(body, { total: 73, kind: body.retrieval_mode === 'lexical' ? 'exhaustive' : 'ranked' })
    : body.page === 4 ? payload(body, { total: 49, jobs: [] })
      : body.page === 3 ? payload(body, { total: 25, jobs: [] }) : final.promise);
  render(<JobBrowser />); await screen.findAllByRole('article'); await user.type(field(), 'Python');
  await user.selectOptions(screen.getByRole('combobox', { name: 'Search mode', exact: true }), mode);
  await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
  for (const page of [2, 3]) {
    await user.click(screen.getByRole('button', { name: 'Next', exact: true }));
    await waitFor(() => expect(updates()).toHaveTextContent(`Page ${page} of 4.`));
  }
  const status = updates(), messages = []; const observer = new MutationObserver(() => messages.push(status.textContent));
  observer.observe(status, { subtree: true, childList: true, characterData: true });
  try {
    shrinking = true; await user.click(screen.getByRole('button', { name: 'Next', exact: true }));
    await waitFor(() => expect(JSON.parse(calls().at(-1)[1].body).page).toBe(2));
    expect(status).toHaveTextContent('Updating job results. Previous results remain visible.');
    expect(messages.every(message => message === 'Updating job results. Previous results remain visible.')).toBe(true);
    await act(async () => final.resolve(payload(JSON.parse(calls().at(-1)[1].body), {
      total: 25, jobs: [rows[0]], kind: mode === 'lexical' ? 'exhaustive' : 'ranked',
    })));
    await waitFor(() => expect(status).toHaveTextContent(`Search complete. 25 ${mode === 'lexical' ? 'matching jobs' : 'ranked results'}. Page 2 of 2.`));
    expect(messages).not.toContain('Search complete. 49 matching jobs. Page 3 of 3.'); expect(updates()).toBe(status);
  } finally { observer.disconnect(); }
});

it.each(['success', 'failure'])('ignores obsolete %s and finally while the replacement read owns status', async outcome => {
  const user = userEvent.setup(), old = deferred(), current = deferred(); let count = 0;
  reads(body => ++count === 2 ? old.promise : count === 3 ? current.promise : payload(body));
  const view = render(<JobBrowser routeHash="#jobs" />); await screen.findAllByRole('article');
  await user.type(field(), 'Old criteria'); await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
  const status = updates(), oldBody = JSON.parse(calls()[1][1].body);
  window.history.replaceState(null, '', '#jobs?source_site=manual'); view.rerender(<JobBrowser routeHash="#jobs?source_site=manual" />);
  await waitFor(() => expect(calls()).toHaveLength(3));
  const currentBody = JSON.parse(calls()[2][1].body); expect(calls()[1][1].signal.aborted).toBe(true);
  await act(async () => { if (outcome === 'success') old.resolve(payload(oldBody, { total: 1, jobs: [rows[0]] })); else old.reject(new Error('Obsolete read failure')); });
  expect(status).toHaveTextContent('Updating job results. Previous results remain visible.');
  expect(screen.getByRole('region', { name: 'Job results', exact: true })).toHaveAttribute('aria-busy', 'true');
  expect(screen.queryByRole('alert', { name: 'Job results read', exact: true })).not.toBeInTheDocument();
  await act(async () => current.resolve(payload(currentBody, { total: 1, jobs: [rows[0]] })));
  await waitFor(() => expect(status).toHaveTextContent('Search complete. 1 matching job. Page 1 of 1.'));
  expect(updates()).toBe(status);
});
