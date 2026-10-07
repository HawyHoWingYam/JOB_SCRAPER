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
      (option) => ({ ...option, id: option.code, count: 2 }),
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
    window.location.hash = '#jobs';
    window.sessionStorage.clear();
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
      if (path === `/api/jobs/${first.id}/similar`) return Promise.resolve({ ok: true, json: async () => ({ recommendations: [] }) });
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
      expect(screen.getByRole('heading', { name: 'Job Browser' })).toHaveFocus();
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
      if (path === `/api/jobs/${first.id}/similar`) return Promise.resolve({ ok: true, json: async () => ({ result_source: 'ai_ranked', recommendations: [{ id: 'peer', title: 'Related Peer', company_name: 'Peer Company', reason: 'Saved reason' }] }) });
      if (path === '/api/jobs/peer') return Promise.resolve({ ok: true, json: async () => ({ ...productFixture.job_detail, id: 'peer', title: 'Related Peer' }) });
      if (path === '/api/jobs/peer/similar') return Promise.resolve({ ok: true, json: async () => ({ recommendations: [] }) });
      if (path === '/api/jobs/search/export') return Promise.resolve({ ok: true, blob: async () => new Blob(['current applied scope']) });
      return baseFetch(input, init);
    });
    renderWithFilters(<JobBrowser />);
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
    renderWithFilters(<JobBrowser routeHash="#jobs" />);
    await waitFor(() => expect(jobSearchCalls()).toHaveLength(3));
    expect(JSON.parse(jobSearchCalls()[2][1].body).scope).toEqual(applied.scope);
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
    const request = JSON.parse(jobSearchCalls()[0][1].body);
    expect(request.page).toBe(1);
    expect(request.include_facets).toBe(false);
    expect(request.scope.layers).toHaveLength(2);
    expect(request.scope.layers[0]).toEqual(expect.objectContaining({
      client_id: 'root',
      text_expression: 'platform',
    }));
    expect(await screen.findByText('Layer 2')).toBeInTheDocument();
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
    api.fetchCapabilities.mockRejectedValueOnce(new Error('Capabilities offline'));
    const pending = {};
    api.fetchCapabilities.mockImplementationOnce(({ signal }) => {
      pending.signal = signal;
      return new Promise(resolve => { pending.resolve = resolve; });
    });
    const view = render(<JobBrowser />);
    await screen.findByRole('article', { name: 'Platform Engineer at Fixture Company' });
    expect(screen.getByRole('alert', { name: 'Search availability' })).toHaveTextContent('Capabilities offline');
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
    expect(await screen.findByRole('alert')).toHaveTextContent('Facet service offline');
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
      if (String(url).endsWith('/jobs/search') && failSearch) return Promise.resolve({ ok: false, status: 503, json: async () => ({ detail: 'Search unavailable for this attempt' }) });
      return String(url).endsWith('/jobs/search/export')
        ? Promise.resolve({ ok: false, status: 422, json: async () => ({ detail: {
          code: 'job_search_export_too_large', message: 'Collection grew. Narrow the scope before exporting.',
          details: { max_rows: 10000, total: 10001 },
        } }) }) : baseFetch(url, init);
    });
    render(<JobBrowser />);
    await screen.findAllByRole('article');
    await user.click(screen.getByRole('button', { name: /^Export \d+ results$/ }));
    expect(await screen.findByRole('alert', { name: 'CSV export' })).toHaveTextContent('10,000');
    expect(screen.getByRole('button', { name: /^Export \d+ results$/ })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Open export filters' }));
    await user.type(screen.getByPlaceholderText('Search Job Description...'), 'Python');
    failSearch = true;
    await user.click(screen.getByRole('button', { name: 'New search', exact: true }));
    await screen.findByText(/Could not update results: Search unavailable for this attempt/);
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
    let attempt = 0;
    const baseFetch = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((url, init) => {
      if (!String(url).endsWith('/jobs/search/export')) return baseFetch(url, init);
      attempt += 1;
      if (attempt > 1) return Promise.resolve({ ok: true, blob: async () => new Blob(['job_id\ncurrent']) });
      pendingSignal = init.signal;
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
      expect(screen.getByRole('alert')).toHaveTextContent(/timed out/i);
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
});
