import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import productFixture from '../fixtures/job_intelligence_product_surfaces.json';

const api = vi.hoisted(() => ({
  apiFetchJson: vi.fn(),
  fetchCapabilities: vi.fn(),
}));

vi.mock('../api/client', async (importOriginal) => ({
  ...await importOriginal(), apiFetchJson: api.apiFetchJson,
}));
vi.mock('../api/capabilities', () => ({
  fetchCapabilities: api.fetchCapabilities,
}));

import JobBrowser from './JobBrowser';
import { JOB_BROWSER_SESSION_KEY } from './jobBrowserSessionStorage';
import { JOB_BROWSER_SEARCH_HISTORY_KEY } from './jobBrowserSearchHistory';
import { JOB_BROWSER_SAVED_SEARCHES_KEY, saveJobBrowserSearch } from './jobBrowserSavedSearches';
const { apiFetchJson: realApiFetchJson } = await vi.importActual('../api/client');

function createDeferredSearchResponse() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return {
    promise,
    reject,
    resolve(payload) {
      resolve({
        ok: true,
        json: () => Promise.resolve(payload),
      });
    },
  };
}

function searchPayloadWithTitle(title) {
  return {
    ...productFixture.job_search,
    facets: searchFacets(),
    jobs: [{
      ...productFixture.job_search.jobs[0],
      id: title.toLowerCase().replaceAll(' ', '-'),
      title,
    }],
    total: 1,
    total_pages: 1,
  };
}

function searchFacets() {
  const sourceClassifications = productFixture.job_filters.source_classifications.map(
    (option, index) => ({
      ...option,
      parent_id: index === 0 ? null : 'jobsdb:6281',
      count: index === 0 ? 3 : 2,
    }),
  );
  return {
    sources: [
      { id: 'jobsdb', label: 'JobsDB', count: 3 },
      { id: 'ctgoodjobs', label: 'CTGoodJobs', count: 0 },
      { id: 'offertoday', label: 'OfferToday', count: 0 },
      { id: 'manual', label: 'Manual Entry', count: 2 },
    ],
    employment_types: productFixture.job_filters.employment_types.map(
      (option) => ({ id: option.code, label: option.label, order: option.order, count: 2 }),
    ),
    source_classifications: sourceClassifications,
  };
}

function fetchCallsFor(pathname) {
  return globalThis.fetch.mock.calls.filter(([input]) => (
    new URL(String(input), 'http://localhost').pathname === pathname
  ));
}

function jobSearchCalls() {
  return fetchCallsFor('/api/jobs/search');
}

function facetSearchCalls() {
  return fetchCallsFor('/api/jobs/search/facets');
}

function jobSearchPayload(overrides = {}) {
  return {
    ...productFixture.job_search,
    facets: searchFacets(),
    ...overrides,
  };
}

function mockSessionPageReads(resolveRead) {
  const baseFetch = globalThis.fetch;
  globalThis.fetch = vi.fn((input, options) => (
    new URL(String(input), 'http://localhost').pathname === '/api/jobs/search'
      ? resolveRead(JSON.parse(options.body)) : baseFetch(input, options)
  ));
}

function sessionPageResponse(request, overrides = {}) {
  return Promise.resolve({ ok: true, json: async () => jobSearchPayload({
    applied_scope: request.scope, page: request.page, total: 25, total_pages: 2,
    jobs: [{ ...productFixture.job_search.jobs[0], id: `page-${request.page}`, title: `Accepted page ${request.page}` }],
    ...overrides,
  }) });
}

function mockDownloads() {
  const nativeURL = globalThis.URL;
  const download = vi.fn(() => 'blob:export');
  vi.stubGlobal('URL', class extends nativeURL {
    static createObjectURL = download;
    static revokeObjectURL = vi.fn();
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  return download;
}

// Existing filter regressions explicitly open the disclosed editing controls.
function renderWithFilters(ui) {
  const result = render(ui);
  const toggle = screen.queryByRole('button', { name: 'Filters', exact: true });
  if (toggle) fireEvent.click(toggle);
  return result;
}

describe('JobBrowser governed filters', () => {
    beforeEach(() => {
        window.history.replaceState(null, '', '#jobs');
        window.sessionStorage.clear();
        window.localStorage.clear();
    api.apiFetchJson.mockReset();
    api.fetchCapabilities.mockReset();
    api.fetchCapabilities.mockResolvedValue({
      search: {
        semantic: { available: true },
        hybrid: { available: true },
      },
    });
    api.apiFetchJson.mockImplementation((url, options) => {
      const path = String(url);
      if (path.includes('/jobs/filters')) {
        return Promise.resolve(productFixture.job_filters);
      }
      return realApiFetchJson(url, options);
    });
    globalThis.fetch = vi.fn((input, options) => {
      const url = new URL(String(input), 'http://localhost');
      if (!options?.body) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(productFixture.job_detail),
        });
      }
      if (url.pathname === '/api/jobs/search/facets') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(searchFacets()),
        });
      }
      const request = JSON.parse(options.body);
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(jobSearchPayload({
          applied_scope: request.scope,
          facets: null,
        })),
      });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each(['lexical', 'semantic', 'hybrid'])('returns to its last accepted %s page with the complete scope after remount', async mode => {
    const user = userEvent.setup();
    const scope = { layers: [
      { client_id: 'retained-root', text_expression: 'Python', structured_filters: {} },
      { client_id: 'retained-narrow', text_expression: 'Engineer', structured_filters: {} },
    ] };
    sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, JSON.stringify({ version: 1, scope, retrieval_mode: mode }));
    globalThis.fetch = vi.fn((input, options) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === '/api/jobs/search/facets') {
        return Promise.resolve({ ok: true, json: async () => searchFacets() });
      }
      const request = JSON.parse(options.body);
      return Promise.resolve({ ok: true, json: async () => jobSearchPayload({
        applied_scope: request.scope, page: request.page, total: 25, total_pages: 2,
        jobs: [{ ...productFixture.job_search.jobs[0], id: `page-${request.page}`, title: `Accepted page ${request.page}` }],
      }) });
    });
    const first = render(<JobBrowser />);
    await screen.findByText('Accepted page 1');
    await user.click(screen.getByRole('button', { name: 'Next', exact: true }));
    await screen.findByText('Accepted page 2');
    await user.type(screen.getByRole('textbox', { name: 'Search Job Description', exact: true }), 'Unapplied Rust');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Search mode', exact: true }), 'lexical');
    const priorCount = jobSearchCalls().length;
    const acceptedScope = JSON.parse(jobSearchCalls().at(-1)[1].body).scope;
    first.unmount();
    render(<JobBrowser />);
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(priorCount + 1));
    expect(JSON.parse(jobSearchCalls().at(-1)[1].body)).toMatchObject({
      scope: acceptedScope, retrieval_mode: mode, page: 2, page_size: 24,
    });
    await screen.findByText('Accepted page 2');
    expect(JSON.parse(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY))).toMatchObject({
      page: 2, scope: acceptedScope, retrieval_mode: mode,
    });
  });

  it('keeps the accepted corpus page through a failed next read and saves its exact successful retry', async () => {
    const user = userEvent.setup();
    let failPage = true;
    mockSessionPageReads(request => request.page === 2 && failPage
      ? Promise.resolve({ ok: false, status: 503, headers: new Headers(),
        json: async () => ({ detail: 'Controlled page delivery failure' }) })
      : sessionPageResponse(request));
    render(<JobBrowser />);
    await screen.findByText('Accepted page 1');
    expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Next', exact: true }));
    expect(await screen.findByRole('alert', { name: 'Job results read' })).toHaveTextContent('Controlled page delivery failure');
    expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBeNull();
    await user.type(screen.getByRole('textbox', { name: 'Search Job Description', exact: true }), 'Unapplied Rust');
    failPage = false;
    await user.click(screen.getByRole('button', { name: 'Retry job results', exact: true }));
    await screen.findByText('Accepted page 2');
    expect(JSON.parse(jobSearchCalls().at(-1)[1].body)).toMatchObject({ page: 2, scope: { layers: [] } });
    expect(JSON.parse(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY))).toMatchObject({ page: 2, scope: { layers: [] } });
    expect(screen.getByRole('textbox', { name: 'Search Job Description', exact: true })).toHaveValue('Unapplied Rust');
  });

  it('persists only the final corrected page after a restored collection shrinks twice', async () => {
    const scope = { layers: [{ client_id: 'retained', text_expression: 'Python', structured_filters: {} }] };
    sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, JSON.stringify({ version: 1, scope, retrieval_mode: 'hybrid', page: 4 }));
    mockSessionPageReads(request => sessionPageResponse(request, request.page > 2
      ? { jobs: [], total: request.page === 4 ? 49 : 25, total_pages: request.page === 4 ? 3 : 2 } : {}));
    render(<JobBrowser />);
    await screen.findByText('Accepted page 2');
    expect(jobSearchCalls().map(([, options]) => JSON.parse(options.body).page)).toEqual([4, 3, 2]);
    expect(JSON.parse(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY))).toMatchObject({ page: 2, retrieval_mode: 'hybrid' });
  });

  it('normalizes a restored later page to page1 after a true empty result', async () => {
    const scope = { layers: [{ client_id: 'retained', text_expression: 'Python', structured_filters: {} }] };
    sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, JSON.stringify({ version: 1, scope, retrieval_mode: 'lexical', page: 4 }));
    mockSessionPageReads(request => sessionPageResponse(request, { jobs: [], total: 0, total_pages: 0 }));
    render(<JobBrowser />);
    await waitFor(() => expect(JSON.parse(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).page).toBe(1));
    expect(jobSearchCalls()).toHaveLength(1);
    expect(JSON.parse(jobSearchCalls()[0][1].body).page).toBe(4);
    expect(JSON.parse(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).scope.layers[0].text_expression).toBe('Python');
  });

  it('preserves invalid criteria bytes during fallback paging even after a failed explicit replacement', async () => {
    const user = userEvent.setup();
    const raw = JSON.stringify({ version: 1, scope: { layers: [null] }, page: 4 });
    sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, raw);
    let failReplacement = true;
    mockSessionPageReads(request => request.scope.layers.length && failReplacement
      ? Promise.resolve({ ok: false, status: 503, headers: new Headers(),
        json: async () => ({ detail: 'Controlled replacement failure' }) })
      : sessionPageResponse(request));
    render(<JobBrowser />);
    await screen.findByText('Accepted page 1');
    await user.type(screen.getByRole('textbox', { name: 'Search Job Description', exact: true }), 'Reviewed Python');
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    expect(await screen.findByRole('alert', { name: 'Job results read' })).toHaveTextContent('Controlled replacement failure');
    expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(raw);
    await user.click(screen.getByRole('button', { name: 'Next', exact: true }));
    await screen.findByText('Accepted page 2');
    expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(raw);
    expect(screen.getByRole('alert', { name: 'Saved search restoration' })).toBeInTheDocument();
    failReplacement = false;
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await screen.findByText('Accepted page 1');
    expect(JSON.parse(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY))).toMatchObject({ page: 1,
      scope: { layers: [expect.objectContaining({ text_expression: 'Reviewed Python' })] } });
    expect(screen.queryByRole('alert', { name: 'Saved search restoration' })).not.toBeInTheDocument();
  });

  it('protects invalid bytes during a failed fallback while accepted rows remain pageable', async () => {
    const user = userEvent.setup();
    const scope = { layers: [{ client_id: 'retained', text_expression: 'Python', structured_filters: {} }] };
    sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, JSON.stringify({ version: 1, scope, retrieval_mode: 'lexical' }));
    mockSessionPageReads(request => request.scope.layers.length === 0
      ? Promise.resolve({ ok: false, status: 503, headers: new Headers(),
        json: async () => ({ detail: 'Controlled retained fallback failure' }) })
      : sessionPageResponse(request));
    const view = render(<JobBrowser routeHash="#jobs" />);
    await screen.findByText('Accepted page 1');
    const raw = JSON.stringify({ version: 1, scope: { layers: [null] }, page: 4 });
    sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, raw);
    window.location.hash = '#jobs?return=1';
    view.rerender(<JobBrowser routeHash={window.location.hash} />);
    expect(await screen.findByRole('alert', { name: 'Job results read' })).toHaveTextContent('Controlled retained fallback failure');
    expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(raw);
    await user.click(screen.getByRole('button', { name: 'Next', exact: true }));
    await screen.findByText('Accepted page 2');
    expect(JSON.parse(jobSearchCalls().at(-1)[1].body).scope.layers[0].text_expression).toBe('Python');
    expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(raw);
    expect(screen.getByRole('alert', { name: 'Saved search restoration' })).toBeInTheDocument();
  });

  it('starts an explicit Source route at page1 despite a stored later Meaning page', async () => {
    const scope = { layers: [{ client_id: 'retained', text_expression: 'Python', structured_filters: {} }] };
    sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, JSON.stringify({ version: 1, scope, retrieval_mode: 'semantic', page: 4 }));
    window.location.hash = '#jobs?source_site=jobsdb';
    mockSessionPageReads(request => sessionPageResponse(request));
    render(<JobBrowser routeHash={window.location.hash} />);
    await screen.findByText('Accepted page 1');
    const request = JSON.parse(jobSearchCalls()[0][1].body);
    expect(request).toMatchObject({ page: 1, retrieval_mode: 'lexical',
      scope: { layers: [expect.objectContaining({ structured_filters: expect.objectContaining({ source_site: 'jobsdb' }) })] } });
    expect(JSON.parse(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY))).toMatchObject({ page: 1, retrieval_mode: 'lexical' });
  });

  it('ignores an obsolete pending page after unmount while the new session read succeeds', async () => {
    const user = userEvent.setup();
    const pending = createDeferredSearchResponse();
    mockSessionPageReads(request => request.page === 2 ? pending.promise : sessionPageResponse(request));
    const first = render(<JobBrowser />);
    await screen.findByText('Accepted page 1');
    await user.click(screen.getByRole('button', { name: 'Next', exact: true }));
    const oldRequest = JSON.parse(jobSearchCalls().at(-1)[1].body);
    first.unmount();
    render(<JobBrowser />);
    await screen.findByText('Accepted page 1');
    const stored = sessionStorage.getItem(JOB_BROWSER_SESSION_KEY);
    await act(async () => pending.resolve(jobSearchPayload({
      jobs: [{ ...productFixture.job_search.jobs[0], id: 'obsolete-page2', title: 'Obsolete page 2' }],
      total: 25, total_pages: 2, applied_scope: oldRequest.scope,
    })));
    expect(screen.queryByText('Obsolete page 2')).not.toBeInTheDocument();
    expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(stored);
  });

  it.each([
    ['null layer', { layers: [null] }],
    ['dropped filter', { layers: [{ client_id: 'bad', text_expression: 'Python', structured_filters: { skill_ids: {} } }] }],
    ['unsupported source', { layers: [{ client_id: 'bad', text_expression: '', structured_filters: { source_site: 'unknown' } }] }],
  ])('explains %s session recovery, preserves its bytes on automatic fallback and replaces it only on explicit success', async (_label, scope) => {
    const user = userEvent.setup();
    const raw = JSON.stringify({ version: 1, scope, retrieval_mode: 'hybrid' });
    sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, raw);
    render(<JobBrowser />);
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(1));
    expect(screen.getByRole('alert', { name: 'Saved search restoration' })).toHaveTextContent('have not been applied');
    const initial = JSON.parse(jobSearchCalls().at(-1)[1].body);
    expect(initial.scope).toEqual({ layers: [] }); expect(initial.retrieval_mode).toBe('lexical');
    expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(raw);
    await user.type(screen.getByRole('textbox', { name: 'Search Job Description', exact: true }), 'Reviewed Python');
    expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(raw);
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(2));
    expect(screen.queryByRole('alert', { name: 'Saved search restoration' })).not.toBeInTheDocument();
    expect(JSON.parse(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).scope.layers[0].text_expression).toBe('Reviewed Python');
  });

  it('preserves damaged tab criteria through an automatic fallback failure and its exact retry', async () => {
    const user = userEvent.setup(); const raw = JSON.stringify({ version: 1, scope: { layers: [null] } });
    sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, raw);
    const original = globalThis.fetch.getMockImplementation(); let fail = true;
    globalThis.fetch.mockImplementation((input, options) => {
      if (new URL(String(input), 'http://localhost').pathname === '/api/jobs/search' && fail) {
        return Promise.resolve(new Response(JSON.stringify({ detail: 'Fresh read unavailable' }), { status: 503 }));
      }
      return original(input, options);
    });
    render(<JobBrowser />);
    await screen.findByRole('button', { name: 'Retry job results', exact: true });
    expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(raw);
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Retry job results', exact: true }));
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(1));
    expect(JSON.parse(jobSearchCalls().at(-1)[1].body).scope).toEqual({ layers: [] });
    expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(raw);
    expect(screen.getByRole('alert', { name: 'Saved search restoration' })).toBeVisible();
  });

  it.each(['#jobs?source_site=manual', '#jobs?skill_ids=retained-skill'])('keeps explicit route %s ahead of malformed tab criteria', async routeHash => {
    sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, JSON.stringify({ version: 1, scope: { layers: [null] } }));
    window.location.hash = routeHash; render(<JobBrowser routeHash={routeHash} />);
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(1));
    expect(screen.queryByRole('alert', { name: 'Saved search restoration' })).not.toBeInTheDocument();
    expect(JSON.parse(jobSearchCalls().at(-1)[1].body).scope.layers).toHaveLength(1);
    expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).not.toContain('null');
  });

  it('keeps invalid stored criteria through failed explicit replacement and preserves later edits through captured retry', async () => {
    const user = userEvent.setup(); const raw = JSON.stringify({ version: 1, scope: { layers: [null] } });
    sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, raw);
    render(<JobBrowser />); await waitFor(() => expect(facetSearchCalls()).toHaveLength(1));
    const original = globalThis.fetch.getMockImplementation(); let fail = true;
    globalThis.fetch.mockImplementation((input, options) => {
      if (new URL(String(input), 'http://localhost').pathname === '/api/jobs/search' && fail) {
        return Promise.resolve(new Response(JSON.stringify({ detail: 'Reviewed replacement unavailable' }), { status: 503 }));
      }
      return original(input, options);
    });
    const input = screen.getByRole('textbox', { name: 'Search Job Description', exact: true });
    await user.type(input, 'Reviewed Python');
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await screen.findByRole('button', { name: 'Retry job results', exact: true });
    expect(screen.getByRole('alert', { name: 'Saved search restoration' })).toBeVisible();
    expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(raw);
    const requested = JSON.parse(jobSearchCalls().at(-1)[1].body).scope;
    await user.clear(input); await user.type(input, 'Later unapplied Rust'); fail = false;
    await user.click(screen.getByRole('button', { name: 'Retry job results', exact: true }));
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(2));
    expect(JSON.parse(jobSearchCalls().at(-1)[1].body).scope).toEqual(requested);
    expect(JSON.parse(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).scope).toEqual(requested);
    expect(input).toHaveValue('Later unapplied Rust');
    expect(screen.queryByRole('alert', { name: 'Saved search restoration' })).not.toBeInTheDocument();
  });

  it('allows explicit unfiltered New search to replace unreadable tab storage', async () => {
    const user = userEvent.setup(); sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, '{unreadable');
    render(<JobBrowser />); await waitFor(() => expect(facetSearchCalls()).toHaveLength(1));
    expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe('{unreadable');
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(2));
    expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBeNull();
    expect(screen.queryByRole('alert', { name: 'Saved search restoration' })).not.toBeInTheDocument();
  });

  it.each(['semantic', 'hybrid'])('restores the successful %s mode across remount despite a later unapplied Keyword selection', async mode => {
    const user = userEvent.setup(); mockDownloads();
    const original = globalThis.fetch;
    globalThis.fetch = vi.fn((input, options) => {
      if (new URL(String(input), 'http://localhost').pathname === '/api/jobs/search/export') {
        return Promise.resolve({ ok: true, blob: async () => new Blob(['job_id,title\nfixture,Python']), headers: new Headers() });
      }
      return original(input, options);
    });
    const view = render(<JobBrowser />);
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(1));
    await user.selectOptions(screen.getByLabelText('Search mode', { exact: true }), mode);
    await user.type(screen.getByRole('textbox', { name: 'Search Job Description', exact: true }), 'Python');
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(2));
    const applied = JSON.parse(jobSearchCalls().at(-1)[1].body);
    await user.selectOptions(screen.getByLabelText('Search mode', { exact: true }), 'lexical');
    view.unmount(); render(<JobBrowser />);
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(3));
    const restored = JSON.parse(jobSearchCalls().at(-1)[1].body);
    expect(restored.retrieval_mode).toBe(mode); expect(restored.scope).toEqual(applied.scope); expect(restored.page).toBe(1);
    expect(JSON.parse(facetSearchCalls().at(-1)[1].body).retrieval_mode).toBe(mode);
    expect(screen.getByLabelText('Search mode', { exact: true })).toHaveValue(mode);
    expect(JSON.parse(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).retrieval_mode).toBe(mode);
    expect(screen.queryByRole('region', { name: 'Restored search draft' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Export \d+ results$/ }));
    await waitFor(() => expect(fetchCallsFor('/api/jobs/search/export')).toHaveLength(1));
    expect(JSON.parse(fetchCallsFor('/api/jobs/search/export')[0][1].body)).toEqual({ scope: restored.scope, retrieval_mode: mode });
  });

  it('uses Keyword for an explicit Source route instead of an unrelated unapplied Meaning draft', async () => {
    const user = userEvent.setup(); const view = render(<JobBrowser routeHash="#jobs" />);
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(1));
    await user.selectOptions(screen.getByLabelText('Search mode', { exact: true }), 'semantic');
    window.location.hash = '#jobs?source_site=manual';
    view.rerender(<JobBrowser routeHash="#jobs?source_site=manual" />);
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(2));
    const request = JSON.parse(jobSearchCalls().at(-1)[1].body);
    expect(request.retrieval_mode).toBe('lexical'); expect(request.scope.layers[0].structured_filters.source_site).toBe('manual');
    expect(screen.getByLabelText('Search mode', { exact: true })).toHaveValue('lexical');
  });

  it('keeps all failed unavailable-mode restoration criteria for explicit Keyword recovery', async () => {
    const user = userEvent.setup();
    const scope = { layers: [
      { client_id: 'first', text_expression: 'Python', structured_filters: { salary_min: 0 } },
      { client_id: 'second', text_expression: 'SQL', structured_filters: {} },
    ] };
    const raw = JSON.stringify({ version: 1, scope, retrieval_mode: 'hybrid' }); sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, raw);
    api.fetchCapabilities.mockResolvedValue({ search: { semantic: { available: false }, hybrid: { available: false } } });
    const original = globalThis.fetch;
    globalThis.fetch = vi.fn((input, options) => {
      if (new URL(String(input), 'http://localhost').pathname === '/api/jobs/search' && JSON.parse(options.body).retrieval_mode === 'hybrid') {
        return Promise.resolve({ ok: false, status: 503, json: async () => ({ detail: 'Combined search is unavailable' }) });
      }
      return original(input, options);
    });
    render(<JobBrowser />);
    expect(await screen.findByRole('alert', { name: 'Job results read' })).toHaveTextContent('Combined search is unavailable');
    expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(raw);
    expect(screen.getByRole('region', { name: 'Restored search draft' })).toHaveTextContent('Layer 2: Text: SQL');
    expect(screen.getByRole('region', { name: 'Restored search draft' })).toHaveTextContent('Salary minimum: 0');
    expect(screen.getByRole('button', { name: 'New search', exact: true })).toBeDisabled();
    await user.selectOptions(screen.getByLabelText('Search mode', { exact: true }), 'lexical');
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(1));
    const recovered = JSON.parse(jobSearchCalls().at(-1)[1].body);
    expect(recovered.retrieval_mode).toBe('lexical'); expect(recovered.scope.layers.map(layer => layer.client_id)).toEqual(['first', 'second']);
    expect(recovered.scope.layers[0].structured_filters.salary_min).toBe('0');
    expect(screen.queryByRole('alert', { name: 'Job results read' })).not.toBeInTheDocument();
    expect(JSON.parse(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).retrieval_mode).toBe('lexical');
  });

  it('retries captured restored mode while preserving later complete draft edits and persisting only the accepted mode', async () => {
    const user = userEvent.setup();
    const scope = { layers: [
      { client_id: 'first', text_expression: 'Python', structured_filters: { salary_min: 0 } },
      { client_id: 'second', text_expression: 'SQL', structured_filters: {} },
    ] };
    sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, JSON.stringify({ version: 1, scope, retrieval_mode: 'hybrid' }));
    const original = globalThis.fetch; let failed = false;
    globalThis.fetch = vi.fn((input, options) => {
      if (new URL(String(input), 'http://localhost').pathname === '/api/jobs/search' && !failed) {
        failed = true; return Promise.resolve({ ok: false, status: 503, json: async () => ({ detail: 'Read unavailable' }) });
      }
      return original(input, options);
    });
    render(<JobBrowser />); await screen.findByRole('alert', { name: 'Job results read' });
    const input = screen.getByRole('textbox', { name: 'Search Job Description', exact: true });
    await user.clear(input); await user.type(input, 'Rust'); await user.selectOptions(screen.getByLabelText('Search mode', { exact: true }), 'semantic');
    await user.click(screen.getByRole('button', { name: 'Retry job results', exact: true }));
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(1));
    const retried = JSON.parse(jobSearchCalls().at(-1)[1].body);
    expect(retried.retrieval_mode).toBe('hybrid'); expect(retried.scope.layers.map(layer => layer.text_expression)).toEqual(['Python', 'SQL']);
    expect(input).toHaveValue('Rust'); expect(screen.getByLabelText('Search mode', { exact: true })).toHaveValue('semantic');
    expect(screen.getByRole('region', { name: 'Restored search draft' })).toHaveTextContent('Layer 2: Text: SQL');
    expect(JSON.parse(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).retrieval_mode).toBe('hybrid');
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(2));
    expect(JSON.parse(jobSearchCalls().at(-1)[1].body).scope.layers.map(layer => layer.text_expression)).toEqual(['Rust', 'SQL']);
  });

  it.each([true, false])('retains named draft/source/state through local retry with owned=%s focus', async owned => {
    const user = userEvent.setup(); saveJobBrowserSearch(localStorage, { name: 'Retained', scope: { layers: [] }, retrievalMode: 'lexical' });
    const raw = localStorage.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY), get = localStorage.getItem; let blocked = true;
    vi.spyOn(localStorage, 'getItem').mockImplementation(function (key) {
      if (key === JOB_BROWSER_SAVED_SEARCHES_KEY && blocked) throw Error('Private getter');
      return get.call(this, key);
    });
    render(<JobBrowser />); await waitFor(() => expect(facetSearchCalls()).toHaveLength(1));
    await user.click(screen.getByText('Saved searches', { exact: true }));
    expect(screen.getByText('Unavailable', { exact: true })).toBeInTheDocument();
    expect(screen.queryByText('No named searches saved yet.')).not.toBeInTheDocument();
    const input = screen.getByRole('textbox', { name: 'Search Job Description', exact: true });
    await user.type(input, 'Later Rust'); await user.type(screen.getByLabelText('Search name', { exact: true }), 'Later name');
    await user.click(screen.getByRole('radio', { name: 'New search draft', exact: true }));
    const reads = jobSearchCalls().length, session = sessionStorage.getItem(JOB_BROWSER_SESSION_KEY), hash = location.hash;
    const retry = screen.getByRole('button', { name: 'Retry saved searches', exact: true });
    retry.focus(); await user.keyboard('{Enter}'); expect(retry).toHaveFocus();
    blocked = false;
    if (owned) { retry.focus(); await user.keyboard(' '); } else { input.focus(); fireEvent.click(retry); }
    expect(owned ? screen.getByLabelText('Search name', { exact: true }) : input).toHaveFocus();
    expect(screen.getByText('1 named locally')).toBeInTheDocument();
    expect(screen.getByLabelText('Search name', { exact: true })).toHaveValue('Later name');
    expect(screen.getByRole('radio', { name: 'New search draft', exact: true })).toBeChecked(); expect(input).toHaveValue('Later Rust');
    expect(jobSearchCalls()).toHaveLength(reads); expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(session); expect(location.hash).toBe(hash);
    expect(localStorage.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY)).toBe(raw);
  });

  it.each(['duplicate', 'limit'])('acknowledges a newly readable named collection despite %s rejection', async kind => {
    const user = userEvent.setup(); const count = kind === 'limit' ? 10 : 1;
    for (let index = 0; index < count; index++) saveJobBrowserSearch(localStorage, { name: `Name ${index}`, scope: { layers: [] }, retrievalMode: 'lexical' });
    const raw = localStorage.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY), get = localStorage.getItem; let blocked = true;
    vi.spyOn(localStorage, 'getItem').mockImplementation(function (key) {
      if (key === JOB_BROWSER_SAVED_SEARCHES_KEY && blocked) throw Error('Private getter');
      return get.call(this, key);
    });
    render(<JobBrowser />); await waitFor(() => expect(facetSearchCalls()).toHaveLength(1));
    await user.click(screen.getByText('Saved searches', { exact: true })); expect(screen.getByText('Unavailable', { exact: true })).toBeInTheDocument();
    blocked = false; const reads = jobSearchCalls().length;
    await user.type(screen.getByLabelText('Search name', { exact: true }), kind === 'duplicate' ? 'NAME 0' : 'Another');
    await user.click(screen.getByRole('button', { name: 'Save named search', exact: true }));
    expect(screen.getByRole('alert', { name: 'Saved searches', exact: true })).toHaveTextContent(kind === 'duplicate' ? 'already uses this name' : '10 saved searches');
    expect(screen.getByText(`${count} named locally`)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Restore Name / })).toHaveLength(count);
    expect(screen.queryByRole('status', { name: 'Saved searches', exact: true })).not.toBeInTheDocument();
    expect(localStorage.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY)).toBe(raw); expect(jobSearchCalls()).toHaveLength(reads);
  });

  it.each([0, 1])('keeps %s acknowledged named entries and submitted name after local save failure', async count => {
    const user = userEvent.setup();
    if (count) saveJobBrowserSearch(localStorage, { name: 'Retained', scope: { layers: [] }, retrievalMode: 'lexical' });
    const raw = localStorage.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY), set = localStorage.setItem;
    render(<JobBrowser />); await waitFor(() => expect(facetSearchCalls()).toHaveLength(1));
    vi.spyOn(localStorage, 'setItem').mockImplementation(function (key, value) {
      if (key === JOB_BROWSER_SAVED_SEARCHES_KEY) throw Error('Private quota');
      return set.call(this, key, value);
    });
    await user.click(screen.getByText('Saved searches', { exact: true }));
    await user.type(screen.getByLabelText('Search name', { exact: true }), 'Unacknowledged name');
    await user.click(screen.getByRole('button', { name: 'Save named search', exact: true }));
    expect(screen.getByText(count ? '1 previously loaded' : 'Unavailable', { exact: true })).toBeInTheDocument();
    expect(screen.getByLabelText('Search name', { exact: true })).toHaveValue('Unacknowledged name');
    expect(localStorage.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY)).toBe(raw);
    expect(screen.queryByRole('button', { name: /Restore Unacknowledged name/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Saved searches', exact: true })).not.toBeInTheDocument();
  });

  it('retains the acknowledged named list through a subsequent failed local read retry', async () => {
    const user = userEvent.setup(); saveJobBrowserSearch(localStorage, { name: 'Retained', scope: { layers: [] }, retrievalMode: 'lexical' });
    render(<JobBrowser />); await waitFor(() => expect(facetSearchCalls()).toHaveLength(1));
    await user.click(screen.getByText('Saved searches', { exact: true }));
    const set = localStorage.setItem; vi.spyOn(localStorage, 'setItem').mockImplementation(function (key, value) {
      if (key === JOB_BROWSER_SAVED_SEARCHES_KEY) throw Error('Private quota'); return set.call(this, key, value);
    });
    await user.type(screen.getByLabelText('Search name', { exact: true }), 'Later name');
    await user.click(screen.getByRole('button', { name: 'Save named search', exact: true }));
    const get = localStorage.getItem; vi.spyOn(localStorage, 'getItem').mockImplementation(function (key) {
      if (key === JOB_BROWSER_SAVED_SEARCHES_KEY) throw Error('Private getter'); return get.call(this, key);
    });
    const retry = screen.getByRole('button', { name: 'Retry saved searches', exact: true }); retry.focus(); await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: /Restore Retained/ })).toBeInTheDocument(); expect(screen.getByText('1 previously loaded')).toBeInTheDocument();
    expect(retry).toHaveFocus(); expect(screen.getByLabelText('Search name', { exact: true })).toHaveValue('Later name');
  });

  it('keeps a known named count after a duplicate-name validation error', async () => {
    const user = userEvent.setup(); saveJobBrowserSearch(localStorage, { name: 'Retained', scope: { layers: [] }, retrievalMode: 'lexical' });
    render(<JobBrowser />); await waitFor(() => expect(facetSearchCalls()).toHaveLength(1)); await user.click(screen.getByText('Saved searches', { exact: true }));
    await user.type(screen.getByLabelText('Search name', { exact: true }), 'RETAINED'); await user.click(screen.getByRole('button', { name: 'Save named search', exact: true }));
    expect(screen.getByText('1 named locally')).toBeInTheDocument(); expect(screen.getByRole('alert', { name: 'Saved searches' })).toHaveTextContent('already uses this name');
  });

  it('saves complete applied versus draft criteria and restores a named search without applying it or changing export scope', async () => {
    const user = userEvent.setup(); render(<JobBrowser />);
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(1));
    const input = screen.getByRole('textbox', { name: 'Search Job Description', exact: true });
    await user.type(input, 'Python'); await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(2));
    await user.type(input, 'SQL'); await user.click(screen.getByRole('button', { name: 'Narrow current results', exact: true }));
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(3));
    const applied = JSON.parse(jobSearchCalls().at(-1)[1].body).scope;
    await user.type(input, 'later draft'); await user.selectOptions(screen.getByLabelText('Search mode', { exact: true }), 'hybrid');
    await user.click(screen.getByText('Saved searches', { exact: true }));
    await user.type(screen.getByLabelText('Search name', { exact: true }), 'Applied Python SQL');
    await user.click(screen.getByRole('button', { name: 'Save named search', exact: true }));
    let entries = JSON.parse(localStorage.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY)).entries;
    expect(entries[0].scope).toEqual(applied); expect(entries[0].retrieval_mode).toBe('lexical');
    await user.click(screen.getByRole('radio', { name: 'New search draft', exact: true }));
    await user.type(screen.getByLabelText('Search name', { exact: true }), 'Unapplied Combined');
    await user.click(screen.getByRole('button', { name: 'Save named search', exact: true }));
    entries = JSON.parse(localStorage.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY)).entries;
    expect(entries[0].scope.layers.map(layer => layer.text_expression)).toEqual(['later draft']);
    expect(entries[0].retrieval_mode).toBe('hybrid');
    const count = jobSearchCalls().length, session = sessionStorage.getItem(JOB_BROWSER_SESSION_KEY), hash = location.hash;
    await user.click(screen.getByRole('button', { name: /Restore Applied Python SQL/ }));
    expect(input).toHaveValue('Python'); expect(screen.getByRole('region', { name: 'Restored search draft' })).toHaveTextContent('Layer 2: Text: SQL');
    expect(jobSearchCalls()).toHaveLength(count); expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(session); expect(location.hash).toBe(hash);
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(count + 1));
    expect(JSON.parse(jobSearchCalls().at(-1)[1].body).scope).toEqual(applied);
    expect(JSON.parse(localStorage.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY)).entries).toHaveLength(2);
  });

  it('saves the complete edited-layer draft and retains saved names through write/delete failure and reload', async () => {
    const user = userEvent.setup();
    sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, JSON.stringify({ version: 1, scope: { layers: [
      { client_id: 'one', text_expression: 'Python', structured_filters: { salary_min: 0 } },
      { client_id: 'two', text_expression: 'SQL', structured_filters: {} },
    ] } }));
    const view = render(<JobBrowser />); await waitFor(() => expect(facetSearchCalls()).toHaveLength(1));
    await user.click(within(screen.getByRole('group', { name: 'Layer 2', exact: true })).getByRole('button', { name: 'Edit layer' }));
    const input = screen.getByRole('textbox', { name: 'Search Job Description', exact: true }); await user.clear(input); await user.type(input, 'Rust');
    await user.click(screen.getByText('Saved searches', { exact: true }));
    await user.click(screen.getByRole('radio', { name: 'Layer changes draft', exact: true }));
    await user.type(screen.getByLabelText('Search name', { exact: true }), 'Edited scope');
    const store = window.localStorage;
    const prototype = typeof Object.getPrototypeOf(store).setItem === 'function' ? Object.getPrototypeOf(store) : store;
    const original = store.setItem;
    let blocked = true;
    vi.spyOn(prototype, 'setItem').mockImplementation(function (key, value) {
      if (key === JOB_BROWSER_SAVED_SEARCHES_KEY && blocked) throw Error('quota');
      return original.call(this, key, value);
    });
    await user.click(screen.getByRole('button', { name: 'Save named search', exact: true }));
    expect(screen.getByRole('alert', { name: 'Saved searches' })).toHaveTextContent('could not be accessed');
    expect(screen.getByLabelText('Search name', { exact: true })).toHaveValue('Edited scope');
    expect(screen.queryByRole('status', { name: 'Saved searches' })).not.toBeInTheDocument();
    blocked = false; await user.click(screen.getByRole('button', { name: 'Save named search', exact: true }));
    const saved = JSON.parse(localStorage.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY)).entries[0];
    expect(saved.scope.layers.map(layer => [layer.client_id, layer.text_expression])).toEqual([['one', 'Python'], ['two', 'Rust']]);
    expect(saved.scope.layers[0].structured_filters.salary_min).toBe('0');
    const before = jobSearchCalls().length;
    blocked = true; await user.click(screen.getByRole('button', { name: 'Remove saved search Edited scope' }));
    expect(screen.getByRole('button', { name: /Restore Edited scope/ })).toBeInTheDocument(); expect(jobSearchCalls()).toHaveLength(before);
    view.unmount(); blocked = false; render(<JobBrowser />);
    await user.click(screen.getByText('Saved searches', { exact: true }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Restore Edited scope/ })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Remove saved search Edited scope' }));
    expect(screen.getByLabelText('Search name', { exact: true })).toHaveFocus();
    expect(JSON.parse(localStorage.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY)).entries).toEqual([]);
  });

  it('preserves incompatible stored entries and recovers them locally while searches and unavailable-mode feedback remain independent', async () => {
    const user = userEvent.setup();
    saveJobBrowserSearch(window.localStorage, { name: 'Earlier Meaning', retrievalMode: 'semantic', scope: { layers: [
      { client_id: 'historical', text_expression: 'Python', structured_filters: { salary_min: 0, source_classification_ids: ['jobsdb:retained-code'] } },
    ] } });
    const valid = localStorage.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY);
    const unsupported = JSON.stringify({ ...JSON.parse(valid), version: 99 });
    localStorage.setItem(JOB_BROWSER_SAVED_SEARCHES_KEY, unsupported);
    api.fetchCapabilities.mockResolvedValue({ search: { semantic: { available: false }, hybrid: { available: false } } });
    render(<JobBrowser />); await waitFor(() => expect(facetSearchCalls()).toHaveLength(1));
    await user.click(screen.getByText('Saved searches', { exact: true }));
    expect(screen.getByRole('alert', { name: 'Saved searches' })).toHaveTextContent('unsupported format');
    await user.type(screen.getByLabelText('Search name', { exact: true }), 'New name');
    await user.click(screen.getByRole('button', { name: 'Save named search', exact: true }));
    expect(localStorage.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY)).toBe(unsupported);
    const input = screen.getByRole('textbox', { name: 'Search Job Description', exact: true });
    await user.type(input, 'SQL'); await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(2));
    const count = jobSearchCalls().length, session = sessionStorage.getItem(JOB_BROWSER_SESSION_KEY);
    localStorage.setItem(JOB_BROWSER_SAVED_SEARCHES_KEY, valid);
    await user.click(screen.getByRole('button', { name: 'Retry saved searches', exact: true }));
    await user.click(screen.getByRole('button', { name: /Restore Earlier Meaning/ }));
    expect(input).toHaveValue('Python');
    expect(screen.getByRole('region', { name: 'Restored search draft' })).toHaveTextContent('Salary minimum: 0');
    expect(screen.getByRole('region', { name: 'Restored search draft' })).toHaveTextContent('jobsdb:retained-code');
    expect(screen.getByLabelText('Search mode', { exact: true })).toHaveValue('semantic');
    expect(screen.getByRole('button', { name: 'New search', exact: true })).toBeDisabled();
    expect(jobSearchCalls()).toHaveLength(count); expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(session);
    expect(screen.queryByRole('alert', { name: 'Saved searches' })).not.toBeInTheDocument();
  });

  it.each(['setItem', 'removeItem', 'getItem', 'getter'])(
    'completes explicit layer transitions and export when session %s fails', async failure => {
      const user = userEvent.setup();
      const session = window.sessionStorage;
      let storageFailures = 0;
      if (failure === 'getter') {
        vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
          storageFailures += 1;
          throw new Error('Unavailable');
        });
      } else {
        const prototype = Object.getPrototypeOf(session);
        const original = prototype[failure];
        vi.spyOn(prototype, failure).mockImplementation(function (...args) {
          if (this === session) {
            storageFailures += 1;
            throw new Error('Session storage unavailable');
          }
          return original.apply(this, args);
        });
      }
      const originalFetch = globalThis.fetch.getMockImplementation();
      globalThis.fetch.mockImplementation((url, options) => {
        if (new URL(String(url), 'http://localhost').pathname === '/api/jobs/search/export') {
          return Promise.resolve(new Response('title\nPlatform Engineer\n', {
            headers: { 'Content-Type': 'text/csv', 'X-Export-Row-Count': '1' },
          }));
        }
        return originalFetch(url, options);
      });
      const download = mockDownloads();
      render(<JobBrowser />);
      await screen.findByRole('article', { name: 'Platform Engineer at Fixture Company' });
      await waitFor(() => expect(facetSearchCalls()).toHaveLength(1));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      const input = screen.getByPlaceholderText('Search Job Description...');
      const submit = async (text, button) => {
        await user.clear(input);
        await user.type(input, text);
        await user.click(screen.getByRole('button', { name: button, exact: true }));
        await waitFor(() => expect(input).toHaveValue(''));
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      };
      await submit('Python', 'New search');
      await submit('engineer', 'Narrow current results');
      expect(screen.getAllByRole('group', { name: /^Layer / })).toHaveLength(2);
      await user.click(within(screen.getByRole('group', { name: 'Layer 1' })).getByRole('button', { name: 'Edit layer' }));
      await submit('Rust', 'Apply layer changes');
      expect(screen.getByRole('status', { name: 'Search draft' })).not.toHaveTextContent('Editing');
      await waitFor(() => expect(facetSearchCalls()).toHaveLength(4));
      const applied = JSON.parse(jobSearchCalls().at(-1)[1].body).scope;
      expect(applied.layers.map(layer => [layer.client_id, layer.text_expression])).toEqual([
        ['root', 'Rust'], ['refine-1', 'engineer'],
      ]);
      await user.type(input, 'Unapplied draft');
      await user.click(screen.getByRole('button', { name: /^Export \d+ results$/ }));
      await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
      expect(JSON.parse(fetchCallsFor('/api/jobs/search/export')[0][1].body).scope).toEqual(applied);
      expect(input).toHaveValue('Unapplied draft');
      await user.click(within(screen.getByRole('group', { name: 'Layer 2' })).getByRole('button', { name: 'Remove layer' }));
      await waitFor(() => expect(screen.getAllByRole('group', { name: /^Layer / })).toHaveLength(1));
      await waitFor(() => expect(facetSearchCalls()).toHaveLength(5));
      await user.click(screen.getByRole('button', { name: 'Clear all layers' }));
      await waitFor(() => expect(screen.queryByRole('group', { name: /^Layer / })).not.toBeInTheDocument());
      await waitFor(() => expect(facetSearchCalls()).toHaveLength(6));
      expect(input).toHaveValue('');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(jobSearchCalls()).toHaveLength(6);
      expect(JSON.parse(jobSearchCalls().at(-1)[1].body).scope).toEqual({ layers: [] });
      expect(JSON.parse(window.localStorage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY)).entries[0].scope).toEqual({ layers: [] });
      expect(storageFailures).toBeGreaterThan(0);
    },
  );

  it('shows actual structured zero salary and preserves genuine posting units on cards', async () => {
    api.apiFetchJson.mockImplementation(async url => String(url).includes('/filters') ? productFixture.job_filters
      : jobSearchPayload({ jobs: [
        { ...productFixture.job_search.jobs[0], id: 'manual-pay', title: 'Manual salary role',
          salary_range: null, salary_min: 0, salary_max: 10000, salary_currency: 'USD' },
        { ...productFixture.job_search.jobs[0], id: 'source-pay', title: 'Source salary role',
          salary_range: 'HK$40,000–60,000 per month' },
      ] }));
    render(<JobBrowser />);
    expect(await screen.findByText('Salary: USD 0–10,000')).toBeInTheDocument();
    expect(screen.getByText('Salary: HK$40,000–60,000 per month')).toBeInTheDocument();
  });

  it('keeps filters discoverable, keyboard operable and draft-only when collapsed', async () => {
    const user = userEvent.setup();
    render(<JobBrowser />);
    const toggle = screen.getByRole('button', { name: 'Filters', exact: true });
    await screen.findByRole('article', { name: 'Platform Engineer at Fixture Company' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('combobox', { name: 'Source', exact: true })).not.toBeInTheDocument();
    const reads = jobSearchCalls().length;
    toggle.focus();
    await user.keyboard('{Enter}');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await user.selectOptions(screen.getByLabelText('Source'), 'manual');
    await user.type(screen.getByPlaceholderText('Search Job Description...'), 'Python');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(jobSearchCalls()).toHaveLength(reads);
    await user.click(toggle);
    expect(screen.getByLabelText('Source')).toHaveValue('manual');
    await user.click(screen.getByRole('button', { name: 'Reset filters', exact: true }));
    expect(screen.getByPlaceholderText('Search Job Description...')).toHaveValue('Python');
    expect(screen.getByLabelText('Source')).toHaveValue('');
    expect(jobSearchCalls()).toHaveLength(reads);
  });

  it('counts complete hidden-filter reset changes until explicit application', async () => {
    const user = userEvent.setup();
    const scope = { layers: [{ client_id: 'complete-root', text_expression: 'Python',
      structured_filters: { location: 'Hong Kong', salary_min: 0, salary_max: 0 } }] };
    sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, JSON.stringify({ version: 1, scope, retrieval_mode: 'lexical' }));
    renderWithFilters(<JobBrowser />);
    await screen.findByRole('article', { name: 'Platform Engineer at Fixture Company' });
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(1));
    const session = sessionStorage.getItem(JOB_BROWSER_SESSION_KEY);
    const reads = jobSearchCalls().length, facets = facetSearchCalls().length, hash = location.hash;
    const status = screen.getByRole('status', { name: 'Search draft' });
    const edit = () => within(screen.getByRole('group', { name: 'Layer 1', exact: true })).getByRole('button', { name: 'Edit layer', exact: true });
    await user.click(edit());
    expect(status).toHaveTextContent('No unapplied changes');
    await user.click(screen.getByRole('button', { name: 'Reset filters', exact: true }));
    expect(status).toHaveTextContent('2 unapplied changes');
    expect(screen.getByText('2 pending changes', { exact: true })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Search Job Description...')).toHaveValue('Python');
    await user.click(screen.getByRole('button', { name: 'Filters', exact: true }));
    expect(status).toHaveTextContent('2 unapplied changes');
    await user.click(screen.getByRole('button', { name: 'Filters', exact: true }));
    expect(screen.getByText('2 pending changes', { exact: true })).toBeInTheDocument();
    expect(jobSearchCalls()).toHaveLength(reads); expect(facetSearchCalls()).toHaveLength(facets);
    expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(session); expect(location.hash).toBe(hash);
    await user.click(screen.getByRole('button', { name: 'Discard draft', exact: true }));
    expect(status).toHaveTextContent('No unapplied changes');
    expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(session); expect(jobSearchCalls()).toHaveLength(reads);
    await user.click(edit());
    await user.click(screen.getByRole('button', { name: 'Reset filters', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Apply layer changes', exact: true }));
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(reads + 1));
    const applied = JSON.parse(jobSearchCalls().at(-1)[1].body).scope;
    expect(applied.layers).toHaveLength(1);
    expect(applied.layers[0]).toMatchObject({ client_id: 'complete-root', text_expression: 'Python',
      structured_filters: { location: '', salary_min: '', salary_max: '' } });
    await waitFor(() => expect(status).toHaveTextContent('No unapplied changes'));
    expect(JSON.parse(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).scope).toEqual(applied);
  });

    it('keeps the five-year experience preset unapplied until an explicit search', async () => {
    const user = userEvent.setup();
    render(<JobBrowser />);
    await screen.findByRole('article', { name: 'Platform Engineer at Fixture Company' });

    const toggle = screen.getByRole('button', { name: 'Filters', exact: true });
    await user.click(toggle);
    const initialSearchCount = jobSearchCalls().length;
    const originalSession = window.sessionStorage.getItem(JOB_BROWSER_SESSION_KEY);
    const preset = screen.getByRole('button', { name: 'At least 5 years', exact: true });

    await user.click(preset);

    expect(screen.getByLabelText('Job experience from')).toHaveValue(5);
    expect(screen.getByLabelText('Job experience to')).toHaveValue(null);
    expect(preset).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('status', { name: 'Search draft' })).toHaveTextContent('1 unapplied change');
    expect(jobSearchCalls()).toHaveLength(initialSearchCount);
    expect(window.sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(originalSession);

    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(initialSearchCount + 1));
    const request = JSON.parse(jobSearchCalls().at(-1)[1].body);
    expect(request.scope.layers[0].structured_filters).toMatchObject({
      experience_years_from: '5',
      experience_years_to: '',
    });
        expect(screen.getByRole('group', { name: 'Layer 1' })).toHaveTextContent('Experience: 5+ years');
    });

    it('retains acknowledged history after a failed local save while accepting successful Job results', async () => {
        const user = userEvent.setup();
        const raw = JSON.stringify({ version: 1, entries: [{ scope: { layers: [] }, retrieval_mode: 'lexical', submitted_at: '2026-10-10T00:00:00Z' }] });
        localStorage.setItem(JOB_BROWSER_SEARCH_HISTORY_KEY, raw);
        render(<JobBrowser />); await screen.findByRole('article', { name: 'Platform Engineer at Fixture Company' });
        const set = localStorage.setItem;
        vi.spyOn(localStorage, 'setItem').mockImplementation(function (key, value) {
            if (this === localStorage && key === JOB_BROWSER_SEARCH_HISTORY_KEY) throw new Error('Private quota');
            return set.call(this, key, value);
        });
        await user.type(screen.getByRole('textbox', { name: 'Search Job Description', exact: true }), 'Python');
        await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
        await waitFor(() => expect(facetSearchCalls()).toHaveLength(2));
        expect(JSON.parse(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).scope.layers[0].text_expression).toBe('Python');
        expect(localStorage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY)).toBe(raw);
        await user.click(screen.getByText('Recent searches', { exact: true }));
        expect(screen.getByRole('alert', { name: 'Recent search history', exact: true })).toHaveTextContent('could not be saved');
        expect(screen.getByText('1 previously loaded')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Keyword search.*All jobs/ })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Keyword search.*Text: Python/ })).not.toBeInTheDocument();
        const reads = jobSearchCalls().length; const session = sessionStorage.getItem(JOB_BROWSER_SESSION_KEY);
        await user.type(screen.getByRole('textbox', { name: 'Search Job Description', exact: true }), 'Later Rust');
        await user.click(screen.getByRole('button', { name: 'Retry recent searches', exact: true }));
        expect(jobSearchCalls()).toHaveLength(reads); expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(session);
        expect(localStorage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY)).toBe(raw);
        expect(screen.getByRole('textbox', { name: 'Search Job Description', exact: true })).toHaveValue('Later Rust');
        expect(screen.queryByRole('alert', { name: 'Recent search history', exact: true })).not.toBeInTheDocument();
    });

    it.each(['getItem', 'removeItem'])('retains loaded history on %s failure and clears only after acknowledged removal', async operation => {
        const user = userEvent.setup();
        const raw = JSON.stringify({ version: 1, entries: [{ scope: { layers: [] }, retrieval_mode: 'lexical', submitted_at: '2026-10-10T00:00:00Z' }] });
        localStorage.setItem(JOB_BROWSER_SEARCH_HISTORY_KEY, raw);
        render(<JobBrowser />); await screen.findByRole('article', { name: 'Platform Engineer at Fixture Company' });
        await user.click(screen.getByText('Recent searches', { exact: true }));
        const remove = localStorage.removeItem;
        const blocker = vi.spyOn(localStorage, 'removeItem').mockImplementation(function (key) {
            if (this === localStorage && key === JOB_BROWSER_SEARCH_HISTORY_KEY) throw new Error('Private clear');
            return remove.call(this, key);
        });
        const session = sessionStorage.getItem(JOB_BROWSER_SESSION_KEY), hash = location.hash, reads = jobSearchCalls().length;
        const clear = screen.getByRole('button', { name: 'Clear history', exact: true });
        clear.focus(); await user.keyboard('{Enter}');
        expect(screen.getByRole('alert', { name: 'Recent search history', exact: true })).toHaveTextContent('could not be cleared');
        expect(screen.getByText('1 previously loaded')).toBeInTheDocument(); expect(clear).toHaveFocus();
        if (operation === 'getItem') {
            const get = localStorage.getItem;
            const readBlocker = vi.spyOn(localStorage, 'getItem').mockImplementation(function (key) {
                if (this === localStorage && key === JOB_BROWSER_SEARCH_HISTORY_KEY) throw new Error('Private read');
                return get.call(this, key);
            });
            await user.click(screen.getByRole('button', { name: 'Retry recent searches', exact: true }));
            expect(screen.getByText('1 previously loaded')).toBeInTheDocument();
            expect(screen.getByRole('button', { name: 'Retry recent searches', exact: true })).toHaveFocus();
            readBlocker.mockRestore();
        }
        expect(localStorage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY)).toBe(raw); blocker.mockRestore();
        clear.focus(); await user.keyboard(' ');
        expect(localStorage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY)).toBeNull();
        expect(screen.getByText('Recent searches', { exact: true }).closest('summary')).toHaveFocus();
        expect(screen.getByRole('status', { name: 'Recent search history', exact: true })).toHaveTextContent('cleared');
        expect(jobSearchCalls()).toHaveLength(reads); expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(session); expect(location.hash).toBe(hash);
    });

    it.each([true, false])('preserves owned=%s focus when a history read retry removes its control', async ownsFocus => {
        const user = userEvent.setup(); localStorage.setItem(JOB_BROWSER_SEARCH_HISTORY_KEY, '{invalid');
        render(<JobBrowser />); await screen.findByRole('article', { name: 'Platform Engineer at Fixture Company' });
        await user.click(screen.getByText('Recent searches', { exact: true }));
        expect(screen.getByText('Unavailable', { exact: true })).toBeInTheDocument();
        const retry = screen.getByRole('button', { name: 'Retry recent searches', exact: true });
        const input = screen.getByRole('textbox', { name: 'Search Job Description', exact: true });
        await user.type(input, 'Later Rust'); const calls = jobSearchCalls().length;
        localStorage.removeItem(JOB_BROWSER_SEARCH_HISTORY_KEY);
        if (ownsFocus) { retry.focus(); await user.keyboard('{Enter}'); } else { input.focus(); fireEvent.click(retry); }
        expect(ownsFocus ? screen.getByText('Recent searches', { exact: true }).closest('summary') : input).toHaveFocus();
        expect(screen.getByText('No submitted searches yet.')).toBeInTheDocument(); expect(input).toHaveValue('Later Rust');
        expect(jobSearchCalls()).toHaveLength(calls);
    });

    it('does not move another control’s focus when history clears successfully', async () => {
        const user = userEvent.setup();
        localStorage.setItem(JOB_BROWSER_SEARCH_HISTORY_KEY, JSON.stringify({ version: 1, entries: [{ scope: { layers: [] }, retrieval_mode: 'lexical', submitted_at: '2026-10-10T00:00:00Z' }] }));
        render(<JobBrowser />); await screen.findByRole('article', { name: 'Platform Engineer at Fixture Company' });
        await user.click(screen.getByText('Recent searches', { exact: true }));
        const input = screen.getByRole('textbox', { name: 'Search Job Description', exact: true }); input.focus();
        fireEvent.click(screen.getByRole('button', { name: 'Clear history', exact: true }));
        expect(input).toHaveFocus(); expect(localStorage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY)).toBeNull();
    });

    it('records successful submitted searches and restores them as drafts without reading', async () => {
        const user = userEvent.setup();
        render(<JobBrowser />);
        await screen.findByRole('article', { name: 'Platform Engineer at Fixture Company' });

        const input = screen.getByPlaceholderText('Search Job Description...');
        await user.type(input, 'Python');
        await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
        await waitFor(() => expect(jobSearchCalls()).toHaveLength(2));

        const stored = JSON.parse(window.localStorage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY));
        expect(stored.version).toBe(1);
        expect(stored.entries[0]).toMatchObject({
            retrieval_mode: 'lexical',
            scope: expect.objectContaining({
                layers: [expect.objectContaining({ text_expression: 'Python' })],
            }),
        });

        await user.click(screen.getByText('Recent searches', { exact: true }));
        const reads = jobSearchCalls().length;
        const sessionScope = window.sessionStorage.getItem(JOB_BROWSER_SESSION_KEY);
        await user.click(screen.getByRole('button', { name: /Keyword search.*Text: Python/ }));

        expect(jobSearchCalls()).toHaveLength(reads);
        expect(input).toHaveValue('Python');
        expect(screen.getByLabelText('Search mode')).toHaveValue('lexical');
        expect(screen.getByRole('status', { name: 'Search draft' })).toHaveTextContent('restored as a draft');
        expect(window.sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(sessionScope);
    });

    it('does not record a failed submitted search and clears history without changing results', async () => {
        const user = userEvent.setup();
        render(<JobBrowser />);
        await screen.findByRole('article', { name: 'Platform Engineer at Fixture Company' });
        const baseFetch = globalThis.fetch.getMockImplementation();
        let failNextSearch = true;
        globalThis.fetch.mockImplementation((input, options) => {
            const path = new URL(String(input), 'http://localhost').pathname;
            if (path === '/api/jobs/search' && failNextSearch) {
                failNextSearch = false;
                return Promise.resolve({ ok: false, status: 503, json: async () => ({ detail: 'Search unavailable' }) });
            }
            return baseFetch(input, options);
        });

        await user.type(screen.getByPlaceholderText('Search Job Description...'), 'Transient');
        await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
        expect(await screen.findByRole('alert')).toHaveTextContent('Search unavailable');
        expect(window.localStorage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY)).toBeNull();

        globalThis.fetch.mockImplementation(baseFetch);
        await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
        await waitFor(() => expect(jobSearchCalls()).toHaveLength(3));
        await user.click(screen.getByText('Recent searches', { exact: true }));
        expect(screen.getByRole('button', { name: /Keyword search.*Text: Transient/ })).toBeInTheDocument();
        const retainedTitle = screen.getByRole('article', { name: 'Platform Engineer at Fixture Company' });
        await user.click(screen.getByRole('button', { name: 'Clear history', exact: true }));
        expect(window.localStorage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY)).toBeNull();
        expect(retainedTitle).toBeInTheDocument();
        expect(screen.getByText('No submitted searches yet.')).toBeInTheDocument();
    });

    it.each(['text', 'mode', 'filter', 'date', 'reset'])(
      'preserves every restored history layer when editing %s', async action => {
        const user = userEvent.setup();
        const historyScope = { layers: [
          { client_id: 'saved-root', text_expression: 'Python', structured_filters: { source_site: 'jobsdb' } },
          { client_id: 'saved-refine', text_expression: 'engineer', structured_filters: { salary_min: 0, location: 'Hong Kong' } },
        ] };
        window.localStorage.setItem(JOB_BROWSER_SEARCH_HISTORY_KEY, JSON.stringify({ version: 1, entries: [{
          scope: historyScope, retrieval_mode: 'lexical', submitted_at: '2026-10-09T00:00:00.000Z',
        }] }));
        render(<JobBrowser />);
        await screen.findByRole('article', { name: 'Platform Engineer at Fixture Company' });
        await user.click(screen.getByText('Recent searches', { exact: true }));
        const reads = jobSearchCalls().length;
        const session = window.sessionStorage.getItem(JOB_BROWSER_SESSION_KEY);
        await user.click(screen.getByRole('button', { name: /Keyword search.*Text: Python.*Text: engineer/ }));
        const preview = screen.getByRole('region', { name: 'Restored search draft' });
        expect(preview).toHaveTextContent('Layer 2');
        expect(preview).toHaveTextContent('Location: Hong Kong');
        expect(preview).toHaveTextContent('Salary minimum: 0');
        const input = screen.getByPlaceholderText('Search Job Description...');
        if (action === 'text') { await user.clear(input); await user.type(input, 'Rust'); }
        if (action === 'mode') await user.selectOptions(screen.getByLabelText('Search mode'), 'semantic');
        if (action === 'filter') await user.selectOptions(screen.getByLabelText('Source'), 'manual');
        if (action === 'date') await user.click(screen.getByRole('button', { name: 'Last 7 days', exact: true }));
        if (action === 'reset') await user.click(screen.getByRole('button', { name: 'Reset filters', exact: true }));
        expect(jobSearchCalls()).toHaveLength(reads);
        expect(window.sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(session);
        expect(screen.getByRole('region', { name: 'Restored search draft' })).toHaveTextContent('Text: engineer');
        expect(screen.getByRole('button', { name: 'Narrow current results', exact: true })).toBeDisabled();
        await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
        await waitFor(() => expect(input).toHaveValue(''));
        const request = JSON.parse(jobSearchCalls().at(-1)[1].body);
        expect(request.scope.layers).toHaveLength(2);
        expect(request.scope.layers.map(layer => layer.client_id)).toEqual(['saved-root', 'saved-refine']);
        expect(request.scope.layers[1]).toMatchObject({
          ...historyScope.layers[1], structured_filters: { salary_min: '0', location: 'Hong Kong' },
        });
        expect(request.retrieval_mode).toBe(action === 'mode' ? 'semantic' : 'lexical');
        expect(request.scope.layers[0].text_expression).toBe(action === 'text' ? 'Rust' : 'Python');
        expect(screen.queryByRole('region', { name: 'Restored search draft' })).not.toBeInTheDocument();
      },
    );

    it.each(['history', 'named', 'failed session'])('repairs invalid later ranges in a %s draft without losing other layers', async origin => {
      const user = userEvent.setup();
      const scope = { layers: [
        { client_id: 'saved-root', text_expression: 'Python', structured_filters: { source_site: 'jobsdb', salary_min: 0 } },
        { client_id: 'saved-date', text_expression: 'engineer', structured_filters: { posted_date_to: '10000-01-01' } },
        { client_id: 'saved-experience', text_expression: 'contract', structured_filters: { experience_years_from: '5', experience_years_to: '3' } },
      ] };
      if (origin === 'history') localStorage.setItem(JOB_BROWSER_SEARCH_HISTORY_KEY, JSON.stringify({ version: 1, entries: [{ scope, retrieval_mode: 'lexical', submitted_at: '2026-10-10T00:00:00Z' }] }));
      if (origin === 'named') saveJobBrowserSearch(localStorage, { name: 'Repair layers', scope, retrievalMode: 'lexical' });
      if (origin === 'failed session') {
        sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, JSON.stringify({ version: 1, scope, retrieval_mode: 'lexical' }));
        const original = globalThis.fetch.getMockImplementation(); let fail = true;
        globalThis.fetch.mockImplementation((url, options) => {
          if (new URL(String(url), 'http://localhost').pathname === '/api/jobs/search' && fail) {
            fail = false; return Promise.resolve(new Response(JSON.stringify({ detail: 'Saved search unavailable' }), { status: 503 }));
          }
          return original(url, options);
        });
      }
      render(<JobBrowser />);
      if (origin === 'failed session') await screen.findByRole('alert', { name: 'Job results read' });
      else {
        await screen.findAllByRole('article');
        await user.click(screen.getByText(origin === 'named' ? 'Saved searches' : 'Recent searches', { exact: true }));
        await user.click(screen.getByRole('button', { name: origin === 'named' ? /^Restore Repair layers/ : /Keyword search.*Text: Python.*Text: engineer/ }));
      }
      const calls = jobSearchCalls().length;
      const session = sessionStorage.getItem(JOB_BROWSER_SESSION_KEY);
      const input = screen.getByRole('textbox', { name: 'Search Job Description' });
      expect(screen.getByRole('button', { name: 'New search', exact: true })).toBeDisabled();
      expect(screen.getByRole('alert', { name: 'Restored layer 2 validation' })).toHaveTextContent('Posting dates must be valid');
      expect(screen.getByRole('alert', { name: 'Restored layer 3 validation' })).toHaveTextContent('Experience from must be on or before');
      fireEvent.keyDown(input, { key: 'Enter' });
      await user.click(screen.getByRole('button', { name: 'Edit restored layer 2', exact: true }));
      expect(input).toHaveValue('engineer'); expect(input).toHaveFocus();
      expect(screen.getByRole('status', { name: 'Search draft' })).toHaveTextContent('Editing restored layer 2');
      expect(screen.getByLabelText('Date To')).toHaveAttribute('aria-invalid', 'true');
      await user.clear(screen.getByLabelText('Date To')); await user.type(screen.getByLabelText('Date To'), '9999-12-31');
      expect(screen.getByRole('button', { name: 'New search', exact: true })).toBeDisabled();
      await user.click(screen.getByRole('button', { name: 'Edit restored layer 3', exact: true }));
      await user.clear(screen.getByLabelText('Job experience from')); await user.type(screen.getByLabelText('Job experience from'), '0');
      await user.click(screen.getByRole('button', { name: 'Edit restored layer 1', exact: true }));
      await user.clear(input); await user.type(input, 'Rust');
      await user.click(screen.getByRole('button', { name: 'Edit restored layer 2', exact: true }));
      expect(screen.getByLabelText('Date To')).toHaveValue('9999-12-31');
      expect(screen.getByRole('region', { name: 'Restored search draft' })).toHaveTextContent('Text: Rust');
      expect(screen.getByRole('region', { name: 'Restored search draft' })).toHaveTextContent('Salary minimum: 0');
      expect(jobSearchCalls()).toHaveLength(calls); expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(session);
      await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
      await waitFor(() => expect(screen.queryByRole('region', { name: 'Restored search draft' })).not.toBeInTheDocument());
      expect(input).toHaveValue('');
      const result = JSON.parse(jobSearchCalls().at(-1)[1].body).scope;
      expect(result.layers.map(layer => layer.client_id)).toEqual(scope.layers.map(layer => layer.client_id));
      expect(result.layers[0]).toMatchObject({ text_expression: 'Rust', structured_filters: { salary_min: '0', source_site: 'jobsdb' } });
      expect(result.layers[1].structured_filters.posted_date_to).toBe('9999-12-31');
      expect(result.layers[2].structured_filters).toMatchObject({ experience_years_from: '0', experience_years_to: '3' });
    });

    it.each(['other criteria', 'equal-content base'])('retains a later restored %s through exact retry after returning to the submitted editor', async change => {
      const user = userEvent.setup();
      const scope = { layers: [
        { client_id: 'first', text_expression: 'Python', structured_filters: { salary_min: 0 } },
        { client_id: 'second', text_expression: 'engineer', structured_filters: {} },
        { client_id: 'third', text_expression: 'contract', structured_filters: {} },
      ] };
      saveJobBrowserSearch(localStorage, { name: 'Later layer edits', scope, retrievalMode: 'lexical' });
      render(<JobBrowser />); await screen.findAllByRole('article');
      await user.click(screen.getByText('Saved searches', { exact: true }));
      await user.click(screen.getByRole('button', { name: /^Restore Later layer edits/ }));
      const original = globalThis.fetch.getMockImplementation(); let fail = true;
      globalThis.fetch.mockImplementation((url, options) => {
        const pathname = new URL(String(url), 'http://localhost').pathname;
        if (pathname === '/api/jobs/search' && fail) {
          fail = false; return Promise.resolve(new Response(JSON.stringify({ detail: 'Controlled restored read failure' }), { status: 503 }));
        }
        if (pathname === '/api/jobs/search/export') return Promise.resolve(new Response('job_id\naccepted\n'));
        return original(url, options);
      });
      await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
      await screen.findByRole('alert', { name: 'Job results read' });
      const submitted = JSON.parse(jobSearchCalls().at(-1)[1].body).scope;
      const input = screen.getByRole('textbox', { name: 'Search Job Description' });
      await user.click(screen.getByRole('button', { name: 'Edit restored layer 3', exact: true }));
      await user.clear(input); await user.type(input, 'later criteria');
      if (change === 'equal-content base') { await user.clear(input); await user.type(input, 'contract'); }
      await user.click(screen.getByRole('button', { name: 'Edit restored layer 1', exact: true }));
      expect(input).toHaveValue('Python');
      await user.click(screen.getByRole('button', { name: 'Retry job results', exact: true }));
      await waitFor(() => expect(screen.queryByRole('alert', { name: 'Job results read' })).not.toBeInTheDocument());
      expect(JSON.parse(jobSearchCalls().at(-1)[1].body).scope).toEqual(submitted);
      expect(input).toHaveValue('Python');
      expect(screen.getByRole('region', { name: 'Restored search draft' })).toHaveTextContent(change === 'other criteria' ? 'Text: later criteria' : 'Text: contract');
      expect(JSON.parse(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).scope.layers.map(layer => layer.text_expression)).toEqual(['Python', 'engineer', 'contract']);
      mockDownloads(); await user.click(screen.getByRole('button', { name: /^Export \d+ results$/ }));
      await screen.findByRole('status', { name: 'CSV export' });
      expect(JSON.parse(fetchCallsFor('/api/jobs/search/export').at(-1)[1].body).scope).toEqual(submitted);
      await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
      await waitFor(() => expect(screen.queryByRole('region', { name: 'Restored search draft' })).not.toBeInTheDocument());
      expect(JSON.parse(jobSearchCalls().at(-1)[1].body).scope.layers[2].text_expression).toBe(change === 'other criteria' ? 'later criteria' : 'contract');
    });

    it.each(['text', 'mode'])('keeps later restored %s edits through an exact retry and exports only accepted criteria', async edit => {
      const user = userEvent.setup();
      window.localStorage.setItem(JOB_BROWSER_SEARCH_HISTORY_KEY, JSON.stringify({ version: 1, entries: [{
        scope: { layers: [
          { client_id: 'root', text_expression: 'Python', structured_filters: {} },
          { client_id: 'refine-1', text_expression: 'engineer', structured_filters: {} },
        ] }, retrieval_mode: 'lexical', submitted_at: '2026-10-09T00:00:00.000Z',
      }] }));
      render(<JobBrowser />);
      await screen.findByRole('article', { name: 'Platform Engineer at Fixture Company' });
      await user.click(screen.getByText('Recent searches', { exact: true }));
      await user.click(screen.getByRole('button', { name: /Keyword search.*Text: Python.*Text: engineer/ }));
      const input = screen.getByPlaceholderText('Search Job Description...');
      await user.clear(input); await user.type(input, 'posting');
      const baseFetch = globalThis.fetch.getMockImplementation();
      let failNext = true;
      globalThis.fetch.mockImplementation((url, options) => {
        const path = new URL(String(url), 'http://localhost').pathname;
        if (path === '/api/jobs/search' && failNext) {
          failNext = false;
          return Promise.resolve(new Response(JSON.stringify({ detail: 'History read unavailable' }), {
            status: 503, headers: { 'Content-Type': 'application/json', 'X-Request-ID': 'req-history-scope' },
          }));
        }
        if (path === '/api/jobs/search/export') return Promise.resolve(new Response('job_id\naccepted\n'));
        return baseFetch(url, options);
      });
      await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
      await screen.findByRole('alert', { name: 'Job results read' });
      const submitted = JSON.parse(jobSearchCalls().at(-1)[1].body).scope;
      const laterText = edit === 'text' ? 'Rust' : 'posting';
      if (edit === 'text') { await user.clear(input); await user.type(input, laterText); }
      else await user.selectOptions(screen.getByLabelText('Search mode'), 'semantic');
      await user.click(screen.getByRole('button', { name: 'Retry job results', exact: true }));
      await waitFor(() => expect(screen.queryByRole('alert', { name: 'Job results read' })).not.toBeInTheDocument());
      expect(JSON.parse(jobSearchCalls().at(-1)[1].body).scope).toEqual(submitted);
      expect(input).toHaveValue(laterText);
      const preview = screen.getByRole('region', { name: 'Restored search draft' });
      expect(preview).toHaveTextContent(`Text: ${laterText}`); expect(preview).toHaveTextContent('Text: engineer');
      mockDownloads();
      await user.click(screen.getByRole('button', { name: /^Export \d+ results$/ }));
      await screen.findByRole('status', { name: 'CSV export' });
      expect(JSON.parse(fetchCallsFor('/api/jobs/search/export')[0][1].body).scope).toEqual(submitted);
      await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
      await waitFor(() => expect(input).toHaveValue(''));
      const laterRequest = JSON.parse(jobSearchCalls().at(-1)[1].body);
      expect(laterRequest.scope.layers.map(layer => layer.text_expression)).toEqual([laterText, 'engineer']);
      expect(laterRequest.retrieval_mode).toBe(edit === 'mode' ? 'semantic' : 'lexical');
    });

    it.each(['discard', 'new criteria'])('restores an empty history scope with %s recovery', async action => {
      const user = userEvent.setup();
      window.localStorage.setItem(JOB_BROWSER_SEARCH_HISTORY_KEY, JSON.stringify({ version: 1, entries: [{
        scope: { layers: [] }, retrieval_mode: 'lexical', submitted_at: '2026-10-09T00:00:00.000Z',
      }] }));
      render(<JobBrowser />);
      await screen.findByRole('article', { name: 'Platform Engineer at Fixture Company' });
      await user.click(screen.getByText('Recent searches', { exact: true }));
      const reads = jobSearchCalls().length;
      await user.click(screen.getByRole('button', { name: /Keyword search.*All jobs/ }));
      expect(screen.getByRole('region', { name: 'Restored search draft' })).toHaveTextContent('All jobs');
      const input = screen.getByPlaceholderText('Search Job Description...');
      if (action === 'discard') {
        await user.click(screen.getByRole('button', { name: 'Discard draft', exact: true }));
        expect(input).toHaveFocus(); expect(jobSearchCalls()).toHaveLength(reads);
      } else {
        await user.type(input, 'Python');
        await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
        await waitFor(() => expect(input).toHaveValue(''));
        expect(JSON.parse(jobSearchCalls().at(-1)[1].body).scope.layers.map(layer => layer.text_expression)).toEqual(['Python']);
      }
      expect(screen.queryByRole('region', { name: 'Restored search draft' })).not.toBeInTheDocument();
    });

    it('restores all layers from a recent search only when the user explicitly submits it', async () => {
        const user = userEvent.setup();
        window.localStorage.setItem(JOB_BROWSER_SEARCH_HISTORY_KEY, JSON.stringify({
            version: 1,
            entries: [{
                scope: {
                    layers: [
                        { client_id: 'root', text_expression: 'Python', structured_filters: {} },
                        { client_id: 'refine-1', text_expression: 'Remote', structured_filters: {} },
                    ],
                },
                retrieval_mode: 'lexical',
                submitted_at: '2026-10-09T00:00:00.000Z',
            }],
        }));
        render(<JobBrowser />);
        await screen.findByRole('article', { name: 'Platform Engineer at Fixture Company' });
        await user.click(screen.getByText('Recent searches', { exact: true }));
        const reads = jobSearchCalls().length;
        await user.click(screen.getByRole('button', { name: /Keyword search.*Text: Python.*Text: Remote/ }));
        expect(jobSearchCalls()).toHaveLength(reads);
        expect(screen.getByPlaceholderText('Search Job Description...')).toHaveValue('Python');

        await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
        await waitFor(() => expect(jobSearchCalls()).toHaveLength(reads + 1));
        const request = JSON.parse(jobSearchCalls().at(-1)[1].body);
        expect(request.scope.layers).toHaveLength(2);
        expect(request.scope.layers.map((layer) => layer.text_expression)).toEqual(['Python', 'Remote']);
    });

  it('reports and discards a mode-only draft without changing results or export mode', async () => {
    const user = userEvent.setup();
    render(<JobBrowser />);
    await screen.findByRole('article', { name: 'Platform Engineer at Fixture Company' });
    await user.selectOptions(screen.getByLabelText('Search mode'), 'semantic');
    expect(screen.getByRole('status', { name: 'Search draft' })).toHaveTextContent('1 unapplied change');
    expect(screen.getByText('Keyword search')).toBeInTheDocument();
    expect(screen.getByText(/Export uses current results/)).toBeInTheDocument();
    const reads = jobSearchCalls().length;
    await user.click(screen.getByRole('button', { name: 'Discard draft', exact: true }));
    expect(screen.getByLabelText('Search mode')).toHaveValue('lexical');
    expect(screen.getByRole('status', { name: 'Search draft' })).toHaveTextContent('No unapplied changes');
    expect(jobSearchCalls()).toHaveLength(reads);
  });

  it('opens and focuses the editor for a layer and keeps validation visible when filters close', async () => {
    const user = userEvent.setup();
    render(<JobBrowser />);
    await screen.findByRole('article', { name: 'Platform Engineer at Fixture Company' });
    const input = screen.getByPlaceholderText('Search Job Description...');
    await user.type(input, 'Python');
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await screen.findByRole('region', { name: 'Applied layers' });
    await user.click(screen.getByRole('button', { name: 'Edit layer', exact: true }));
    expect(input).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Filters', exact: true })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/Enter applies changes to layer 1/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Job experience from'), '5');
    await user.type(screen.getByLabelText('Job experience to'), '2');
    await user.click(screen.getByRole('button', { name: 'Filters', exact: true }));
    expect(screen.getByRole('alert')).toHaveTextContent('Experience from must be on or before experience to.');
    expect(screen.getByRole('button', { name: 'Apply layer changes', exact: true })).toBeDisabled();
  });

  it('recovers facet counts while filters are closed without resubmitting Jobs or the draft mode', async () => {
    const user = userEvent.setup();
    const baseFetch = globalThis.fetch.getMockImplementation();
    let reads = 0;
    globalThis.fetch.mockImplementation((input, options) => {
      if (String(input).endsWith('/jobs/search/facets') && ++reads === 1) {
        return Promise.resolve({ ok: false, status: 503, json: async () => ({ detail: 'Counts unavailable' }) });
      }
      return baseFetch(input, options);
    });
    render(<JobBrowser />);
    await screen.findByRole('article', { name: 'Platform Engineer at Fixture Company' });
    expect(await screen.findByRole('alert')).toHaveTextContent('Counts unavailable');
    expect(screen.getByRole('button', { name: 'Filters', exact: true })).toHaveAttribute('aria-expanded', 'false');
    await user.selectOptions(screen.getByLabelText('Search mode'), 'semantic');
    const searches = jobSearchCalls().length;
    await user.click(screen.getByRole('button', { name: 'Retry filter counts' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(jobSearchCalls()).toHaveLength(searches);
    expect(JSON.parse(facetSearchCalls().at(-1)[1].body).retrieval_mode).toBe('lexical');
    await user.click(screen.getByRole('button', { name: 'Filters', exact: true }));
    expect(screen.getByLabelText('Source')).toBeEnabled();
  });

  it.each(['facets', 'availability'].flatMap(kind => ['success', 'failure'].flatMap(outcome => [true, false].map(owned => [kind, outcome, owned]))))('independent retry focus: %s %s respects owned=%s and editable drafts', async (kind, outcome, owned) => {
    const scope = { layers: [{ client_id: 'independent-root', text_expression: 'Python', structured_filters: {} }] };
    sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, JSON.stringify({ version: 1, retrieval_mode: 'hybrid', scope }));
    const baseFetch = globalThis.fetch.getMockImplementation();
    if (kind === 'availability') api.fetchCapabilities.mockRejectedValueOnce(new Error('Availability offline'));
    else {
      let initial = true;
      globalThis.fetch.mockImplementation((url, init) => {
        if (String(url).endsWith('/jobs/search/facets') && initial) { initial = false; return Promise.reject(new Error('Counts offline')); }
        return baseFetch(url, init);
      });
    }
    const user = userEvent.setup(); render(<JobBrowser />);
    const label = kind === 'availability' ? 'Retry search availability' : 'Retry filter counts';
    const retry = await screen.findByRole('button', { name: label, exact: true });
    await screen.findByRole('article', { name: 'Platform Engineer at Fixture Company' });
    const stored = sessionStorage.getItem(JOB_BROWSER_SESSION_KEY), hash = location.hash;
    const rows = screen.getAllByRole('article').map(element => element.getAttribute('aria-label'));
    const input = screen.getByRole('textbox', { name: 'Search Job Description', exact: true });
    await user.type(input, 'Later independent draft'); await user.selectOptions(screen.getByLabelText('Search mode'), 'lexical');
    const jobs = jobSearchCalls().length, facets = facetSearchCalls().length, capabilities = api.fetchCapabilities.mock.calls.length;
    const original = facetSearchCalls().at(-1)[1].body, pending = createDeferredSearchResponse();
    if (kind === 'availability') api.fetchCapabilities.mockImplementationOnce(() => pending.promise.then(response => response.json()));
    else globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search/facets') ? pending.promise : baseFetch(url, init));
    const filters = screen.getByRole('button', { name: 'Filters', exact: true });
    if (owned) await user.click(retry); else { filters.focus(); fireEvent.click(retry); }
    expect(owned ? input : filters).toHaveFocus(); expect(input).not.toHaveAttribute('readonly');
    expect(jobSearchCalls()).toHaveLength(jobs);
    expect(facetSearchCalls()).toHaveLength(facets + Number(kind === 'facets'));
    expect(api.fetchCapabilities).toHaveBeenCalledTimes(capabilities + Number(kind === 'availability'));
    if (kind === 'facets') expect(facetSearchCalls().at(-1)[1].body).toBe(original);
    if (owned) await user.type(input, ' edited'); else fireEvent.change(input, { target: { value: 'Later independent draft edited' } });
    await act(async () => outcome === 'failure' ? pending.reject(new Error('Independent retry offline'))
      : pending.resolve(kind === 'facets' ? searchFacets() : { search: { semantic: { available: true }, hybrid: { available: true } } }));
    expect(owned ? input : filters).toHaveFocus(); expect(input).toHaveValue('Later independent draft edited');
    expect(screen.getByLabelText('Search mode')).toHaveValue('lexical');
    expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(stored); expect(location.hash).toBe(hash);
    expect(jobSearchCalls()).toHaveLength(jobs);
    expect(screen.getAllByRole('article').map(element => element.getAttribute('aria-label'))).toEqual(rows);
    expect(Boolean(screen.queryByRole('button', { name: label, exact: true }))).toBe(outcome === 'failure');
  });

  it.each(['facets', 'availability'])('independent retry focus: one %s read for duplicate same-tick activations', async kind => {
    const baseFetch = globalThis.fetch.getMockImplementation();
    if (kind === 'availability') api.fetchCapabilities.mockRejectedValueOnce(new Error('Availability offline'));
    else {
      let initial = true;
      globalThis.fetch.mockImplementation((url, init) => {
        if (String(url).endsWith('/jobs/search/facets') && initial) { initial = false; return Promise.reject(new Error('Counts offline')); }
        return baseFetch(url, init);
      });
    }
    render(<JobBrowser />);
    const label = kind === 'availability' ? 'Retry search availability' : 'Retry filter counts';
    const retry = await screen.findByRole('button', { name: label, exact: true }), pending = createDeferredSearchResponse();
    const facets = facetSearchCalls().length, capabilities = api.fetchCapabilities.mock.calls.length;
    if (kind === 'availability') api.fetchCapabilities.mockImplementation(() => pending.promise.then(response => response.json()));
    else globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search/facets') ? pending.promise : baseFetch(url, init));
    try {
      act(() => { retry.click(); retry.click(); });
      expect(facetSearchCalls()).toHaveLength(facets + Number(kind === 'facets'));
      expect(api.fetchCapabilities).toHaveBeenCalledTimes(capabilities + Number(kind === 'availability'));
    } finally {
      await act(async () => pending.resolve(kind === 'facets' ? searchFacets() : { search: { semantic: { available: true }, hybrid: { available: true } } }));
    }
  });

  it('independent retry focus: a same-tick result request owns the next facet refresh', async () => {
    let initial = true;
    const baseFetch = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((url, init) => {
      if (String(url).endsWith('/jobs/search/facets') && initial) { initial = false; return Promise.reject(new Error('Counts offline')); }
      return baseFetch(url, init);
    });
    const user = userEvent.setup(); render(<JobBrowser />);
    const retry = await screen.findByRole('button', { name: 'Retry filter counts', exact: true });
    await user.type(screen.getByRole('textbox', { name: 'Search Job Description', exact: true }), 'Later Python');
    const pending = createDeferredSearchResponse(), facets = facetSearchCalls().length;
    globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search') ? pending.promise : baseFetch(url, init));
    try {
      act(() => { screen.getByRole('button', { name: 'New search', exact: true }).click(); retry.click(); });
      expect(facetSearchCalls()).toHaveLength(facets);
    } finally {
      const submitted = JSON.parse(jobSearchCalls().at(-1)[1].body);
      await act(async () => pending.resolve(jobSearchPayload({ applied_scope: submitted.scope })));
    }
    expect(facetSearchCalls()).toHaveLength(facets + 1);
    expect(JSON.parse(facetSearchCalls().at(-1)[1].body).scope.layers[0].text_expression).toBe('Later Python');
  });

  it('uses progressively loaded search facets for governed selectors', async () => {
    const user = userEvent.setup();
    renderWithFilters(<JobBrowser />);

    const employmentTypes = await screen.findByRole('button', {
      name: 'Employment Type, 0 selected',
    });
    await waitFor(() => expect(employmentTypes).toBeEnabled());
    await user.click(employmentTypes);
    expect(screen.getByRole('checkbox', {
      name: 'Full-time (2 jobs)',
    })).toBeInTheDocument();
    await user.click(screen.getByRole('button', {
      name: 'Source Classification Paths, 0 selected',
    }));
    expect(screen.getByRole('checkbox', {
      name: 'JobsDB · Information Technology (3 jobs)',
    })).toBeInTheDocument();
    expect(screen.queryByText('Legacy Software evidence')).not.toBeInTheDocument();
    expect(api.apiFetchJson).not.toHaveBeenCalledWith(expect.stringContaining('/jobs/filters'), expect.anything());
  });

  it('renders governed Employment Types without legacy fallback', async () => {
    renderWithFilters(<JobBrowser />);

    const assignedCard = await screen.findByRole('article', {
      name: 'Platform Engineer at Fixture Company',
    });
    expect(within(assignedCard).getByText('Full-time')).toBeInTheDocument();
    expect(within(assignedCard).getByText('Permanent')).toBeInTheDocument();
    expect(within(assignedCard).queryByText('Legacy Contract')).not.toBeInTheDocument();
    expect(
      within(assignedCard).queryByText('Legacy / AI / Category'),
    ).not.toBeInTheDocument();

    const unassignedCard = screen.getByRole('article', {
      name: 'Evidence Analyst at Review Company',
    });
    expect(
      within(unassignedCard).getByText('Employment Type: Unknown'),
    ).toBeInTheDocument();

    const unavailableCard = screen.getByRole('article', {
      name: 'Operations Coordinator at Legacy Company',
    });
    expect(
      within(unavailableCard).queryByText('Legacy Operations Taxonomy'),
    ).not.toBeInTheDocument();
  });

  it('renders the compact experience label from the original search-card bounds', async () => {
    globalThis.fetch = vi.fn((input, options) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === '/api/jobs/search/facets') {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(searchFacets()) });
      }
      const request = JSON.parse(options.body);
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(jobSearchPayload({
          applied_scope: request.scope,
          jobs: [{
            ...productFixture.job_search.jobs[0],
            experience_level: 'mid_level',
            experience_min_years: 1,
            experience_max_years: 5,
          }],
          total: 1,
          total_pages: 1,
        })),
      });
    });

    renderWithFilters(<JobBrowser />);

    const card = await screen.findByRole('article', {
      name: 'Platform Engineer at Fixture Company',
    });
    expect(within(card).getByText('Experience: 1+')).toBeInTheDocument();
    expect(within(card).queryByText(/1–5/)).not.toBeInTheDocument();
  });

  it('opens job details only through the keyboard-operable View control', async () => {
    const user = userEvent.setup();
    renderWithFilters(<JobBrowser />);

    const card = await screen.findByRole('article', {
      name: 'Platform Engineer at Fixture Company',
    });
    await user.click(card);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const viewButton = within(card).getByRole('button', {
      name: 'View Platform Engineer at Fixture Company',
    });
    viewButton.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it.each(['removed', 'replaced', 'loading'])('restores usable Browser focus after a saved edit leaves its original card %s', async (destination) => {
    const user = userEvent.setup();
    const first = productFixture.job_search.jobs[0];
    const detail = { ...productFixture.job_detail, id: first.id, title: first.title,
      origin: 'manual_entry', manual_editable: true };
    const baseFetch = globalThis.fetch.getMockImplementation();
    let saved = false;
    const refresh = createDeferredSearchResponse();
    globalThis.fetch.mockImplementation((input, init) => {
      const path = new URL(String(input), 'http://localhost').pathname;
      if (path === `/api/jobs/${first.id}`) return Promise.resolve({ ok: true, json: async () => detail });
      if (path === `/api/jobs/${first.id}/similar`) return Promise.resolve({ ok: true, json: async () => ({ source_job_id: first.id, result_source: 'similarity', recommendations: [] }) });
      if (path === `/api/jobs/manual/${first.id}`) {
        saved = true;
        return Promise.resolve({ ok: true, json: async () => ({ ...detail, title: 'Updated Manual Role' }) });
      }
      if (path === '/api/jobs/search' && saved) {
        if (destination === 'loading') return refresh.promise;
        return Promise.resolve({ ok: true, json: async () => jobSearchPayload({
          jobs: destination === 'replaced' ? [{ ...first, title: 'Updated Manual Role' }] : [],
          total: destination === 'replaced' ? 1 : 0,
          total_pages: destination === 'replaced' ? 1 : 0,
        }) });
      }
      return baseFetch(input, init);
    });
    renderWithFilters(<JobBrowser />);
    await user.click(await screen.findByRole('button', { name: `View ${first.title} at ${first.company_name}` }));
    await user.click(await screen.findByRole('button', { name: 'Edit Manual Job' }));
    await user.click(screen.getByRole('button', { name: 'Save Job' }));
    await screen.findByRole('dialog', { name: 'Updated Manual Role' });
    if (destination === 'removed') await screen.findByRole('heading', { name: 'No Jobs Found' });
    else if (destination === 'replaced') await screen.findByRole('button', { name: `View Updated Manual Role at ${first.company_name}` });
    else expect(screen.getByText('Querying jobs…')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    if (destination === 'removed') expect(screen.getByPlaceholderText('Search Job Description...')).toHaveFocus();
    else if (destination === 'replaced') expect(screen.getByRole('button', { name: `View Updated Manual Role at ${first.company_name}` })).toHaveFocus();
    else {
      expect(screen.getByRole('button', { name: `View ${first.title} at ${first.company_name}` })).toHaveFocus();
      await act(async () => refresh.resolve(jobSearchPayload({ jobs: [], total: 0, total_pages: 0 })));
      expect(screen.getByRole('heading', { name: 'Job Browser' })).toHaveFocus();
    }
  });

  it('preserves applied paging, mode, draft and export while navigating Related Jobs', async () => {
    const user = userEvent.setup();
    const first = productFixture.job_search.jobs[0];
    const download = mockDownloads();
    const baseFetch = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((input, init) => {
      const path = new URL(String(input), 'http://localhost').pathname;
      if (path === '/api/jobs/search') {
        const request = JSON.parse(init.body);
        return Promise.resolve({ ok: true, json: async () => jobSearchPayload({
          applied_scope: request.scope, total: 30, total_pages: 2,
        }) });
      }
      if (path === `/api/jobs/${first.id}`) return Promise.resolve({ ok: true, json: async () => ({ ...productFixture.job_detail, id: first.id, title: first.title }) });
      if (path === `/api/jobs/${first.id}/similar`) return Promise.resolve({ ok: true, json: async () => ({ source_job_id: first.id, result_source: 'ai_ranked', recommendations: [{ id: 'peer', title: 'Related Peer', company_name: 'Peer Company', reason: 'Saved reason' }] }) });
      if (path === '/api/jobs/peer') return Promise.resolve({ ok: true, json: async () => ({ ...productFixture.job_detail, id: 'peer', title: 'Related Peer' }) });
      if (path === '/api/jobs/peer/similar') return Promise.resolve({ ok: true, json: async () => ({ source_job_id: 'peer', result_source: 'similarity', recommendations: [] }) });
      if (path === '/api/jobs/search/export') return Promise.resolve({ ok: true, blob: async () => new Blob(['current applied scope']) });
      return baseFetch(input, init);
    });
    const relatedView = renderWithFilters(<JobBrowser />);
    const search = screen.getByPlaceholderText('Search Job Description...');
    await waitFor(() => expect(search).toBeEnabled());
    await user.type(search, 'Applied Python');
    await user.selectOptions(screen.getByLabelText('Search mode'), 'semantic');
    await user.click(screen.getByRole('button', { name: 'New search' }));
    await screen.findByText('Meaning search');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText('2 / 2');
    await user.clear(search);
    await user.type(search, 'Unsubmitted Kubernetes');
    await user.selectOptions(screen.getByLabelText('Search mode'), 'hybrid');
    const searches = jobSearchCalls().length;
    const facets = facetSearchCalls().length;
    const applied = JSON.parse(jobSearchCalls().at(-1)[1].body);
    const hash = window.location.hash;
    const opener = screen.getByRole('button', { name: `View ${first.title} at ${first.company_name}` });
    await user.click(opener);
    await user.click(await screen.findByRole('button', { name: 'View details for Related Peer at Peer Company' }));
    await screen.findByRole('dialog', { name: 'Related Peer' });
    await user.click(screen.getByRole('button', { name: `Back to ${first.title}` }));
    await screen.findByRole('dialog', { name: first.title });
    await user.keyboard('{Escape}');
    expect(opener).toHaveFocus();
    expect(search).toHaveValue('Unsubmitted Kubernetes');
    expect(screen.getByLabelText('Search mode')).toHaveValue('hybrid');
    expect(screen.getByText('Meaning search')).toBeInTheDocument();
    expect(screen.getByText('2 / 2')).toBeInTheDocument();
    expect(window.location.hash).toBe(hash);
    expect(jobSearchCalls()).toHaveLength(searches);
    expect(facetSearchCalls()).toHaveLength(facets);
    await user.click(screen.getByRole('button', { name: 'Export 30 results' }));
    await waitFor(() => expect(download).toHaveBeenCalled());
    expect(JSON.parse(fetchCallsFor('/api/jobs/search/export')[0][1].body)).toEqual({
      scope: applied.scope, retrieval_mode: 'semantic',
    });
    relatedView.unmount();
  });

  it('submits governed multi-value filters through the Job Browser scope', async () => {
    const user = userEvent.setup();

    renderWithFilters(<JobBrowser />);

    const employmentTypes = await screen.findByRole('button', {
      name: 'Employment Type, 0 selected',
    });
    await waitFor(() => expect(employmentTypes).toBeEnabled());
    await user.click(employmentTypes);
    await user.click(screen.getByRole('checkbox', { name: 'Full-time (2 jobs)' }));
    await user.click(screen.getByRole('checkbox', { name: 'Permanent (2 jobs)' }));
    await user.click(screen.getByRole('button', {
      name: 'Source Classification Paths, 0 selected',
    }));
    await user.click(screen.getByRole('checkbox', {
      name: 'JobsDB · Information Technology (3 jobs)',
    }));
    await user.click(screen.getByRole('button', { name: 'New search' }));

    await waitFor(() => expect(jobSearchCalls()).toHaveLength(2));
    const submitted = JSON.parse(jobSearchCalls()[1][1].body);
    expect(submitted.scope.layers).toHaveLength(1);
    expect(submitted.scope.layers[0].structured_filters).toEqual(
      expect.objectContaining({
        employment_type_codes: ['full_time', 'permanent'],
        source_classification_ids: ['jobsdb:6281'],
        employment_type: '',
      }),
    );
  });

  it('hydrates exact Skill route filters and responds to in-place route changes', async () => {
    window.sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, JSON.stringify({
      version: 1,
      scope: {
        layers: [{
          client_id: 'restored',
          text_expression: 'should not win',
          structured_filters: {},
        }],
      },
    }));
    globalThis.fetch = vi.fn((input, options) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === '/api/jobs/search/facets') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(searchFacets()),
        });
      }
      const request = JSON.parse(options.body);
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({
          ...productFixture.job_search,
          applied_scope: request.scope,
          layer_summaries: request.scope.layers.map((layer) => ({
            client_id: layer.client_id,
            label: 'Structured filters only',
          })),
        }),
      });
    });

    const { rerender } = renderWithFilters(
      <JobBrowser routeHash="#jobs?skill_ids=python" />,
    );

    await waitFor(() => expect(jobSearchCalls()).toHaveLength(1));
    let request = JSON.parse(jobSearchCalls()[0][1].body);
    expect(request.scope.layers[0].structured_filters).toEqual(
      expect.objectContaining({
        skill_ids: ['python'],
      }),
    );
    expect(request.scope.layers[0].text_expression).toBe('');

    rerender(
      <JobBrowser routeHash="#jobs?skill_ids=docker" />,
    );

    await waitFor(() => expect(jobSearchCalls()).toHaveLength(2));
    request = JSON.parse(jobSearchCalls()[1][1].body);
    expect(request.scope.layers[0].structured_filters).toEqual(
      expect.objectContaining({
        skill_ids: ['docker'],
      }),
    );
  });

  it.each(['#jobs?source_site=jobsdb', '#jobs?skill_ids=python'])(
    'expires an internal route acknowledgement when %s is accepted first', async nextHash => {
      const user = userEvent.setup();
      mockSessionPageReads(request => {
        const filter = request.scope.layers[0]?.structured_filters;
        const title = filter?.source_site === 'manual' ? 'Manual route job'
          : filter?.skill_ids?.length ? 'Skill route job' : 'Other route job';
        return Promise.resolve({ ok: true, json: async () => ({
          ...searchPayloadWithTitle(title), applied_scope: request.scope,
        }) });
      });
      const view = renderWithFilters(<JobBrowser routeHash="#jobs" />);
      await screen.findByText('Other route job');
      const source = screen.getByLabelText('Source');
      await waitFor(() => expect(source).toBeEnabled());
      await user.selectOptions(source, 'manual');
      await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
      await screen.findByText('Manual route job');
      expect(location.hash).toBe('#jobs?source_site=manual');

      // Another navigation reaches App before its own canonical hash is
      // acknowledged. The old acknowledgement must not match a later Back.
      act(() => {
        history.replaceState(null, '', nextHash);
        view.rerender(<JobBrowser routeHash={nextHash} />);
      });
      await screen.findByText(nextHash.includes('skill_ids') ? 'Skill route job' : 'Other route job');
      expect(jobSearchCalls()).toHaveLength(3);
      act(() => {
        history.replaceState(null, '', '#jobs?source_site=manual');
        view.rerender(<JobBrowser routeHash="#jobs?source_site=manual" />);
      });
      await screen.findByText('Manual route job');
      expect(jobSearchCalls()).toHaveLength(4);
      const finalRead = JSON.parse(jobSearchCalls().at(-1)[1].body);
      expect(finalRead).toMatchObject({ page: 1, retrieval_mode: 'lexical' });
      expect(finalRead.scope.layers[0].structured_filters.source_site).toBe('manual');
      expect(JSON.parse(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).scope).toEqual(finalRead.scope);
      expect(JSON.parse(facetSearchCalls().at(-1)[1].body).scope).toEqual(finalRead.scope);
    },
  );

  it.each([false, true])('restores a bare history route without pushing its stored Source URL after retry=%s', async retry => {
    const scope = { layers: [{
      client_id: 'root', text_expression: '', structured_filters: { source_site: 'manual' },
    }] };
    sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, JSON.stringify({
      version: 1, scope, retrieval_mode: 'lexical', page: 2,
    }));
    let fail = retry;
    mockSessionPageReads(request => fail
      ? Promise.resolve({ ok: false, status: 503, json: async () => ({ detail: 'Route read unavailable' }) })
      : sessionPageResponse(request));
    render(<JobBrowser routeHash="#jobs" />);
    if (retry) {
      await screen.findByRole('alert', { name: 'Job results read' });
      fail = false;
      await userEvent.setup().click(screen.getByRole('button', { name: 'Retry job results', exact: true }));
    }
    await screen.findByText('Accepted page 2');
    expect(location.hash).toBe('#jobs');
    expect(JSON.parse(jobSearchCalls().at(-1)[1].body)).toMatchObject({
      page: 2, retrieval_mode: 'lexical',
      scope: { layers: [{ structured_filters: { source_site: 'manual' } }] },
    });
    expect(JSON.parse(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).page).toBe(2);
  });

  it('acknowledges its current internal route without another read or later draft reset', async () => {
    const user = userEvent.setup();
    const view = renderWithFilters(<JobBrowser routeHash="#jobs" />);
    const source = screen.getByLabelText('Source');
    await waitFor(() => expect(source).toBeEnabled());
    await user.selectOptions(source, 'manual');
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await waitFor(() => expect(location.hash).toBe('#jobs?source_site=manual'));
    await waitFor(() => expect(source).toBeEnabled());
    const draft = screen.getByRole('textbox', { name: 'Search Job Description', exact: true });
    await user.type(draft, 'Later unapplied review');
    const searches = jobSearchCalls().length, facets = facetSearchCalls().length;
    const saved = sessionStorage.getItem(JOB_BROWSER_SESSION_KEY);
    const recent = localStorage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY);
    view.rerender(<JobBrowser routeHash="#jobs?source_site=manual" />);
    await waitFor(() => expect(draft).toHaveValue('Later unapplied review'));
    expect(jobSearchCalls()).toHaveLength(searches);
    expect(facetSearchCalls()).toHaveLength(facets);
    expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(saved);
    expect(localStorage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY)).toBe(recent);
  });

  it('hydrates Manual source routes ahead of session and keeps source with Skills on route changes', async () => {
    window.sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, JSON.stringify({
      version: 1, scope: { layers: [{ client_id: 'old', text_expression: 'old draft', structured_filters: { source_site: 'jobsdb' } }] },
    }));
    const { rerender } = renderWithFilters(<JobBrowser routeHash="#jobs?source_site=manual" />);
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(1));
    expect(JSON.parse(jobSearchCalls()[0][1].body).scope.layers[0]).toMatchObject({
      text_expression: '', structured_filters: { source_site: 'manual', skill_ids: [] },
    });
    rerender(<JobBrowser routeHash="#jobs?skill_ids=python&source_site=manual" />);
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(2));
    expect(JSON.parse(jobSearchCalls()[1][1].body).scope.layers[0].structured_filters).toMatchObject({
      source_site: 'manual', skill_ids: ['python'],
    });
    expect(JSON.parse(window.sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).scope.layers[0].structured_filters.source_site).toBe('manual');
  });

  it('applies Manual Entry selection to search, hash, export and same-tab restoration', async () => {
    const user = userEvent.setup();
    const download = mockDownloads();
    const baseFetch = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((input, init) => String(input).includes('/search/export')
      ? Promise.resolve({ ok: true, blob: async () => new Blob(['Manual CSV']) }) : baseFetch(input, init));
    const { unmount } = renderWithFilters(<JobBrowser routeHash="#jobs" />);
    const source = screen.getByLabelText('Source');
    await waitFor(() => expect(source).toBeEnabled());
    await user.selectOptions(source, 'manual');
    await user.click(screen.getByRole('button', { name: 'New search' }));
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(2));
    const applied = JSON.parse(jobSearchCalls()[1][1].body);
    expect(applied.scope.layers[0].structured_filters.source_site).toBe('manual');
    expect(window.location.hash).toBe('#jobs?source_site=manual');
    await user.click(screen.getByRole('button', { name: 'Export 3 results' }));
    await waitFor(() => expect(download).toHaveBeenCalled());
    expect(JSON.parse(fetchCallsFor('/api/jobs/search/export')[0][1].body).scope).toEqual(applied.scope);
    unmount();
    const restoredView = renderWithFilters(<JobBrowser routeHash="#jobs" />);
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(3));
    expect(JSON.parse(jobSearchCalls()[2][1].body).scope).toEqual(applied.scope);
    restoredView.unmount();
  });

  it('restores the applied layered scope from the current tab at page one', async () => {
    window.sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, JSON.stringify({
      version: 1,
      scope: {
        layers: [
          {
            client_id: 'root',
            text_expression: 'platform',
            structured_filters: { skill_ids: ['python'] },
          },
          {
            client_id: 'refine-1',
            text_expression: '',
            structured_filters: { employment_type_codes: ['full_time'] },
          },
        ],
      },
    }));

    renderWithFilters(<JobBrowser routeHash="#jobs" />);

    await waitFor(() => expect(jobSearchCalls()).toHaveLength(1));
    await screen.findByRole('article', { name: 'Platform Engineer at Fixture Company' });
    const request = JSON.parse(jobSearchCalls()[0][1].body);
    expect(request.page).toBe(1);
    expect(request.include_facets).toBe(false);
    expect(request.scope.layers).toHaveLength(2);
    expect(request.scope.layers[0]).toEqual(expect.objectContaining({
      client_id: 'root',
      text_expression: 'platform',
    }));
    expect(screen.getByText('Layer 2')).toBeInTheDocument();
  });

  it('adds, edits, removes, and clears applied layers in place', async () => {
    const user = userEvent.setup();
    renderWithFilters(<JobBrowser />);
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(1));

    const searchInput = screen.getByPlaceholderText(
      'Search Job Description...',
    );
    await user.type(searchInput, 'platform');
    await user.click(screen.getByRole('button', { name: 'New search' }));
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(2));
    expect(await screen.findByText('Text: platform')).toBeInTheDocument();
    const appliedLayers = screen.getByRole('region', { name: 'Applied layers' });
    expect(within(appliedLayers).getByRole('heading', { name: 'Applied layers' }))
      .toBeInTheDocument();
    const firstLayer = within(appliedLayers).getByRole('group', { name: 'Layer 1' });
    expect(within(firstLayer).getByRole('button', { name: 'Edit layer' }))
      .toBeInTheDocument();
    expect(within(firstLayer).getByRole('button', { name: 'Remove layer' }))
      .toBeInTheDocument();
    expect(within(appliedLayers).getByRole('button', { name: 'Clear all layers' }))
      .toBeInTheDocument();

    await user.type(searchInput, 'remote');
    await user.click(screen.getByRole('button', { name: 'Narrow current results' }));
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(3));
    expect(screen.getByText('Layer 2')).toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: 'Edit layer' })[0]);
    expect(searchInput).toHaveValue('platform');
    await user.clear(searchInput);
    await user.type(searchInput, 'senior platform');
    await user.click(screen.getByRole('button', { name: 'Apply layer changes' }));
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(4));
    let request = JSON.parse(jobSearchCalls()[3][1].body);
    expect(request.scope.layers.map((layer) => layer.client_id)).toEqual([
      'root',
      'refine-1',
    ]);
    expect(request.scope.layers[0].text_expression).toBe('senior platform');

    await user.click(screen.getAllByRole('button', { name: 'Remove layer' })[1]);
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(5));
    request = JSON.parse(jobSearchCalls()[4][1].body);
    expect(request.scope.layers.map((layer) => layer.client_id)).toEqual(['root']);

    await user.click(screen.getByRole('button', { name: 'Clear all layers' }));
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(6));
    request = JSON.parse(jobSearchCalls()[5][1].body);
    expect(request.scope).toEqual({ layers: [] });
    expect(window.sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBeNull();
  });

  it.each(['replace', 'edit'].flatMap(action => [
    [action, 'composition', { isComposing: true, keyCode: 13 }],
    [action, 'IME boundary', { isComposing: false, keyCode: 229 }],
  ]))('IME %s %s Enter retains applied criteria until an ordinary Enter', async (action, _label, keyboard) => {
    const user = userEvent.setup();
    render(<JobBrowser />);
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(1));
    const input = screen.getByRole('textbox', { name: 'Search Job Description', exact: true });
    await user.type(input, 'Python{Enter}');
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(2));
    const originalScope = JSON.parse(jobSearchCalls().at(-1)[1].body).scope;
    if (action === 'edit') await user.click(screen.getByRole('button', { name: 'Edit layer', exact: true }));
    await user.clear(input);
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: '中文工程師' } });
    const calls = jobSearchCalls().length;
    const session = sessionStorage.getItem(JOB_BROWSER_SESSION_KEY);
    const history = localStorage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY);
    const hash = location.hash;
    const uncancelled = fireEvent.keyDown(input, { key: 'Enter', code: 'Enter', ...keyboard });
    expect(jobSearchCalls()).toHaveLength(calls);
    expect(uncancelled).toBe(true);
    expect(input).toHaveValue('中文工程師');
    expect(input).toHaveFocus();
    expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(session);
    expect(localStorage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY)).toBe(history);
    expect(location.hash).toBe(hash);
    expect(screen.getByRole('group', { name: 'Layer 1', exact: true })).toHaveTextContent('Python');
    fireEvent.compositionEnd(input, { data: '中文工程師' });
    await user.keyboard('{Enter}');
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(3));
    expect(jobSearchCalls()).toHaveLength(calls + 1);
    const scope = JSON.parse(jobSearchCalls().at(-1)[1].body).scope;
    expect(scope.layers).toEqual([expect.objectContaining({
      client_id: originalScope.layers[0].client_id, text_expression: '中文工程師',
    })]);
    expect(JSON.parse(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).scope).toEqual(scope);
    expect(screen.getByRole('group', { name: 'Layer 1', exact: true })).toHaveTextContent('中文工程師');
  });

  it('makes Enter follow the visible replace action while edit Enter saves in place', async () => {
    const user = userEvent.setup();
    renderWithFilters(<JobBrowser />);
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(1));

    const searchInput = screen.getByPlaceholderText('Search Job Description...');
    await user.type(searchInput, 'first description{Enter}');
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(2));
    let request = JSON.parse(jobSearchCalls()[1][1].body);
    expect(request.scope.layers).toEqual([
      expect.objectContaining({ client_id: 'root', text_expression: 'first description' }),
    ]);

    await user.type(searchInput, 'replacement description{Enter}');
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(3));
    request = JSON.parse(jobSearchCalls()[2][1].body);
    expect(request.scope.layers).toEqual([
      expect.objectContaining({ client_id: 'root', text_expression: 'replacement description' }),
    ]);
    expect(screen.getByText(/Narrow current results keeps every layer and adds an AND layer/))
      .toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit layer' }));
    await user.clear(searchInput);
    await user.type(searchInput, 'edited description{Enter}');
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(4));
    request = JSON.parse(jobSearchCalls()[3][1].body);
    expect(request.scope.layers).toEqual([
      expect.objectContaining({ client_id: 'root', text_expression: 'edited description' }),
    ]);
  });

  it('discards a pending refinement without requesting jobs', async () => {
    const user = userEvent.setup();
    renderWithFilters(<JobBrowser />);
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(1));

    const searchInput = screen.getByPlaceholderText(
      'Search Job Description...',
    );
    await user.type(searchInput, 'unapplied');
    await user.click(screen.getByRole('button', { name: 'Discard draft' }));

    expect(searchInput).toHaveValue('');
    expect(jobSearchCalls()).toHaveLength(1);
  });

  it('omits facets when only changing pages', async () => {
    const user = userEvent.setup();
    globalThis.fetch = vi.fn((input, options) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === '/api/jobs/search/facets') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(searchFacets()),
        });
      }
      const request = JSON.parse(options.body);
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(jobSearchPayload({
          applied_scope: request.scope,
          total: 30,
          total_pages: 2,
        })),
      });
    });
    renderWithFilters(<JobBrowser />);
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(1));
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(2));
    const request = JSON.parse(jobSearchCalls()[1][1].body);
    expect(request.page).toBe(2);
    expect(request.include_facets).toBe(false);
    expect(facetSearchCalls()).toHaveLength(1);
  });

  it('recovers a shrinking result page before committing empty rows', async () => {
    const user = userEvent.setup();
    const recovery = createDeferredSearchResponse();
    const baseFetch = globalThis.fetch.getMockImplementation();
    let searches = 0;
    globalThis.fetch.mockImplementation((input, options) => {
      if (new URL(String(input), 'http://localhost').pathname !== '/api/jobs/search') {
        return baseFetch(input, options);
      }
      searches += 1;
      if (searches === 3) return recovery.promise;
      return Promise.resolve({ ok: true, json: async () => jobSearchPayload(
        searches === 1
          ? { total: 30, total_pages: 2 }
          : { jobs: [], total: 1, total_pages: 1 },
      ) });
    });
    renderWithFilters(<JobBrowser />);
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(1));
    await user.type(screen.getByPlaceholderText('Search Job Description...'), 'Unapplied draft');
    await user.selectOptions(screen.getByLabelText('Search mode'), 'semantic');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(3));
    const requested = JSON.parse(jobSearchCalls()[1][1].body);
    const corrected = JSON.parse(jobSearchCalls()[2][1].body);
    expect(corrected).toEqual({ ...requested, page: 1 });
    expect(corrected.retrieval_mode).toBe('lexical');
    expect(corrected.scope.layers).toEqual([]);
    expect(facetSearchCalls()).toHaveLength(1);
    expect(screen.getByText('Querying jobs…')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'No Jobs Found' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export 30 results' })).toBeDisabled();
    recovery.resolve(searchPayloadWithTitle('Surviving Role'));
    expect(await screen.findByRole('article', { name: 'Surviving Role at Fixture Company' })).toBeInTheDocument();
    expect(screen.getByText('1 / 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export 1 results' })).toBeEnabled();
    expect(screen.getByPlaceholderText('Search Job Description...')).toHaveValue('Unapplied draft');
    expect(screen.getByLabelText('Search mode')).toHaveValue('semantic');
  });

  it.each(['lexical', 'semantic', 'hybrid'])('recovers repeated shrink with the applied %s scope and export', async (mode) => {
    const user = userEvent.setup();
    mockDownloads();
    const baseFetch = globalThis.fetch.getMockImplementation();
    let searches = 0;
    globalThis.fetch.mockImplementation((input, options) => {
      const path = new URL(String(input), 'http://localhost').pathname;
      if (path === '/api/jobs/search/export') {
        return Promise.resolve({ ok: true, blob: async () => new Blob(['survivor']) });
      }
      if (path !== '/api/jobs/search') return baseFetch(input, options);
      searches += 1;
      const request = JSON.parse(options.body);
      const shrinking = searches === 5 ? { jobs: [], total: 49, total_pages: 3 }
        : searches === 6 ? { jobs: [], total: 25, total_pages: 2 }
          : searches === 7 ? { ...searchPayloadWithTitle('Last Valid Role'), total: 25, total_pages: 2 }
            : { total: 73, total_pages: 4 };
      return Promise.resolve({ ok: true, json: async () => jobSearchPayload({
        ...shrinking, applied_scope: request.scope,
        result_kind: mode === 'lexical' ? 'exhaustive' : 'ranked',
      }) });
    });
    renderWithFilters(<JobBrowser />);
    await screen.findAllByRole('article');
    await user.type(screen.getByPlaceholderText('Search Job Description...'), 'Python');
    await user.selectOptions(screen.getByLabelText('Search mode'), mode);
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(2));
    for (const page of [2, 3]) {
      await user.click(screen.getByRole('button', { name: 'Next' }));
      await screen.findByText(`${page} / 4`);
    }
    await user.type(screen.getByPlaceholderText('Search Job Description...'), 'Unapplied');
    await user.selectOptions(screen.getByLabelText('Search mode'), mode === 'hybrid' ? 'lexical' : 'hybrid');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('article', { name: 'Last Valid Role at Fixture Company' })).toBeInTheDocument();
    expect(screen.getByText('2 / 2')).toBeInTheDocument();
    const applied = JSON.parse(jobSearchCalls()[1][1].body);
    expect(applied.scope.layers[0].text_expression).toBe('Python');
    expect(jobSearchCalls().slice(4).map(([, init]) => JSON.parse(init.body))).toEqual(
      [4, 3, 2].map(page => ({ ...applied, page })),
    );
    expect(facetSearchCalls()).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Export 25 results' }));
    const exported = JSON.parse(fetchCallsFor('/api/jobs/search/export')[0][1].body);
    expect(exported.scope).toEqual(applied.scope);
    expect(exported.retrieval_mode).toBe(mode);
  });

  it('normalizes a genuinely empty later page without another read', async () => {
    const user = userEvent.setup();
    const baseFetch = globalThis.fetch.getMockImplementation();
    let searches = 0;
    globalThis.fetch.mockImplementation((input, options) => {
      if (!String(input).endsWith('/jobs/search')) return baseFetch(input, options);
      searches += 1;
      return Promise.resolve({ ok: true, json: async () => jobSearchPayload(searches === 1
        ? { total: 30, total_pages: 2 } : { jobs: [], total: 0, total_pages: 0 }) });
    });
    renderWithFilters(<JobBrowser />);
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('heading', { name: 'No Jobs Found' })).toBeInTheDocument();
    expect(screen.getByText('1 / 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export 0 results' })).toBeDisabled();
    expect(jobSearchCalls()).toHaveLength(2);
  });

  it.each(['unavailable', 'changed'])('keeps successful rows and scope when recovery is %s', async (failure) => {
    const user = userEvent.setup();
    const baseFetch = globalThis.fetch.getMockImplementation();
    let searches = 0;
    globalThis.fetch.mockImplementation((input, options) => {
      if (!String(input).endsWith('/jobs/search')) return baseFetch(input, options);
      searches += 1;
      if (searches === 3 && failure === 'unavailable') {
        return Promise.resolve({ ok: false, status: 503, json: async () => ({ detail: 'Search temporarily unavailable' }) });
      }
      return Promise.resolve({ ok: true, json: async () => jobSearchPayload(searches === 1
        ? { total: 30, total_pages: 2 } : { jobs: [], total: 1, total_pages: 1 }) });
    });
    renderWithFilters(<JobBrowser />);
    await screen.findAllByRole('article');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(failure === 'unavailable'
      ? 'Search temporarily unavailable' : 'Results changed while loading. Search again to refresh.');
    expect(screen.getAllByRole('article')).toHaveLength(productFixture.job_search.jobs.length);
    expect(screen.getByText('1 / 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export 30 results' })).toBeEnabled();
    expect(screen.queryByRole('heading', { name: 'No Jobs Found' })).not.toBeInTheDocument();
    expect(jobSearchCalls()).toHaveLength(3);
    expect(facetSearchCalls()).toHaveLength(1);
  });

  it.each(['success', 'failure'])('cancels a recovery on a new route and ignores late %s', async (outcome) => {
    const user = userEvent.setup();
    const recovery = createDeferredSearchResponse();
    const replacement = createDeferredSearchResponse();
    const baseFetch = globalThis.fetch.getMockImplementation();
    let searches = 0;
    globalThis.fetch.mockImplementation((input, options) => {
      if (!String(input).endsWith('/jobs/search')) return baseFetch(input, options);
      searches += 1;
      if (searches === 3) return recovery.promise;
      if (searches === 4) return replacement.promise;
      return Promise.resolve({ ok: true, json: async () => jobSearchPayload(searches === 1
        ? { total: 30, total_pages: 2 } : { jobs: [], total: 1, total_pages: 1 }) });
    });
    const view = renderWithFilters(<JobBrowser routeHash="#jobs" />);
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(3));
    const signal = jobSearchCalls()[2][1].signal;
    const retainedFreshness = document.querySelector('.query-result-read-state time').dateTime;
    view.rerender(<JobBrowser routeHash="#jobs?skill_ids=11111111-1111-1111-1111-111111111111" />);
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(4));
    expect(JSON.parse(jobSearchCalls()[3][1].body).scope.layers[0].structured_filters.skill_ids)
      .toEqual(['11111111-1111-1111-1111-111111111111']);
    expect(signal.aborted).toBe(true);
    await act(async () => {
      if (outcome === 'success') recovery.resolve(searchPayloadWithTitle('Stale Recovery'));
      else recovery.reject(new Error('Stale recovery failed'));
    });
    expect(screen.getByText('Querying jobs…')).toBeInTheDocument();
    expect(document.querySelector('.query-result-read-state time').dateTime).toBe(retainedFreshness);
    expect(screen.getByRole('button', { name: 'Export 30 results' })).toBeDisabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    replacement.resolve(searchPayloadWithTitle('New Route Role'));
    expect(await screen.findByRole('article', { name: 'New Route Role at Fixture Company' })).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Stale Recovery at Fixture Company' })).not.toBeInTheDocument();
    expect(jobSearchCalls()).toHaveLength(4);
  });

  it('aborts the pending recovery on unmount', async () => {
    const user = userEvent.setup();
    const recovery = createDeferredSearchResponse();
    const baseFetch = globalThis.fetch.getMockImplementation();
    let searches = 0;
    globalThis.fetch.mockImplementation((input, options) => {
      if (!String(input).endsWith('/jobs/search')) return baseFetch(input, options);
      searches += 1;
      if (searches === 3) return recovery.promise;
      return Promise.resolve({ ok: true, json: async () => jobSearchPayload(searches === 1
        ? { total: 30, total_pages: 2 } : { jobs: [], total: 1, total_pages: 1 }) });
    });
    const view = renderWithFilters(<JobBrowser />);
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(3));
    view.unmount();
    expect(jobSearchCalls()[2][1].signal.aborted).toBe(true);
    await act(async () => { recovery.resolve(searchPayloadWithTitle('Unmounted Recovery')); });
    expect(jobSearchCalls()).toHaveLength(3);
  });

  it('ends a hanging recovery with the shared deadline and preserves previous results', async () => {
    vi.useFakeTimers();
    const baseFetch = globalThis.fetch.getMockImplementation();
    let view;
    let signal;
    let searches = 0;
    globalThis.fetch.mockImplementation((input, options) => {
      if (!String(input).endsWith('/jobs/search')) return baseFetch(input, options);
      searches += 1;
      if (searches === 3) {
        signal = options.signal;
        return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError'))));
      }
      return Promise.resolve({ ok: true, json: async () => jobSearchPayload(searches === 1
        ? { total: 30, total_pages: 2 } : { jobs: [], total: 1, total_pages: 1 }) });
    });
    try {
      await act(async () => { view = renderWithFilters(<JobBrowser />); });
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Next' })); });
      expect(screen.getByText('Querying jobs…')).toBeInTheDocument();
      await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
      expect(signal.aborted).toBe(true);
      expect(screen.getByRole('alert')).toHaveTextContent(/timed out/i);
      expect(screen.queryByText('Querying jobs…')).not.toBeInTheDocument();
      expect(screen.getAllByRole('article')).toHaveLength(productFixture.job_search.jobs.length);
      expect(screen.getByText('1 / 2')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Export 30 results' })).toBeEnabled();
      expect(jobSearchCalls()).toHaveLength(3);
    } finally {
      view?.unmount();
      vi.useRealTimers();
    }
  });

  it('keeps paging on the applied retrieval mode until a new search succeeds', async () => {
    const user = userEvent.setup();
    globalThis.fetch = vi.fn((input, options) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === '/api/jobs/search/facets') {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(searchFacets()) });
      }
      const request = JSON.parse(options.body);
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(jobSearchPayload({
          applied_scope: request.scope,
          total: 30,
          total_pages: 2,
        })),
      });
    });
    renderWithFilters(<JobBrowser />);
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(1));
    await waitFor(() => expect(screen.getByLabelText('Search mode')).toBeEnabled());

    await user.selectOptions(screen.getByLabelText('Search mode'), 'semantic');
    expect(screen.getByText('Keyword search')).toBeInTheDocument();
    expect(screen.getByText(/Apply the search to use this mode/)).toBeInTheDocument();
    expect(jobSearchCalls()).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(2));
    expect(JSON.parse(jobSearchCalls()[1][1].body).retrieval_mode).toBe('lexical');

    await user.click(screen.getByRole('button', { name: 'New search' }));
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(3));
    expect(JSON.parse(jobSearchCalls()[2][1].body).retrieval_mode).toBe('semantic');
    expect(await screen.findByText('Meaning search')).toBeInTheDocument();
  });

  it('disables unverified semantic modes when capabilities cannot load', async () => {
    api.fetchCapabilities.mockRejectedValueOnce(new Error('capabilities offline'));
    renderWithFilters(<JobBrowser />);

    const mode = await screen.findByLabelText('Search mode');
    await waitFor(() => {
      expect(within(mode).getByRole('option', { name: 'Meaning' })).toBeDisabled();
      expect(within(mode).getByRole('option', { name: 'Combined' })).toBeDisabled();
    });
    expect(mode).toHaveValue('lexical');
  });

  it('explains unavailable search modes and retries only availability with retained draft and rows', async () => {
    const user = userEvent.setup();
    api.fetchCapabilities.mockRejectedValueOnce(Object.assign(
      new Error('Capabilities offline'),
      { requestId: 'req-capabilities-failure' },
    ));
    const pending = {};
    api.fetchCapabilities.mockImplementationOnce(({ signal }) => {
      pending.signal = signal;
      return new Promise(resolve => { pending.resolve = resolve; });
    });
    const view = render(<JobBrowser />);
    await screen.findByRole('article', { name: 'Platform Engineer at Fixture Company' });
    const capabilityAlert = screen.getByRole('alert', { name: 'Search availability' });
    expect(capabilityAlert).toHaveTextContent('Capabilities offline');
    expect(capabilityAlert).toHaveTextContent('Diagnostic ID: req-capabilities-failure');
    const input = screen.getByPlaceholderText('Search Job Description...');
    await user.type(input, 'Unapplied Python');
    const reads = jobSearchCalls().length;
    await user.click(screen.getByRole('button', { name: 'Retry search availability' }));
    expect(screen.getByRole('status', { name: 'Search availability' })).toHaveTextContent('Checking');
    await act(async () => pending.resolve({ search: { semantic: { available: true }, hybrid: { available: true } } }));
    expect(within(screen.getByLabelText('Search mode')).getByRole('option', { name: 'Meaning' })).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(input).toHaveValue('Unapplied Python');
    expect(jobSearchCalls()).toHaveLength(reads);
    view.unmount();
    expect(pending.signal.aborted).toBe(true);
  });

  it('shows runtime search reasons and retains applied Meaning results when a capability retry fails', async () => {
    const user = userEvent.setup();
    api.fetchCapabilities.mockResolvedValueOnce({ search: {
      semantic: { available: true }, hybrid: { available: false, reason: 'retrieval_api_url_not_configured' },
    } });
    const view = render(<JobBrowser />);
    await screen.findByRole('article', { name: 'Platform Engineer at Fixture Company' });
    expect(screen.getByRole('status', { name: 'Search availability' })).toHaveTextContent('Combined unavailable: The search service is not configured.');
    expect(screen.getByRole('status', { name: 'Search availability' })).toHaveTextContent('Configure the retrieval service URL in the backend deployment');
    await user.selectOptions(screen.getByLabelText('Search mode'), 'semantic');
    await user.type(screen.getByPlaceholderText('Search Job Description...'), 'Python');
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await screen.findByText('Meaning search');
    const input = screen.getByPlaceholderText('Search Job Description...');
    await user.type(input, 'Unapplied Rust');
    api.fetchCapabilities.mockRejectedValueOnce(new Error('Availability read failed'));
    const reads = jobSearchCalls().length;
    const facetReads = facetSearchCalls().length;
    await user.click(screen.getByRole('button', { name: 'Retry search availability' }));
    await screen.findByRole('alert', { name: 'Search availability' });
    expect(screen.getByText('Meaning search')).toBeInTheDocument();
    expect(screen.getByLabelText('Search mode')).toHaveValue('semantic');
    expect(input).toHaveValue('Unapplied Rust');
    expect(screen.getByRole('button', { name: 'New search', exact: true })).toBeDisabled();
    await user.type(input, '{enter}');
    expect(jobSearchCalls()).toHaveLength(reads);
    api.fetchCapabilities.mockResolvedValueOnce({ search: {
      semantic: { available: false, reason: 'retrieval_api_url_not_configured' },
      hybrid: { available: false, reason: 'retrieval_api_url_not_configured' },
    } });
    await user.click(screen.getByRole('button', { name: 'Retry search availability' }));
    await screen.findByRole('status', { name: 'Search availability' });
    expect(screen.getByLabelText('Search mode')).toHaveValue('semantic');
    expect(input).toHaveValue('Unapplied Rust');
    expect(screen.getByRole('button', { name: 'New search', exact: true })).toBeDisabled();
    api.fetchCapabilities.mockResolvedValueOnce({ search: { semantic: { available: true }, hybrid: { available: true } } });
    await user.click(screen.getByRole('button', { name: 'Retry search availability' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'New search', exact: true })).toBeEnabled());
    expect(screen.getByLabelText('Search mode')).toHaveValue('semantic');
    expect(input).toHaveValue('Unapplied Rust');
    expect(jobSearchCalls()).toHaveLength(reads);
    expect(facetSearchCalls()).toHaveLength(facetReads);
    view.unmount();
  });

  it('labels bounded semantic and hybrid totals as ranked results', async () => {
    globalThis.fetch = vi.fn((input, options) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === '/api/jobs/search/facets') {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(searchFacets()) });
      }
      const request = JSON.parse(options.body);
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(jobSearchPayload({
          applied_scope: request.scope,
          result_kind: 'ranked',
          result_limit: 1000,
          facets: null,
        })),
      });
    });

    renderWithFilters(<JobBrowser />);

    expect(await screen.findByText('Ranked results')).toBeInTheDocument();
    expect(screen.queryByText('Matched jobs')).not.toBeInTheDocument();
  });

  it('keeps an in-flight facet refresh active while changing pages', async () => {
    const user = userEvent.setup();
    const deferredFacets = createDeferredSearchResponse();
    globalThis.fetch = vi.fn((input, options) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === '/api/jobs/search/facets') {
        return deferredFacets.promise;
      }
      const request = JSON.parse(options.body);
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(jobSearchPayload({
          applied_scope: request.scope,
          total: 30,
          total_pages: 2,
          facets: null,
        })),
      });
    });

    renderWithFilters(<JobBrowser />);

    await waitFor(() => expect(facetSearchCalls()).toHaveLength(1));
    expect(screen.getByRole('status', { name: 'Refreshing filter counts' }))
      .toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Next' }));

    await waitFor(() => expect(jobSearchCalls()).toHaveLength(2));
    expect(facetSearchCalls()).toHaveLength(1);
    expect(screen.getByRole('status', { name: 'Refreshing filter counts' }))
      .toBeInTheDocument();
    expect(screen.getByRole('button', {
      name: 'Employment Type, 0 selected',
    })).toBeDisabled();

    deferredFacets.resolve(searchFacets());

    await waitFor(() => expect(screen.getByRole('button', {
      name: 'Employment Type, 0 selected',
    })).toBeEnabled());
  });

  it('shows fresh Jobs before contextual facets finish refreshing', async () => {
    const deferredFacets = createDeferredSearchResponse();
    globalThis.fetch = vi.fn((input, options) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === '/api/jobs/search/facets') {
        return deferredFacets.promise;
      }
      const request = JSON.parse(options.body);
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({
          ...searchPayloadWithTitle('Fresh Platform Result'),
          applied_scope: request.scope,
          facets: null,
        }),
      });
    });

    renderWithFilters(<JobBrowser />);

    expect(await screen.findByRole('article', {
      name: 'Fresh Platform Result at Fixture Company',
    })).toBeInTheDocument();
    const resultRequest = JSON.parse(jobSearchCalls()[0][1].body);
    expect(resultRequest.include_facets).toBe(false);
    expect(facetSearchCalls()).toHaveLength(1);
    expect(screen.getByRole('status', { name: 'Refreshing filter counts' }))
      .toBeInTheDocument();
    expect(screen.getByRole('button', {
      name: 'Employment Type, 0 selected',
    })).toBeDisabled();

    deferredFacets.resolve(searchFacets());

    await waitFor(() => expect(screen.getByRole('button', {
      name: 'Employment Type, 0 selected',
    })).toBeEnabled());
    expect(screen.queryByRole('status', { name: 'Refreshing filter counts' }))
      .not.toBeInTheDocument();
  });

  it('keeps successful Jobs visible when facets fail and retries only the counts', async () => {
    const user = userEvent.setup();
    let facetAttempt = 0;
    globalThis.fetch = vi.fn((input, options) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === '/api/jobs/search/facets') {
        facetAttempt += 1;
        if (facetAttempt === 1) {
          return Promise.resolve({
            ok: false,
            headers: new Headers({ 'X-Request-ID': 'req-facets-failure' }),
            json: () => Promise.resolve({ detail: 'Facet service offline' }),
          });
        }
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(searchFacets()),
        });
      }
      const request = JSON.parse(options.body);
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({
          ...searchPayloadWithTitle('Durable Platform Result'),
          applied_scope: request.scope,
          facets: null,
        }),
      });
    });

    renderWithFilters(<JobBrowser />);

    expect(await screen.findByRole('article', {
      name: 'Durable Platform Result at Fixture Company',
    })).toBeInTheDocument();
    const facetAlert = await screen.findByRole('alert');
    expect(facetAlert).toHaveTextContent('Facet service offline');
    expect(facetAlert).toHaveTextContent('Diagnostic ID: req-facets-failure');
    expect(screen.getByRole('button', {
      name: 'Employment Type, 0 selected',
    })).toBeDisabled();

    await user.selectOptions(screen.getByLabelText('Search mode'), 'semantic');
    const jobsCallsBeforeRetry = jobSearchCalls().length;

    await user.click(screen.getByRole('button', { name: 'Retry filter counts' }));

    await waitFor(() => expect(facetSearchCalls()).toHaveLength(2));
    expect(jobSearchCalls()).toHaveLength(jobsCallsBeforeRetry);
    expect(JSON.parse(facetSearchCalls()[1][1].body)).toEqual(expect.objectContaining({
      retrieval_mode: 'lexical',
    }));
    expect(screen.getByRole('article', {
      name: 'Durable Platform Result at Fixture Company',
    })).toBeInTheDocument();
    expect(screen.getByRole('button', {
      name: 'Employment Type, 0 selected',
    })).toBeEnabled();
    expect(screen.queryByText('Facet service offline')).not.toBeInTheDocument();
  });

  it('rejects malformed facet replacement, retains accepted options and retries facets without rereading Jobs', async () => {
    const user = userEvent.setup();
    let facetAttempt = 0;
    globalThis.fetch = vi.fn((input, options) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === '/api/jobs/search/facets') {
        facetAttempt += 1;
        if (facetAttempt === 2) {
          const malformed = searchFacets();
          malformed.source_classifications = [
            ...malformed.source_classifications,
            { ...malformed.source_classifications[0], label: 'Ambiguous duplicate' },
          ];
          return Promise.resolve({ ok: true, json: () => Promise.resolve(malformed) });
        }
        return Promise.resolve({ ok: true, json: () => Promise.resolve(searchFacets()) });
      }
      const request = JSON.parse(options.body);
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({
          ...searchPayloadWithTitle(`Facet scope ${jobSearchCalls().length + 1}`),
          applied_scope: request.scope,
          facets: null,
        }),
      });
    });

    renderWithFilters(<JobBrowser />);
    await screen.findByRole('article', { name: /Facet scope/ });
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(1));

    const input = screen.getByRole('textbox', { name: 'Search Job Description', exact: true });
    await user.type(input, 'Next scope');
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await screen.findByRole('article', { name: /Facet scope/ });
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(2));
    expect(screen.getByRole('alert')).toHaveTextContent('Filter counts response is unavailable');
    expect(screen.getByRole('button', { name: 'Retry filter counts' })).toBeEnabled();
    const jobsBeforeRetry = jobSearchCalls().length;

    await user.click(screen.getByRole('button', { name: 'Retry filter counts' }));
    await waitFor(() => expect(facetSearchCalls()).toHaveLength(3));
    expect(jobSearchCalls()).toHaveLength(jobsBeforeRetry);
    expect(screen.queryByText('Filter counts response is unavailable')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Employment Type, 0 selected' }));
    expect(screen.getByRole('checkbox', { name: 'Full-time (2 jobs)' })).toBeVisible();
  });

  it('ignores an older facet response after a newer scope has fresh counts', async () => {
    const user = userEvent.setup();
    const olderFacets = createDeferredSearchResponse();
    let facetAttempt = 0;
    let resultAttempt = 0;
    globalThis.fetch = vi.fn((input, options) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === '/api/jobs/search/facets') {
        facetAttempt += 1;
        if (facetAttempt === 1) return olderFacets.promise;
        const freshFacets = searchFacets();
        freshFacets.employment_types[0].count = 9;
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(freshFacets),
        });
      }
      resultAttempt += 1;
      const request = JSON.parse(options.body);
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({
          ...searchPayloadWithTitle(`Result Scope ${resultAttempt}`),
          applied_scope: request.scope,
          facets: null,
        }),
      });
    });

    renderWithFilters(<JobBrowser />);
    await screen.findByRole('article', {
      name: 'Result Scope 1 at Fixture Company',
    });

    const searchInput = screen.getByPlaceholderText(
      'Search Job Description...',
    );
    await user.type(searchInput, 'new scope');
    await user.click(screen.getByRole('button', { name: 'New search' }));

    await screen.findByRole('article', {
      name: 'Result Scope 2 at Fixture Company',
    });
    const employmentTypes = screen.getByRole('button', {
      name: 'Employment Type, 0 selected',
    });
    await waitFor(() => expect(employmentTypes).toBeEnabled());
    await user.click(employmentTypes);
    expect(screen.getByRole('checkbox', { name: 'Full-time (9 jobs)' }))
      .toBeInTheDocument();

    const staleFacets = searchFacets();
    staleFacets.employment_types[0].count = 99;
    olderFacets.resolve(staleFacets);

    await waitFor(() => {
      expect(screen.queryByRole('checkbox', { name: 'Full-time (99 jobs)' }))
        .not.toBeInTheDocument();
    });
    expect(screen.getByRole('checkbox', { name: 'Full-time (9 jobs)' }))
      .toBeInTheDocument();
  });

  it('keeps the newest search response when an older request finishes later', async () => {
    const olderRequest = createDeferredSearchResponse();
    const latestRequest = createDeferredSearchResponse();
    globalThis.fetch = vi
      .fn()
      .mockImplementationOnce(() => olderRequest.promise)
      .mockImplementationOnce(() => latestRequest.promise);

    renderWithFilters(
      <StrictMode>
        <JobBrowser />
      </StrictMode>,
    );

    await waitFor(() => expect(jobSearchCalls()).toHaveLength(2));
    latestRequest.resolve(searchPayloadWithTitle('Latest Platform Role'));
    expect(await screen.findByRole('article', {
      name: 'Latest Platform Role at Fixture Company',
    })).toBeInTheDocument();

    olderRequest.resolve(searchPayloadWithTitle('Stale Platform Role'));
    await waitFor(() => {
      expect(screen.queryByRole('article', {
        name: 'Stale Platform Role at Fixture Company',
      })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('article', {
      name: 'Latest Platform Role at Fixture Company',
    })).toBeInTheDocument();
  });

  it('announces when the job result list is loading', () => {
    const request = createDeferredSearchResponse();
    api.apiFetchJson.mockImplementation(() => new Promise(() => {}));
    api.fetchCapabilities.mockImplementation(() => new Promise(() => {}));
    globalThis.fetch = vi.fn(() => request.promise);

    renderWithFilters(<JobBrowser />);

    expect(screen.getByRole('status', { name: 'Loading job results' })).toHaveTextContent('Querying jobs…');
  });

  it.each(['search', 'facets'])('ends a hanging %s read with a retryable timeout', async (kind) => {
    vi.useFakeTimers();
    let view;
    let pendingSignal;
    const baseFetch = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((url, init) => {
      if (String(url).endsWith(kind === 'search' ? '/jobs/search' : '/jobs/search/facets')) {
        pendingSignal = init.signal;
        return new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError'))));
      }
      return baseFetch(url, init);
    });
    try {
      await act(async () => { view = renderWithFilters(<JobBrowser />); });
      await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
      expect(pendingSignal.aborted).toBe(true);
      expect(screen.getByRole('alert')).toHaveTextContent(/timed out/i);
      expect(screen.queryByRole('status', { name: 'Refreshing filter counts' })).not.toBeInTheDocument();
      expect(screen.queryByText('Querying jobs…')).not.toBeInTheDocument();
      if (kind === 'facets') expect(screen.getByRole('button', { name: 'Retry filter counts' })).toBeEnabled();
    } finally {
      view?.unmount();
      vi.useRealTimers();
    }
  });

  it('blocks known oversized exports and opens filters without applying or discarding a draft', async () => {
    const user = userEvent.setup();
    const baseFetch = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search')
      ? Promise.resolve({ ok: true, json: async () => jobSearchPayload({ total: 10001, total_pages: 417, export_max_rows: 10000 }) })
      : baseFetch(url, init));
    render(<JobBrowser />);
    await screen.findAllByRole('article');
    const input = screen.getByPlaceholderText('Search Job Description...');
    await user.type(input, 'Unapplied Rust');
    const reads = jobSearchCalls().length;
    expect(screen.getByRole('button', { name: 'Export 10001 results' })).toBeDisabled();
    expect(screen.getByRole('status', { name: 'Export scope' })).toHaveTextContent('10,000');
    await user.click(screen.getByRole('button', { name: 'Open export filters' }));
    expect(screen.getByRole('button', { name: 'Filters', exact: true })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('combobox', { name: 'Source', exact: true })).toHaveFocus();
    expect(input).toHaveValue('Unapplied Rust');
    expect(jobSearchCalls()).toHaveLength(reads);
    expect(fetchCallsFor('/api/jobs/search/export')).toHaveLength(0);
  });

  it('blocks unchanged server-rejected scope until a successful result refresh', async () => {
    const user = userEvent.setup();
    const baseFetch = globalThis.fetch.getMockImplementation();
    let failSearch = false;
    globalThis.fetch.mockImplementation((url, init) => {
      if (String(url).endsWith('/jobs/search') && failSearch) return Promise.resolve({ ok: false, status: 503, headers: new Headers({ 'X-Request-ID': 'req-search-recovery-failure' }), json: async () => ({ detail: 'Search unavailable for this attempt' }) });
      return String(url).endsWith('/jobs/search/export')
        ? Promise.resolve({ ok: false, status: 422, headers: new Headers({ 'X-Request-ID': 'req-export-failure' }), json: async () => ({ detail: {
          code: 'job_search_export_too_large', message: 'Collection grew. Narrow the scope before exporting.',
          details: { max_rows: 10000, total: 10001 },
        } }) }) : baseFetch(url, init);
    });
    render(<JobBrowser />);
    await screen.findAllByRole('article');
    await user.click(screen.getByRole('button', { name: /^Export \d+ results$/ }));
    const exportAlert = await screen.findByRole('alert', { name: 'CSV export' });
    expect(exportAlert).toHaveTextContent('10,000');
    expect(exportAlert).toHaveTextContent('Diagnostic ID: req-export-failure');
    expect(screen.getByRole('button', { name: /^Export \d+ results$/ })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Open export filters' }));
    await user.type(screen.getByPlaceholderText('Search Job Description...'), 'Python');
    failSearch = true;
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await screen.findByText(/Could not update results: Search unavailable for this attempt/);
    expect(screen.getByRole('alert', { name: 'Job results read' })).toHaveTextContent('Diagnostic ID: req-search-recovery-failure');
    expect(screen.getByRole('alert', { name: 'CSV export' })).toHaveTextContent('10,000');
    expect(screen.getByRole('button', { name: /^Export \d+ results$/ })).toBeDisabled();
    expect(screen.getAllByRole('article')).toHaveLength(3);
    expect(screen.getByPlaceholderText('Search Job Description...')).toHaveValue('Python');
    failSearch = false;
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Export \d+ results$/ })).toBeEnabled());
    expect(screen.queryByRole('alert', { name: 'CSV export' })).not.toBeInTheDocument();
    expect(fetchCallsFor('/api/jobs/search/export')).toHaveLength(1);
  });

  it.each(['2', '0', null, 'invalid', '9007199254740992'])('reports the actual prepared count or no count with header %s', async (count) => {
    const user = userEvent.setup();
    mockDownloads();
    const baseFetch = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search/export')
      ? Promise.resolve({ ok: true, headers: new Headers(count === null ? {} : { 'X-Export-Row-Count': count }), blob: async () => new Blob(['csv']) })
      : baseFetch(url, init));
    render(<JobBrowser />);
    await screen.findAllByRole('article');
    await user.click(screen.getByRole('button', { name: /^Export \d+ results$/ }));
    const status = await screen.findByRole('status', { name: 'CSV export' });
    expect(status).toHaveTextContent(count === '2' || count === '0' ? `CSV prepared: ${count} rows; download requested.` : 'CSV prepared; download requested.');
    expect(status).not.toHaveTextContent(/saved|downloaded|3 rows/);
  });

  it.each(['headers', 'body'])('ends a hanging export %s with an error and successful retry', async (kind) => {
    vi.useFakeTimers();
    const download = mockDownloads();
    let view;
    let pendingSignal;
    let diagnosticId;
    let attempt = 0;
    const baseFetch = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((url, init) => {
      if (!String(url).endsWith('/jobs/search/export')) return baseFetch(url, init);
      attempt += 1;
      if (attempt > 1) return Promise.resolve({ ok: true, blob: async () => new Blob(['job_id\ncurrent']) });
      pendingSignal = init.signal;
      diagnosticId = new Headers(init.headers).get('X-Request-ID');
      const pending = () => new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')));
      });
      return kind === 'headers' ? pending() : Promise.resolve({ ok: true, blob: pending });
    });
    try {
      await act(async () => { view = renderWithFilters(<JobBrowser />); });
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Export \d+ results$/ })); });
      await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
      expect(pendingSignal?.aborted).toBe(true);
      const alert = screen.getByRole('alert', { name: 'CSV export' });
      expect(alert).toHaveTextContent('Export timed out after 60 seconds. Try again.');
      expect(diagnosticId).toMatch(/^req-/);
      expect(alert).toHaveTextContent(`Diagnostic ID: ${diagnosticId}`);
      expect(download).not.toHaveBeenCalled();
      const retry = screen.getByRole('button', { name: /^Export \d+ results$/ });
      expect(retry).toBeEnabled();
      await act(async () => { fireEvent.click(retry); });
      expect(download).toHaveBeenCalledOnce();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally {
      view?.unmount();
      vi.useRealTimers();
    }
  });

  it.each(['success', 'failure'])('disables export while applying a scope and restores it after %s', async (outcome) => {
    const user = userEvent.setup();
    let resolveSearch;
    let requestedScope;
    let exported;
    const download = mockDownloads();
    const baseFetch = globalThis.fetch.getMockImplementation();
    let searchCount = 0;
    globalThis.fetch.mockImplementation((url, init) => {
      if (String(url).endsWith('/jobs/search/export')) {
        exported = JSON.parse(init.body);
        return Promise.resolve({ ok: true, blob: async () => new Blob(['current']) });
      }
      if (String(url).endsWith('/jobs/search') && ++searchCount === 2) {
        requestedScope = JSON.parse(init.body).scope;
        return new Promise(resolve => { resolveSearch = resolve; });
      }
      return baseFetch(url, init);
    });
    renderWithFilters(<JobBrowser />);
    await screen.findAllByRole('article');
    await user.type(screen.getByPlaceholderText('Search Job Description...'), 'Kubernetes');
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    const exportButton = screen.getByRole('button', { name: /^Export \d+ results$/ });
    expect(exportButton).toBeDisabled();
    await act(async () => { resolveSearch(outcome === 'success'
      ? { ok: true, json: async () => jobSearchPayload({ applied_scope: requestedScope }) }
      : { ok: false, status: 503, json: async () => ({ detail: 'Search unavailable' }) }); });
    expect(exportButton).toBeEnabled();
    await user.click(exportButton);
    expect(download).toHaveBeenCalledOnce();
    expect(exported.scope.layers).toEqual(outcome === 'success' ? requestedScope.layers : []);
    expect(exported.retrieval_mode).toBe('lexical');
  });

  it('aborts an export on unmount and ignores a late response', async () => {
    const download = mockDownloads();
    const user = userEvent.setup();
    const baseFetch = globalThis.fetch.getMockImplementation();
    let resolveExport;
    let signal;
    globalThis.fetch.mockImplementation((url, init) => {
      if (!String(url).endsWith('/jobs/search/export')) return baseFetch(url, init);
      signal = init.signal;
      return new Promise(resolve => { resolveExport = resolve; });
    });
    const view = renderWithFilters(<JobBrowser />);
    await screen.findAllByRole('article');
    await user.click(screen.getByRole('button', { name: /^Export \d+ results$/ }));
    view.unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => { resolveExport({ ok: true, blob: async () => new Blob(['old']) }); });
    expect(download).not.toHaveBeenCalled();
  });

  it.each(['#add-job', '#jobs?source_site=manual'].flatMap(hash =>
    ['headers', 'body', 'failure', 'limit'].map(outcome => [hash, outcome])))('export navigation: ignores late %s %s before hash notification/cleanup', async (nextHash, outcome) => {
    const user = userEvent.setup(), download = mockDownloads();
    const baseFetch = globalThis.fetch.getMockImplementation();
    let resolvePending, bodyStarted = false;
    const pending = new Promise(resolve => { resolvePending = resolve; });
    globalThis.fetch.mockImplementation((url, init) => {
      if (!String(url).endsWith('/jobs/search/export')) return baseFetch(url, init);
      return outcome === 'body' ? Promise.resolve({ ok: true, blob: () => { bodyStarted = true; return pending; } }) : pending;
    });
    render(<JobBrowser routeHash="#jobs" />);
    await screen.findAllByRole('article');
    const session = sessionStorage.getItem(JOB_BROWSER_SESSION_KEY);
    const add = vi.spyOn(window, 'addEventListener'), remove = vi.spyOn(window, 'removeEventListener');
    await user.click(screen.getByRole('button', { name: /^Export \d+ results$/ }));
    const listener = add.mock.calls.find(([event]) => event === 'hashchange')?.[1];
    if (outcome === 'body') await waitFor(() => expect(bodyStarted).toBe(true));
    // Actual hash changes before notification and before the lazy view unmounts.
    window.history.replaceState(null, '', nextHash);
    await act(async () => {
      if (outcome === 'body') resolvePending(new Blob(['obsolete CSV']));
      else if (outcome === 'headers') resolvePending({ ok: true, headers: new Headers({ 'X-Export-Row-Count': '3' }), blob: async () => new Blob(['obsolete CSV']) });
      else resolvePending({ ok: false, status: outcome === 'limit' ? 422 : 503,
        headers: new Headers({ 'X-Request-ID': 'obsolete-export' }), json: async () => ({ detail: outcome === 'limit'
          ? { code: 'job_search_export_too_large', message: 'Obsolete export limit', details: { max_rows: 10000, total: 10001 } }
          : 'Obsolete export failure' }) });
    });
    expect(download).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert', { name: 'CSV export' })).not.toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'CSV export' })).not.toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Export scope' })).not.toHaveTextContent('10,001');
    // The shared transport has already settled and removed its merged-signal
    // propagation. Check owner cleanup here; the pending cancellation test
    // below observes the actual transport signal while it is still attached.
    expect(listener).toEqual(expect.any(Function));
    expect(remove).toHaveBeenCalledWith('hashchange', listener);
    expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(session); expect(location.hash).toBe(nextHash);
  });

  it('export navigation: cancellation persists on return and cannot settle a newer flight', async () => {
    const user = userEvent.setup(), download = mockDownloads();
    const baseFetch = globalThis.fetch.getMockImplementation(), flights = [];
    globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search/export')
      ? new Promise(resolve => { flights.push({ resolve, signal: init.signal }); }) : baseFetch(url, init));
    render(<JobBrowser routeHash="#jobs" />); await screen.findAllByRole('article');
    const add = vi.spyOn(window, 'addEventListener'), remove = vi.spyOn(window, 'removeEventListener');
    try {
      await user.click(screen.getByRole('button', { name: /^Export \d+ results$/ }));
      const oldListener = add.mock.calls.find(([event]) => event === 'hashchange')?.[1];
      window.history.replaceState(null, '', '#add-job');
      act(() => fireEvent(window, new HashChangeEvent('hashchange')));
      expect(flights[0].signal.aborted).toBe(true);
      expect(remove).toHaveBeenCalledWith('hashchange', oldListener);
      window.history.replaceState(null, '', '#jobs');
      await user.click(screen.getByRole('button', { name: /^Export \d+ results$/ }));
      expect(flights).toHaveLength(2); expect(flights[1].signal.aborted).toBe(false);
      await act(async () => flights[0].resolve({ ok: true, blob: async () => new Blob(['obsolete']) }));
      expect(download).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Preparing CSV…', exact: true })).toBeDisabled();
      await act(async () => flights[1].resolve({ ok: true, blob: async () => new Blob(['current']) }));
      expect(download).toHaveBeenCalledOnce();
      expect(screen.getByRole('button', { name: /^Export \d+ results$/ })).toBeEnabled();
      for (const [, listener] of add.mock.calls.filter(([event]) => event === 'hashchange')) {
        expect(remove).toHaveBeenCalledWith('hashchange', listener);
      }
    } finally {
      await act(async () => {
        for (const flight of flights) flight.resolve({ ok: true, blob: async () => new Blob(['cleanup']) });
      });
    }
  });

  it('cancels superseded export without clearing a newer export flight', async () => {
    const download = mockDownloads();
    const user = userEvent.setup();
    const baseFetch = globalThis.fetch.getMockImplementation();
    const flights = [];
    globalThis.fetch.mockImplementation((url, init) => {
      if (!String(url).endsWith('/jobs/search/export')) return baseFetch(url, init);
      return new Promise(resolve => { flights.push({ resolve, signal: init.signal, request: JSON.parse(init.body) }); });
    });
    renderWithFilters(<JobBrowser />);
    await screen.findAllByRole('article');
    await user.click(screen.getByRole('button', { name: /^Export \d+ results$/ }));
    await user.type(screen.getByPlaceholderText('Search Job Description...'), 'Kubernetes');
    await user.selectOptions(screen.getByLabelText('Search mode'), 'semantic');
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    expect(flights[0].signal.aborted).toBe(true);
    await user.click(screen.getByRole('button', { name: /^Export \d+ results$/ }));
    expect(flights).toHaveLength(2);
    await act(async () => { flights[0].resolve({ ok: true, blob: async () => new Blob(['old']) }); });
    expect(download).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Preparing CSV…', exact: true })).toBeDisabled();
    await act(async () => { flights[1].resolve({ ok: true, blob: async () => new Blob(['new']) }); });
    expect(download).toHaveBeenCalledOnce();
    expect(flights[1].request.scope.layers[0].text_expression).toBe('Kubernetes');
    expect(flights[1].request.retrieval_mode).toBe('semantic');
    expect(screen.getByRole('button', { name: /^Export \d+ results$/ })).toBeEnabled();
  });

  it('announces a job result request failure', async () => {
    globalThis.fetch = vi.fn(() => Promise.reject(new Error('Search service offline')));

    renderWithFilters(<JobBrowser />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not update results: Search service offline',
    );
  });

  it('shows and copies a server diagnostic ID, then clears it after retry recovery', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    const originalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const baseFetch = globalThis.fetch.getMockImplementation();
    let searchAttempts = 0;
    globalThis.fetch.mockImplementation((input, options) => {
      const pathname = new URL(String(input), 'http://localhost').pathname;
      if (pathname === '/api/jobs/search' && ++searchAttempts === 1) {
        return Promise.resolve({
          ok: false,
          status: 503,
          headers: new Headers({ 'X-Request-ID': 'req-search-failure' }),
          json: async () => ({ detail: 'Search service offline' }),
        });
      }
      return baseFetch(input, options);
    });

    try {
      renderWithFilters(<JobBrowser />);
      const alert = await screen.findByRole('alert', { name: 'Job results read' });
      expect(alert).toHaveTextContent('Could not update results: Search service offline');
      expect(alert).toHaveTextContent('Diagnostic ID: req-search-failure');
      await user.click(screen.getByRole('button', { name: 'Copy diagnostic ID' }));
      expect(writeText).toHaveBeenCalledWith('req-search-failure');
      expect(jobSearchCalls()).toHaveLength(1);

      await user.click(screen.getByRole('button', { name: 'Retry job results' }));
      await screen.findByRole('article', { name: 'Platform Engineer at Fixture Company' });
      expect(screen.queryByText('Diagnostic ID: req-search-failure')).not.toBeInTheDocument();
      expect(jobSearchCalls()).toHaveLength(2);
    } finally {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: originalClipboard,
      });
    }
  });

  it.each(['#add-job', '#jobs?source_site=manual'].flatMap(hash =>
    ['success', 'failure'].map(outcome => [hash, outcome])))('ignores late initial %s %s before navigation cleanup', async (nextHash, outcome) => {
    const pending = createDeferredSearchResponse();
    const baseFetch = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search')
      ? pending.promise : baseFetch(url, init));
    // App retains the outgoing component with its last committed route prop.
    render(<JobBrowser routeHash="#jobs" />);
    expect(jobSearchCalls()).toHaveLength(1);
    // Suspense can retain the outgoing view while the new page module loads.
    window.history.replaceState(null, '', nextHash);
    await act(async () => outcome === 'success'
      ? pending.resolve(searchPayloadWithTitle('Outgoing Route Role'))
      : pending.reject(new Error('Outgoing route unavailable')));
    expect(window.location.hash).toBe(nextHash);
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Job results freshness' })).toHaveTextContent('Counts are unknown.');
    expect(document.querySelector('.query-result-read-state time')).toBeNull();
    expect(screen.queryByRole('alert', { name: 'Job results read' })).not.toBeInTheDocument();
    expect(window.sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBeNull();
    expect(facetSearchCalls()).toHaveLength(0);
  });

  it('keeps initial counts unknown and retries the submitted route without applying a later draft', async () => {
    const user = userEvent.setup(), first = createDeferredSearchResponse();
    const baseFetch = globalThis.fetch.getMockImplementation();
    let searches = 0;
    globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search') && ++searches === 1
      ? first.promise : baseFetch(url, init));
    render(<JobBrowser routeHash="#jobs?source_site=manual" />);
    const metrics = document.querySelector('.query-console-results');
    expect(metrics).toHaveTextContent('Matched jobs—Page—');
    expect(screen.getByRole('button', { name: 'Export results', exact: true })).toBeDisabled();
    expect(screen.queryByRole('status', { name: 'Empty job results' })).not.toBeInTheDocument();
    await act(async () => first.reject(new Error('Initial read unavailable')));
    expect(await screen.findByRole('alert', { name: 'Job results read' })).toHaveTextContent('Initial read unavailable');
    expect(metrics).toHaveTextContent('Matched jobs—Page—');
    await user.type(screen.getByPlaceholderText('Search Job Description...'), 'Later draft');
    const submitted = JSON.parse(jobSearchCalls()[0][1].body);
    await user.click(screen.getByRole('button', { name: 'Retry job results' }));
    await screen.findAllByRole('article');
    expect(JSON.parse(jobSearchCalls()[1][1].body)).toEqual(submitted);
    expect(screen.getByPlaceholderText('Search Job Description...')).toHaveValue('Later draft');
    const freshness = screen.getByRole('status', { name: 'Job results freshness' });
    expect(freshness).toHaveTextContent('Last loaded:');
    expect(freshness.querySelector('time')).toHaveTextContent('HKT');
    expect(freshness.querySelector('time')).toHaveAttribute('title', expect.stringContaining('HKT'));
    expect(screen.queryByRole('alert', { name: 'Job results read' })).not.toBeInTheDocument();
    expect(JSON.parse(window.sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).scope.layers[0].structured_filters.source_site).toBe('manual');
  });

  it('retains mounted cards and freshness through pending failure and retries exact conditions with a later draft', async () => {
    const user = userEvent.setup(), pending = createDeferredSearchResponse();
    const baseFetch = globalThis.fetch.getMockImplementation();
    let searches = 0;
    globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search') && ++searches === 2
      ? pending.promise : baseFetch(url, init));
    render(<JobBrowser />);
    const card = (await screen.findAllByRole('article'))[0];
    const freshness = document.querySelector('.query-result-read-state time').dateTime;
    await user.type(screen.getByPlaceholderText('Search Job Description...'), 'Python');
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    expect(screen.getAllByRole('article')[0]).toBe(card);
    expect(screen.getByRole('region', { name: 'Job results' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('region', { name: 'Requested job search' })).toHaveTextContent('Python');
    await act(async () => pending.reject(new Error('Delivery unavailable')));
    expect(screen.getAllByRole('article')[0]).toBe(card);
    expect(document.querySelector('.query-result-read-state time').dateTime).toBe(freshness);
    expect(screen.getByRole('status', { name: 'Job results freshness' })).toHaveTextContent('Showing the last loaded results');
    await user.clear(screen.getByPlaceholderText('Search Job Description...'));
    await user.type(screen.getByPlaceholderText('Search Job Description...'), 'Later draft');
    const submitted = JSON.parse(jobSearchCalls()[1][1].body);
    await user.click(screen.getByRole('button', { name: 'Retry job results' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Requested job search' })).not.toBeInTheDocument());
    expect(JSON.parse(jobSearchCalls()[2][1].body)).toEqual(submitted);
    expect(screen.getByPlaceholderText('Search Job Description...')).toHaveValue('Later draft');
    expect(screen.getByRole('group', { name: 'Layer 1' })).toHaveTextContent('Python');
  });

  it('labels a retained successful zero separately from a later failed search', async () => {
    const user = userEvent.setup(), baseFetch = globalThis.fetch.getMockImplementation();
    let searches = 0;
    globalThis.fetch.mockImplementation((url, init) => {
      if (!String(url).endsWith('/jobs/search')) return baseFetch(url, init);
      return ++searches === 1
        ? Promise.resolve({ ok: true, json: async () => jobSearchPayload({ jobs: [], total: 0, total_pages: 0 }) })
        : Promise.reject(new Error('Replacement unavailable'));
    });
    render(<JobBrowser />);
    await screen.findByRole('heading', { name: 'No Jobs Found' });
    await user.type(screen.getByPlaceholderText('Search Job Description...'), 'Python');
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await screen.findByRole('alert', { name: 'Job results read' });
    expect(screen.getByRole('heading', { name: 'Last loaded search found no jobs' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Requested job search' })).toHaveTextContent('Search not applied');
    expect(screen.getByRole('button', { name: 'Export 0 results' })).toBeDisabled();
  });

  it('finishes an edited layer transition after explicit read recovery', async () => {
    const user = userEvent.setup(), baseFetch = globalThis.fetch.getMockImplementation();
    let searches = 0;
    globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search') && ++searches === 3
      ? Promise.reject(new Error('Save read unavailable')) : baseFetch(url, init));
    render(<JobBrowser />);
    await screen.findAllByRole('article');
    await user.type(screen.getByPlaceholderText('Search Job Description...'), 'Python');
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await user.click(await screen.findByRole('button', { name: 'Edit layer', exact: true }));
    await user.clear(screen.getByPlaceholderText('Search Job Description...'));
    await user.type(screen.getByPlaceholderText('Search Job Description...'), 'Kubernetes');
    await user.click(screen.getByRole('button', { name: 'Apply layer changes' }));
    await user.click(await screen.findByRole('button', { name: 'Retry job results' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'New search', exact: true })).toBeInTheDocument());
    expect(screen.getByRole('group', { name: 'Layer 1' })).toHaveTextContent('Kubernetes');
    expect(screen.getByPlaceholderText('Search Job Description...')).toHaveValue('');
    expect(JSON.parse(jobSearchCalls()[3][1].body)).toEqual(JSON.parse(jobSearchCalls()[2][1].body));
  });

  it('associates an invalid expression with its draft field and retains successful results without blind retry', async () => {
    const user = userEvent.setup(), baseFetch = globalThis.fetch.getMockImplementation();
    let searches = 0;
    globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search') && ++searches === 2
      ? Promise.resolve({ ok: false, status: 422, json: async () => ({ detail: { code: 'invalid_search_expression', message: 'Close the quoted phrase.' } }) })
      : baseFetch(url, init));
    render(<JobBrowser />);
    const card = (await screen.findAllByRole('article'))[0];
    const draft = screen.getByPlaceholderText('Search Job Description...');
    await user.type(draft, '"Python');
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await screen.findByRole('alert');
    expect(draft).toHaveAttribute('aria-invalid', 'true');
    expect(draft).toHaveAccessibleDescription('Close the quoted phrase.');
    expect(draft).toHaveValue('"Python');
    expect(screen.getAllByRole('article')[0]).toBe(card);
    expect(screen.getByRole('region', { name: 'Requested job search' })).toHaveTextContent('Search not applied');
    expect(screen.queryByRole('button', { name: 'Retry job results' })).not.toBeInTheDocument();
  });

  it.each(['remove', 'clear'])('finishes the original %s-layer transition on retry while preserving a later editor draft', async (action) => {
    const user = userEvent.setup(), baseFetch = globalThis.fetch.getMockImplementation();
    let searches = 0;
    globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search') && ++searches === 2
      ? Promise.reject(new Error('Layer read unavailable')) : baseFetch(url, init));
    render(<JobBrowser routeHash="#jobs?source_site=manual" />);
    await user.click(await screen.findByRole('button', { name: 'Edit layer', exact: true }));
    const draft = screen.getByPlaceholderText('Search Job Description...');
    await user.type(draft, 'Before removal');
    await user.click(screen.getByRole('button', { name: action === 'remove' ? 'Remove layer' : 'Clear all layers', exact: true }));
    await screen.findByRole('alert', { name: 'Job results read' });
    expect(screen.getByRole('group', { name: 'Layer 1' })).toBeInTheDocument();
    await user.clear(draft); await user.type(draft, 'Later editor draft');
    await user.click(screen.getByRole('button', { name: 'Retry job results', exact: true }));
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Layer 1' })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'New search', exact: true })).toBeEnabled();
    expect(draft).toHaveValue('Later editor draft');
    expect(JSON.parse(jobSearchCalls()[2][1].body)).toEqual(JSON.parse(jobSearchCalls()[1][1].body));
    expect(window.sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBeNull();
    expect(window.location.hash).toBe('#jobs');
  });

  it('offers real collection destinations only for the accepted empty Keyword corpus, despite later drafts', async () => {
    const user = userEvent.setup(), baseFetch = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search')
      ? Promise.resolve({ ok: true, json: async () => jobSearchPayload({ jobs: [], total: 0, total_pages: 0, applied_scope: JSON.parse(init.body).scope }) })
      : baseFetch(url, init));
    render(<JobBrowser />);
    const empty = await screen.findByRole('status', { name: 'Empty job results' });
    expect(empty).toHaveTextContent('No saved jobs are available to browse yet.');
    expect(within(empty).getByRole('link', { name: 'Add a Manual Job' })).toHaveAttribute('href', '#add-job');
    expect(within(empty).getByRole('link', { name: 'Open Scheduler' })).toHaveAttribute('href', '#scheduler');
    const calls = jobSearchCalls().length;
    await user.type(screen.getByRole('textbox', { name: 'Search Job Description' }), 'Unapplied Python');
    await user.selectOptions(screen.getByLabelText('Search mode'), 'semantic');
    expect(empty).toHaveTextContent('No saved jobs are available to browse yet.');
    expect(jobSearchCalls()).toHaveLength(calls);
    expect(screen.getByRole('button', { name: 'Export 0 results' })).toBeDisabled();
  });

  it('offers read-free draft focus for filtered zero without claiming an empty saved corpus', async () => {
    const user = userEvent.setup(), baseFetch = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search')
      ? Promise.resolve({ ok: true, json: async () => jobSearchPayload({ jobs: [], total: 0, total_pages: 0, applied_scope: JSON.parse(init.body).scope }) })
      : baseFetch(url, init));
    render(<JobBrowser routeHash="#jobs?source_site=manual" />);
    const empty = await screen.findByRole('status', { name: 'Empty job results' });
    expect(empty).toHaveTextContent('No jobs match the applied search.');
    expect(within(empty).queryByRole('link', { name: 'Add a Manual Job' })).not.toBeInTheDocument();
    const scope = window.sessionStorage.getItem(JOB_BROWSER_SESSION_KEY), calls = jobSearchCalls().length;
    const input = screen.getByRole('textbox', { name: 'Search Job Description' });
    await user.type(input, 'Keep later draft');
    await user.click(within(empty).getByRole('button', { name: 'Edit search draft' }));
    expect(input).toHaveFocus(); expect(input).toHaveValue('Keep later draft');
    expect(window.sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(scope);
    expect(jobSearchCalls()).toHaveLength(calls);
  });

  it.each(['semantic', 'hybrid'])('does not call an empty %s ranked set an empty corpus after draft mode changes', async mode => {
    const user = userEvent.setup(), baseFetch = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search')
      ? Promise.resolve({ ok: true, json: async () => jobSearchPayload({ jobs: [], total: 0, total_pages: 0,
        result_kind: JSON.parse(init.body).retrieval_mode === 'lexical' ? 'exhaustive' : 'ranked',
        applied_scope: JSON.parse(init.body).scope }) }) : baseFetch(url, init));
    render(<JobBrowser />);
    await screen.findByRole('status', { name: 'Empty job results' });
    await user.selectOptions(screen.getByLabelText('Search mode'), mode);
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await waitFor(() => expect(screen.getByRole('status', { name: 'Empty job results' })).toHaveTextContent('No ranked matches were returned.'));
    await user.selectOptions(screen.getByLabelText('Search mode'), 'lexical');
    const empty = screen.getByRole('status', { name: 'Empty job results' });
    expect(empty).toHaveTextContent('Choose Keyword and submit a new search to browse saved jobs.');
    expect(within(empty).queryByRole('link', { name: 'Add a Manual Job' })).not.toBeInTheDocument();
  });

  it.each(['pending', 'failure'])('keeps empty first-use guidance separate from a retained %s read', async outcome => {
    const user = userEvent.setup(), pending = createDeferredSearchResponse(), baseFetch = globalThis.fetch.getMockImplementation();
    let reads = 0;
    globalThis.fetch.mockImplementation((url, init) => !String(url).endsWith('/jobs/search') ? baseFetch(url, init)
      : ++reads === 1 ? Promise.resolve({ ok: true, json: async () => jobSearchPayload({ jobs: [], total: 0, total_pages: 0 }) }) : pending.promise);
    render(<JobBrowser />);
    await screen.findByRole('status', { name: 'Empty job results' });
    await user.type(screen.getByRole('textbox', { name: 'Search Job Description' }), 'Python');
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    if (outcome === 'failure') await act(async () => pending.reject(new Error('Controlled replacement failure')));
    const empty = screen.getByRole('status', { name: 'Empty job results' });
    expect(empty).toHaveTextContent('Last loaded search found no jobs');
    expect(empty).toHaveTextContent(outcome === 'pending' ? 'Updating results.' : 'The latest search did not succeed.');
    expect(within(empty).queryByRole('link', { name: 'Add a Manual Job' })).not.toBeInTheDocument();
    expect(within(empty).queryByRole('button', { name: 'Edit search draft' })).not.toBeInTheDocument();
    if (outcome === 'pending') await act(async () => pending.resolve(jobSearchPayload({ jobs: [], total: 0, total_pages: 0, applied_scope: JSON.parse(jobSearchCalls().at(-1)[1].body).scope })));
  });

  it.each([
    ['current', 'AI analysis matches saved job facts'],
    ['stale', 'AI analysis may be out of date'],
    ['not_enriched', 'No saved AI analysis yet'],
    [null, 'AI analysis status unavailable'],
    ['future_status', 'AI analysis status unavailable'],
  ])('shows authoritative card AI freshness %s without inferring queue or posting states', async (freshness, label) => {
    const baseFetch = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search')
      ? Promise.resolve({ ok: true, json: async () => jobSearchPayload({ jobs: [{
        ...productFixture.job_search.jobs[0], job_intelligence_freshness: freshness,
        ai_enriched_at: '2026-10-09T01:00:00', is_expired: true,
      }], total: 1, total_pages: 1 }) }) : baseFetch(url, init));
    render(<JobBrowser />);
    const card = await screen.findByRole('article');
    expect(within(card).getByText(label)).toBeVisible();
    expect(card).not.toHaveTextContent('Queued');
    expect(card).not.toHaveTextContent('Expired');
  });

  it('announces an empty job result list', async () => {
    globalThis.fetch = vi.fn(() => Promise.resolve({
      ok: true,
      json: () => Promise.resolve({
        ...productFixture.job_search,
        jobs: [],
        total: 0,
        total_pages: 0,
      }),
    }));

    renderWithFilters(<JobBrowser />);

    await screen.findByRole('heading', { name: 'No Jobs Found' });
    expect(screen.getByRole('status', { name: 'Empty job results' })).toHaveTextContent('No Jobs Found');
  });

  it.each(['remove', 'clear'].flatMap(action => ['success', 'failure'].flatMap(outcome => ['owner', 'adjacent', 'surviving', 'filters'].map(move => [action, outcome, move]))))('layer focus: %s %s settles the actual %s owner', async (action, outcome, move) => {
    const scope = { layers: [
      { client_id: 'focus-root', text_expression: 'Python', structured_filters: {} },
      { client_id: 'focus-refine', text_expression: 'Docker', structured_filters: {} },
    ] };
    sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, JSON.stringify({ version: 1, retrieval_mode: 'lexical', scope }));
    const user = userEvent.setup(); render(<JobBrowser />); await screen.findByRole('group', { name: 'Layer 2' });
    const input = screen.getByRole('textbox', { name: 'Search Job Description' }); await user.type(input, 'Later Rust');
    const pending = createDeferredSearchResponse(), baseFetch = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search') ? pending.promise : baseFetch(url, init));
    const root = screen.getByRole('group', { name: 'Layer 1' }), refine = screen.getByRole('group', { name: 'Layer 2' });
    const owner = action === 'remove' ? within(root).getByRole('button', { name: 'Remove layer' }) : screen.getByRole('button', { name: 'Clear all layers' });
    await user.click(owner);
    expect(owner).toHaveFocus(); expect(owner).not.toBeDisabled(); expect(owner).toHaveAttribute('aria-disabled', 'true');
    expect(owner).toHaveAttribute('aria-busy', 'true'); expect(input).toHaveAttribute('readonly');
    const calls = jobSearchCalls().length, request = JSON.parse(jobSearchCalls().at(-1)[1].body);
    for (const button of [owner, within(root).getByRole('button', { name: 'Edit layer' }), within(refine).getByRole('button', { name: 'Remove layer' }), screen.getByRole('button', { name: 'Clear all layers' })]) fireEvent.click(button);
    expect(jobSearchCalls()).toHaveLength(calls); expect(input).toHaveValue('Later Rust');
    const actualOwner = move === 'adjacent' ? within(root).getByRole('button', { name: 'Edit layer' })
      : move === 'surviving' ? within(refine).getByRole('button', { name: 'Edit layer' })
        : move === 'filters' ? screen.getByRole('button', { name: 'Filters', exact: true }) : owner;
    actualOwner.focus();
    await act(async () => outcome === 'success' ? pending.resolve(jobSearchPayload({ applied_scope: request.scope })) : pending.reject(new Error('Layer delivery unavailable')));
    const removedOwner = outcome === 'success' && move !== 'filters' && !(action === 'remove' && move === 'surviving');
    expect(removedOwner ? input : actualOwner).toHaveFocus(); expect(input).not.toHaveAttribute('readonly');
    expect(input).toHaveValue(outcome === 'success' && action === 'clear' ? '' : 'Later Rust');
    expect(request.scope.layers.map(layer => layer.client_id)).toEqual(action === 'remove' ? ['focus-refine'] : []);
    expect(screen.queryAllByRole('group', { name: /^Layer \d$/ })).toHaveLength(outcome === 'failure' ? 2 : action === 'remove' ? 1 : 0);
  });

  it.each(['remove', 'clear'])('layer focus: same-tick %s rejects other layer actions before loading renders', async action => {
    const scope = { layers: [{ client_id: 'focus-root', text_expression: 'Python', structured_filters: {} }] };
    sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, JSON.stringify({ version: 1, retrieval_mode: 'lexical', scope }));
    render(<JobBrowser />); await screen.findByRole('group', { name: 'Layer 1' });
    const pending = createDeferredSearchResponse(), baseFetch = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search') ? pending.promise : baseFetch(url, init));
    const clear = screen.getByRole('button', { name: 'Clear all layers' }), remove = screen.getByRole('button', { name: 'Remove layer' });
    const edit = screen.getByRole('button', { name: 'Edit layer' }), calls = jobSearchCalls().length;
    act(() => { (action === 'remove' ? remove : clear).click(); clear.click(); remove.click(); edit.click(); });
    expect(jobSearchCalls()).toHaveLength(calls + 1); expect(screen.getByRole('textbox', { name: 'Search Job Description' })).toHaveValue('');
    await act(async () => pending.resolve(jobSearchPayload({ applied_scope: { layers: [] } })));
  });

  it.each(['remove', 'clear'].flatMap(action => ['success', 'failure'].flatMap(outcome => [true, false].map(owned => [action, outcome, owned]))))('result retry focus: %s %s respects owned=%s and original options', async (action, outcome, owned) => {
    const scope = { layers: [
      { client_id: 'retry-root', text_expression: 'Python', structured_filters: {} },
      { client_id: 'retry-refine', text_expression: 'Docker', structured_filters: {} },
    ] };
    sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, JSON.stringify({ version: 1, retrieval_mode: 'lexical', scope }));
    const user = userEvent.setup(); render(<JobBrowser />); await screen.findByRole('group', { name: 'Layer 2' });
    const originalSession = sessionStorage.getItem(JOB_BROWSER_SESSION_KEY), first = createDeferredSearchResponse();
    const baseFetch = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search') ? first.promise : baseFetch(url, init));
    const button = action === 'remove' ? within(screen.getByRole('group', { name: 'Layer 1' })).getByRole('button', { name: 'Remove layer' }) : screen.getByRole('button', { name: 'Clear all layers' });
    await user.click(button); await act(async () => first.reject(new Error('Original result read unavailable')));
    const retry = await screen.findByRole('button', { name: 'Retry job results', exact: true });
    const originalBody = jobSearchCalls().at(-1)[1].body, input = screen.getByRole('textbox', { name: 'Search Job Description' });
    await user.type(input, 'Later Rust'); await user.selectOptions(screen.getByLabelText('Search mode'), 'semantic');
    const pending = createDeferredSearchResponse();
    globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search') ? pending.promise : baseFetch(url, init));
    const filters = screen.getByRole('button', { name: 'Filters', exact: true });
    if (owned) await user.click(retry); else { filters.focus(); fireEvent.click(retry); }
    expect(owned ? input : filters).toHaveFocus(); expect(input).toHaveAttribute('readonly');
    expect(jobSearchCalls().at(-1)[1].body).toBe(originalBody);
    const calls = jobSearchCalls().length; fireEvent.keyDown(input, { key: 'Enter' }); expect(jobSearchCalls()).toHaveLength(calls);
    const request = JSON.parse(originalBody);
    await act(async () => outcome === 'success' ? pending.resolve(jobSearchPayload({ applied_scope: request.scope })) : pending.reject(new Error('Retry result read unavailable')));
    expect(owned ? input : filters).toHaveFocus(); expect(input).toHaveValue('Later Rust'); expect(input).not.toHaveAttribute('readonly');
    expect(screen.getByLabelText('Search mode')).toHaveValue('semantic');
    if (outcome === 'failure') expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(originalSession);
    else if (action === 'clear') expect(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBeNull();
    else expect(JSON.parse(sessionStorage.getItem(JOB_BROWSER_SESSION_KEY))).toEqual(expect.objectContaining({ retrieval_mode: 'lexical', scope: request.scope }));
    expect(screen.queryAllByRole('group', { name: /^Layer \d$/ })).toHaveLength(outcome === 'failure' ? 2 : action === 'remove' ? 1 : 0);
  });

  it('result retry focus: rejects duplicate same-tick retries before the error owner unmounts', async () => {
    const scope = { layers: [{ client_id: 'retry-root', text_expression: 'Python', structured_filters: {} }] };
    sessionStorage.setItem(JOB_BROWSER_SESSION_KEY, JSON.stringify({ version: 1, retrieval_mode: 'lexical', scope }));
    const user = userEvent.setup(); render(<JobBrowser />); await screen.findByRole('group', { name: 'Layer 1' });
    const first = createDeferredSearchResponse(), baseFetch = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search') ? first.promise : baseFetch(url, init));
    await user.click(screen.getByRole('button', { name: 'Remove layer' })); await act(async () => first.reject(new Error('Read unavailable')));
    const retry = await screen.findByRole('button', { name: 'Retry job results', exact: true }); retry.focus();
    const pending = createDeferredSearchResponse(), calls = jobSearchCalls().length;
    globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search') ? pending.promise : baseFetch(url, init));
    act(() => { retry.click(); retry.click(); }); expect(jobSearchCalls()).toHaveLength(calls + 1);
    expect(screen.getByRole('textbox', { name: 'Search Job Description' })).toHaveFocus();
    await act(async () => pending.resolve(jobSearchPayload({ applied_scope: { layers: [] } })));
  });

  it('draft focus: clears only draft text into the input without searching or changing applied results', async () => {
    const user = userEvent.setup(); render(<JobBrowser />);
    await screen.findAllByRole('article');
    const input = screen.getByRole('textbox', { name: 'Search Job Description' });
    await user.type(input, 'Python'); await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await screen.findByRole('group', { name: 'Layer 1' });
    const scope = window.sessionStorage.getItem(JOB_BROWSER_SESSION_KEY), calls = jobSearchCalls().length;
    await user.type(input, 'Later draft');
    await user.click(screen.getByRole('button', { name: 'Clear draft text' }));
    expect(input).toHaveFocus(); expect(input).toHaveValue('');
    expect(jobSearchCalls()).toHaveLength(calls);
    expect(window.sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(scope);
    expect(screen.getByRole('group', { name: 'Layer 1' })).toHaveTextContent('Python');
  });

  it('draft focus: discard returns to Description and preserves applied search without a request', async () => {
    const user = userEvent.setup(); render(<JobBrowser />); await screen.findAllByRole('article');
    const input = screen.getByRole('textbox', { name: 'Search Job Description' });
    await user.type(input, 'Python'); await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await user.click(await screen.findByRole('button', { name: 'Edit layer', exact: true }));
    await user.type(input, ' changed'); await user.selectOptions(screen.getByLabelText('Search mode'), 'semantic');
    const calls = jobSearchCalls().length, scope = window.sessionStorage.getItem(JOB_BROWSER_SESSION_KEY);
    await user.click(screen.getByRole('button', { name: 'Discard draft', exact: true }));
    expect(input).toHaveFocus(); expect(input).toHaveValue('');
    expect(screen.getByLabelText('Search mode')).toHaveValue('lexical');
    expect(jobSearchCalls()).toHaveLength(calls); expect(window.sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(scope);
  });

  it.each(['button', 'Enter'].flatMap(trigger => ['success', 'failure'].map(outcome => [trigger, outcome])))('draft focus: %s submission stays focused through pending %s and rejects repeated activation', async (trigger, outcome) => {
    const user = userEvent.setup(), pending = createDeferredSearchResponse();
    render(<JobBrowser />); const card = (await screen.findAllByRole('article'))[0];
    const baseFetch = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search') ? pending.promise : baseFetch(url, init));
    const input = screen.getByRole('textbox', { name: 'Search Job Description' });
    await user.type(input, 'Python'); const button = screen.getByRole('button', { name: 'New search', exact: true });
    if (trigger === 'Enter') await user.keyboard('{Enter}'); else await user.click(button);
    const owner = trigger === 'Enter' ? input : button;
    expect(owner).toHaveFocus(); expect(input).toHaveAttribute('readonly');
    expect(button).toHaveAttribute('aria-disabled', 'true'); expect(button).toHaveAttribute('aria-busy', 'true');
    const calls = jobSearchCalls().length, request = JSON.parse(jobSearchCalls().at(-1)[1].body);
    fireEvent.click(button); fireEvent.keyDown(input, { key: 'Enter' });
    expect(jobSearchCalls()).toHaveLength(calls); expect(request.scope.layers[0].text_expression).toBe('Python');
    expect(screen.getAllByRole('article')[0]).toBe(card);
    await act(async () => outcome === 'success'
      ? pending.resolve(jobSearchPayload({ applied_scope: request.scope })) : pending.reject(new Error('Actual delivery unavailable')));
    expect(owner).toHaveFocus(); expect(input).not.toHaveAttribute('readonly');
    if (outcome === 'success') expect(screen.getByRole('group', { name: 'Layer 1' })).toHaveTextContent('Python');
    else { expect(input).toHaveValue('Python'); expect(screen.getAllByRole('article')[0]).toBe(card); }
  });

  it.each(['narrow', 'edit'].flatMap(action => [false, true].map(move => [action, move])))('draft focus: successful %s hands off only its own disappearing action (move=%s)', async (action, move) => {
    const user = userEvent.setup(); render(<JobBrowser />); await screen.findAllByRole('article');
    const input = screen.getByRole('textbox', { name: 'Search Job Description' });
    await user.type(input, 'Python'); await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await screen.findByRole('group', { name: 'Layer 1' });
    const firstId = JSON.parse(jobSearchCalls().at(-1)[1].body).scope.layers[0].client_id;
    if (action === 'edit') { await user.click(screen.getByRole('button', { name: 'Edit layer', exact: true })); await user.clear(input); }
    await user.type(input, 'Kubernetes');
    const pending = createDeferredSearchResponse(), baseFetch = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search') ? pending.promise : baseFetch(url, init));
    const owner = screen.getByRole('button', { name: action === 'edit' ? 'Apply layer changes' : 'Narrow current results', exact: true });
    await user.click(owner); expect(owner).toHaveFocus(); expect(owner).toHaveAttribute('aria-disabled', 'true');
    const request = JSON.parse(jobSearchCalls().at(-1)[1].body), calls = jobSearchCalls().length;
    fireEvent.click(owner); expect(jobSearchCalls()).toHaveLength(calls);
    const deliberate = screen.getByRole('button', { name: 'Filters', exact: true }); if (move) deliberate.focus();
    await act(async () => pending.resolve(jobSearchPayload({ applied_scope: request.scope })));
    expect(move ? deliberate : input).toHaveFocus(); expect(input).toHaveValue('');
    expect(request.scope.layers).toHaveLength(action === 'edit' ? 1 : 2);
    expect(request.scope.layers[0].client_id).toBe(firstId);
    expect(request.scope.layers.at(-1).text_expression).toBe('Kubernetes');
  });

  it.each(['Narrow current results', 'Discard draft'].flatMap(target => ['success', 'failure'].map(outcome => [target, outcome])))('draft focus adjacent: pending %s recovers only when %s makes it unavailable', async (target, outcome) => {
    const user = userEvent.setup(), pending = createDeferredSearchResponse();
    render(<JobBrowser />); await screen.findAllByRole('article');
    const baseFetch = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((url, init) => String(url).endsWith('/jobs/search') ? pending.promise : baseFetch(url, init));
    const input = screen.getByRole('textbox', { name: 'Search Job Description' });
    await user.type(input, 'Python'); await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    const adjacent = screen.getByRole('button', { name: target, exact: true }); adjacent.focus(); expect(adjacent).toHaveFocus();
    const request = JSON.parse(jobSearchCalls().at(-1)[1].body);
    await act(async () => outcome === 'success' ? pending.resolve(jobSearchPayload({ applied_scope: request.scope })) : pending.reject(new Error('Delivery unavailable')));
    expect(outcome === 'failure' && target === 'Discard draft' ? adjacent : input).toHaveFocus();
    expect(jobSearchCalls()).toHaveLength(2);
  });

  it('draft focus: a routed Source narrows through its own accepted hash change without losing focus', async () => {
    window.history.replaceState(null, '', '#jobs?source_site=manual');
    const user = userEvent.setup(); render(<JobBrowser routeHash="#jobs?source_site=manual" />);
    await screen.findByRole('group', { name: 'Layer 1' });
    const input = screen.getByRole('textbox', { name: 'Search Job Description' });
    await user.type(input, 'Python'); await user.click(screen.getByRole('button', { name: 'Narrow current results', exact: true }));
    await screen.findByRole('group', { name: 'Layer 2' }); expect(input).toHaveFocus();
    expect(window.location.hash).toBe('#jobs');
    const scope = JSON.parse(jobSearchCalls().at(-1)[1].body).scope;
    expect(scope.layers[0].structured_filters.source_site).toBe('manual'); expect(scope.layers[1].text_expression).toBe('Python');
  });

  it.each(['posted_date_from', 'posted_date_to'])('calendar recovery: blocks invalid %s and preserves applied reads until explicit repair submission', async field => {
    const user = userEvent.setup(); render(<JobBrowser />); await screen.findAllByRole('article');
    const input = screen.getByRole('textbox', { name: 'Search Job Description' });
    await user.type(input, 'Python'); await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await screen.findByRole('group', { name: 'Layer 1' });
    const saved = window.sessionStorage.getItem(JOB_BROWSER_SESSION_KEY);
    const calls = jobSearchCalls().length;
    const toggle = screen.getByRole('button', { name: 'Filters', exact: true }); await user.click(toggle);
    const endpoint = screen.getByLabelText(field === 'posted_date_from' ? 'Date From' : 'Date To');
    const other = screen.getByLabelText(field === 'posted_date_from' ? 'Date To' : 'Date From');
    fireEvent.change(endpoint, { target: { value: '10000-01-01' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Posting dates must be valid calendar dates from 0001-01-01 to 9999-12-31.');
    expect(endpoint).toHaveAttribute('aria-invalid', 'true');
    expect(other).not.toHaveAttribute('aria-invalid');
    for (const date of [endpoint, other]) {
      expect(date).toHaveAttribute('min', '0001-01-01');
      expect(date).toHaveAttribute('max', '9999-12-31');
    }
    expect(screen.getByRole('button', { name: 'New search', exact: true })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Narrow current results', exact: true })).toBeDisabled();
    fireEvent.keyDown(input, { key: 'Enter' });
    await user.click(toggle);
    await user.click(screen.getByRole('button', { name: 'Correct range', exact: true }));
    expect(endpoint).toHaveFocus(); expect(endpoint).toHaveValue('10000-01-01');
    expect(endpoint).toHaveAccessibleDescription(/Posting dates must be valid calendar dates/);
    expect(jobSearchCalls()).toHaveLength(calls);
    expect(window.sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(saved);
    expect(screen.getByRole('group', { name: 'Layer 1' })).toHaveTextContent('Python');
    fireEvent.change(endpoint, { target: { value: field === 'posted_date_from' ? '0001-01-01' : '9999-12-31' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(endpoint).not.toHaveAttribute('aria-invalid');
    expect(endpoint).toHaveAttribute('aria-describedby', 'posting-window-help');
    expect(jobSearchCalls()).toHaveLength(calls);
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(calls + 1));
    expect(JSON.parse(jobSearchCalls().at(-1)[1].body).scope.layers[0].structured_filters[field]).toBe(field === 'posted_date_from' ? '0001-01-01' : '9999-12-31');
  });

  it('range recovery: expands Filters, focuses exact invalid fields and reveals the next range after repair', async () => {
    const user = userEvent.setup(); render(<JobBrowser />); await screen.findAllByRole('article');
    const input = screen.getByRole('textbox', { name: 'Search Job Description' });
    await user.type(input, 'Python'); await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await screen.findByRole('group', { name: 'Layer 1' });
    const storedScope = window.sessionStorage.getItem(JOB_BROWSER_SESSION_KEY);
    const calls = jobSearchCalls().length;

    const toggle = screen.getByRole('button', { name: 'Filters', exact: true });
    await user.click(toggle);
    const dateFrom = screen.getByLabelText('Date From');
    const dateTo = screen.getByLabelText('Date To');
    const experienceFrom = screen.getByLabelText('Job experience from');
    const experienceTo = screen.getByLabelText('Job experience to');
    await user.type(dateFrom, '2026-10-16'); await user.type(dateTo, '2026-10-15');
    await user.type(experienceFrom, '5'); await user.type(experienceTo, '3');
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Date from must be on or before date to.');
    expect(dateFrom).toHaveAttribute('aria-invalid', 'true');
    expect(dateTo).toHaveAttribute('aria-invalid', 'true');
    expect(dateFrom).toHaveAccessibleDescription(/Based on the job post calendar date/i);
    expect(dateFrom).toHaveAccessibleDescription(/Date from must be on or before date to/);
    expect(experienceFrom).not.toHaveAttribute('aria-invalid');
    expect(experienceTo).not.toHaveAttribute('aria-invalid');

    await user.click(toggle);
    await user.click(screen.getByRole('button', { name: 'Correct range', exact: true }));
    expect(dateFrom).toHaveFocus(); expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(dateFrom).toHaveAttribute('aria-describedby', 'posting-window-help job-browser-range-error');
    await user.clear(dateTo); await user.type(dateTo, '2026-10-17');
    expect(screen.getByRole('alert')).toHaveTextContent('Experience from must be on or before experience to.');
    expect(dateFrom).not.toHaveAttribute('aria-invalid'); expect(dateTo).not.toHaveAttribute('aria-invalid');
    expect(experienceFrom).toHaveAttribute('aria-invalid', 'true');
    expect(experienceTo).toHaveAttribute('aria-invalid', 'true');
    expect(experienceFrom).toHaveAttribute('aria-describedby', 'job-browser-range-error');
    await user.click(screen.getByRole('button', { name: 'Correct range', exact: true }));
    expect(experienceFrom).toHaveFocus();
    await user.clear(experienceTo); await user.type(experienceTo, '8');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    for (const field of [dateFrom, dateTo, experienceFrom, experienceTo]) {
      expect(field).not.toHaveAttribute('aria-invalid');
      expect(field).not.toHaveAttribute('aria-describedby', 'job-browser-range-error');
    }
    expect(jobSearchCalls()).toHaveLength(calls);
    expect(window.sessionStorage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(storedScope);
    expect(screen.getByRole('group', { name: 'Layer 1' })).toHaveTextContent('Python');
  });
});
