import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import CompaniesPage from './CompaniesPage';

function mockJsonResponse(payload) {
  return Promise.resolve({
    ok: true,
    json: async () => payload,
  });
}

function mockDelayedJsonResponse(payload, delayMs) {
  return Promise.resolve({
    ok: true,
    json: () =>
      new Promise((resolve) => {
        setTimeout(() => resolve(payload), delayMs);
      }),
  });
}

function buildCompaniesPayload(items, page = 1, total = items.length, pageSize = 25) {
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
  return {
    items,
    total,
    page,
    page_size: pageSize,
    total_pages: totalPages,
  };
}

describe('CompaniesPage', () => {
  let companyPages;
  let currentRunResponses;
  let runResponsesById;
  let runItemsById;
  let createdRunResponse;
  let companyRequests;
  let createdRunCalls;
  let createdRunBodies;
  let webSearchCapability;

  beforeEach(() => {
    companyPages = {
      'status=pending&q=&page=1&page_size=25': buildCompaniesPayload(
        [
          {
            id: 'company-1',
            company_id: 'company-1',
            name: 'Acme Health',
            industry: 'Healthcare',
            location: 'Hong Kong',
            ai_description: null,
          },
          {
            id: 'company-3',
            company_id: 'company-3',
            name: 'Cyan Retail',
            industry: 'Retail',
            location: 'Kowloon',
            ai_description: null,
          },
        ],
        1,
        30,
      ),
      'status=all&q=beta&page=1&page_size=25': buildCompaniesPayload(
        [
          {
            id: 'company-2',
            company_id: 'company-2',
            name: 'Beta Logistics',
            industry: 'Logistics',
            location: 'Tsuen Wan',
            ai_description: 'Regional logistics operator focused on supply chain roles.',
          },
        ],
        1,
        1,
      ),
      'status=pending&q=&page=2&page_size=25': buildCompaniesPayload(
        [
          {
            id: 'company-26',
            company_id: 'company-26',
            name: 'Zulu Health',
            industry: 'Healthcare',
            location: 'Sha Tin',
            ai_description: null,
          },
        ],
        2,
        30,
      ),
      'status=pending&q=&page=1&page_size=25#after-run': buildCompaniesPayload(
        [
          {
            id: 'company-1',
            company_id: 'company-1',
            name: 'Acme Health',
            industry: 'Healthcare',
            location: 'Hong Kong',
            ai_description: 'Acme Health AI summary',
          },
        ],
        1,
        1,
      ),
    };
    currentRunResponses = [null];
    runResponsesById = {};
    runItemsById = {};
    createdRunResponse = {
      id: 'run-1',
      status: 'pending',
      total_items: 2,
      pending_items: 2,
      completed_items: 0,
      failed_items: 0,
      current_company_name: null,
      error_message: null,
      started_at: null,
      completed_at: null,
      created_at: '2026-04-19T10:00:00Z',
    };
    companyRequests = [];
    createdRunCalls = 0;
    createdRunBodies = [];
    webSearchCapability = {
      available: true,
      reason: null,
      last_test_status: 'passed',
    };

    globalThis.fetch = vi.fn((input, init = {}) => {
      const url = new URL(String(input), 'http://localhost');

      if (url.pathname === '/api/companies' && (!init.method || init.method === 'GET')) {
        const key = [
          `status=${url.searchParams.get('status') || ''}`,
          `q=${url.searchParams.get('q') || ''}`,
          `page=${url.searchParams.get('page') || ''}`,
          `page_size=${url.searchParams.get('page_size') || ''}`,
        ].join('&');
        companyRequests.push(key);
        const payload = companyPages[key];
        if (!payload) {
          return Promise.reject(new Error(`Unhandled companies query: ${key}`));
        }
        return mockJsonResponse(payload);
      }

      if (url.pathname === '/api/companies/enrichment-runs/current' && (!init.method || init.method === 'GET')) {
        const payload = currentRunResponses.length > 1
          ? currentRunResponses.shift()
          : currentRunResponses[0];
        return mockJsonResponse(payload);
      }

      if (url.pathname === '/api/capabilities' && (!init.method || init.method === 'GET')) {
        return mockJsonResponse({
          ai: {
            companies: {
              web_search: webSearchCapability,
            },
          },
        });
      }

      if (url.pathname === '/api/companies/enrichment-runs' && init.method === 'POST') {
        createdRunCalls += 1;
        createdRunBodies.push(JSON.parse(init.body));
        return mockJsonResponse(createdRunResponse);
      }

      if (url.pathname.startsWith('/api/companies/enrichment-runs/') && (!init.method || init.method === 'GET')) {
        if (url.pathname.endsWith('/items')) {
          const runId = url.pathname.split('/').at(-2);
          return mockJsonResponse({
            items: runItemsById[runId] || [],
          });
        }
        const runId = url.pathname.split('/').at(-1);
        const responses = runResponsesById[runId];
        if (!responses || responses.length === 0) {
          return Promise.reject(new Error(`Unhandled run poll for ${runId}`));
        }
        const payload = responses.length > 1 ? responses.shift() : responses[0];
        return mockJsonResponse(payload);
      }

      return Promise.reject(new Error(`Unhandled fetch: ${url.pathname}`));
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('discards an obsolete list response after a newer load succeeds', async () => {
    const originalFetch = globalThis.fetch.getMockImplementation();
    let release;
    let requests = 0;
    const obsolete = new Promise((resolve) => { release = resolve; });
    globalThis.fetch.mockImplementation((input, init) => {
      if (new URL(String(input), 'http://localhost').pathname === '/api/companies') {
        requests += 1;
        if (requests === 1) return obsolete;
      }
      return originalFetch(input, init);
    });
    render(<StrictMode><CompaniesPage /></StrictMode>);
    expect(await screen.findByText('Acme Health')).toBeVisible();
    await act(async () => {
      release(await mockJsonResponse(buildCompaniesPayload([
        { id: 'obsolete', name: 'Late Company' },
      ])));
    });
    expect(screen.queryByText('Late Company')).not.toBeInTheDocument();
    expect(screen.getByText('Acme Health')).toBeVisible();
  });

  it('cancels all initial reads on navigation', () => {
    const signals = [];
    globalThis.fetch = vi.fn((_input, init = {}) => {
      signals.push(init.signal);
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => {
          reject(new DOMException('Cancelled', 'AbortError'));
        });
      });
    });
    const { unmount } = render(<CompaniesPage />);
    unmount();
    expect(signals).toHaveLength(3);
    expect(signals.every((signal) => signal?.aborted)).toBe(true);
  });

  it('shows list loading and failure separately from an empty successful search', async () => {
    const originalFetch = globalThis.fetch.getMockImplementation();
    let fail;
    globalThis.fetch.mockImplementation((input, init) => {
      if (new URL(String(input), 'http://localhost').pathname === '/api/companies') {
        return new Promise((_resolve, reject) => { fail = () => reject(new Error('Company list unavailable')); });
      }
      return originalFetch(input, init);
    });
    const user = userEvent.setup();
    render(<CompaniesPage />);
    expect(screen.getByText('Loading companies...')).toBeVisible();
    expect(screen.queryByText('No companies matched the current query.')).not.toBeInTheDocument();
    fail();
    expect(await screen.findByRole('alert')).toHaveTextContent('Company list unavailable');
    expect(screen.queryByText('No companies matched the current query.')).not.toBeInTheDocument();
    companyPages['status=pending&q=&page=1&page_size=25'] = buildCompaniesPayload([]);
    globalThis.fetch.mockImplementation(originalFetch);
    await user.click(screen.getByRole('button', { name: 'Search', exact: true }));
    expect(await screen.findByText('No companies matched the current query.')).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('defaults to pending companies with server-side pagination', async () => {
    render(<CompaniesPage />);

    expect(await screen.findByRole('heading', { name: /companies/i })).toBeInTheDocument();
    expect(companyRequests[0]).toBe('status=pending&q=&page=1&page_size=25');
    expect(screen.getByRole('option', { name: /needs ai/i })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /ai ready/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /generate missing descriptions/i })).toBeInTheDocument();
    expect(screen.getByText('Acme Health')).toBeInTheDocument();
    expect(screen.getByText('Cyan Retail')).toBeInTheDocument();
    expect(screen.getByText(/page 1 of 2/i)).toBeInTheDocument();
    expect(screen.getByText(/descriptions ready on page/i)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /use web search for this run/i })).not.toBeChecked();
  });

  it('sends Web Search only when explicitly enabled for the Company run', async () => {
    const user = userEvent.setup();
    createdRunResponse.web_search_enabled = true;
    runResponsesById['run-1'] = [
      {
        ...createdRunResponse,
        status: 'running',
        pending_items: 2,
        started_at: '2026-04-19T10:00:00Z',
      },
    ];
    render(<CompaniesPage />);

    const searchOption = await screen.findByRole('checkbox', {
      name: /use web search for this run/i,
    });
    await waitFor(() => expect(searchOption).toBeEnabled());
    await user.click(searchOption);
    await user.click(screen.getByRole('button', { name: /generate missing descriptions/i }));

    expect(createdRunBodies).toEqual([{
      web_search_enabled: true,
      mode: 'generate_missing',
      requested_limit: 50,
      regenerate_confirmed: false,
    }]);
    expect(await screen.findByText(/^web search enabled$/i)).toBeInTheDocument();
  });

  it('accepts an operator-entered run size without a product maximum', async () => {
    const user = userEvent.setup();
    runResponsesById['run-1'] = [{
      ...createdRunResponse,
      status: 'running',
      started_at: '2026-04-19T10:00:00Z',
    }];
    render(<CompaniesPage />);

    const runSize = await screen.findByLabelText(/run size/i);
    expect(runSize).toHaveValue(50);
    expect(runSize).not.toHaveAttribute('max');
    expect(runSize).toHaveAccessibleDescription(
      /50 is a safe default, not a maximum.*eligible companies/i,
    );
    await user.clear(runSize);
    await user.type(runSize, '100000');
    await user.click(screen.getByRole('button', { name: /generate missing descriptions/i }));

    expect(createdRunBodies).toEqual([{
      web_search_enabled: false,
      mode: 'generate_missing',
      requested_limit: 100000,
      regenerate_confirmed: false,
    }]);
  });

  it('requires confirmation before submitting a Regenerate run', async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, 'confirm')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    createdRunResponse = {
      ...createdRunResponse,
      mode: 'regenerate_existing',
      requested_limit: 73,
    };
    runResponsesById['run-1'] = [{
      ...createdRunResponse,
      status: 'running',
      started_at: '2026-04-19T10:00:00Z',
    }];
    render(<CompaniesPage />);

    await user.selectOptions(await screen.findByLabelText(/mode/i), 'regenerate_existing');
    const runSize = screen.getByLabelText(/run size/i);
    await user.clear(runSize);
    await user.type(runSize, '73');
    const regenerate = screen.getByRole('button', { name: /regenerate existing descriptions/i });

    await user.click(regenerate);
    expect(createdRunCalls).toBe(0);

    await user.click(regenerate);
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(createdRunBodies).toEqual([{
      web_search_enabled: false,
      mode: 'regenerate_existing',
      requested_limit: 73,
      regenerate_confirmed: true,
    }]);
  });

  it('displays the persisted mode of an already-active Company run', async () => {
    currentRunResponses = [
      {
        ...createdRunResponse,
        id: 'existing-run',
        status: 'pending',
        web_search_enabled: true,
      },
    ];
    runItemsById['existing-run'] = [];

    render(<CompaniesPage />);

    expect(await screen.findByText(/^web search enabled$/i)).toBeInTheDocument();
    expect(createdRunCalls).toBe(0);
  });

  it('disables Company Web Search with the upstream probe reason', async () => {
    webSearchCapability = {
      available: false,
      reason: 'The Krill Web Search probe was rejected.',
      last_test_status: 'failed',
    };
    render(<CompaniesPage />);

    const searchOption = await screen.findByRole('checkbox', {
      name: /use web search for this run/i,
    });
    expect(searchOption).toBeDisabled();
    expect(
      await screen.findByText(/krill web search probe was rejected/i),
    ).toBeInTheDocument();
  });

  it('resets to page 1 when search or status filters change', async () => {
    const user = userEvent.setup();
    render(<CompaniesPage />);

    await screen.findByText('Acme Health');

    await user.selectOptions(screen.getByLabelText(/status/i), 'all');
    await user.clear(screen.getByLabelText(/search companies/i));
    await user.type(screen.getByLabelText(/search companies/i), 'beta');
    await user.click(screen.getByRole('button', { name: /search/i }));

    await waitFor(() => {
      expect(companyRequests.at(-1)).toBe('status=all&q=beta&page=1&page_size=25');
    });
    expect(await screen.findByText('Beta Logistics')).toBeInTheDocument();
  });

  it('keeps the active filters while paginating', async () => {
    const user = userEvent.setup();
    render(<CompaniesPage />);

    await screen.findByText('Acme Health');
    await user.click(screen.getByRole('button', { name: /^next$/i }));

    await waitFor(() => {
      expect(companyRequests.at(-1)).toBe('status=pending&q=&page=2&page_size=25');
    });
    expect(await screen.findByText('Zulu Health')).toBeInTheDocument();
    expect(screen.getByText(/page 2 of 2/i)).toBeInTheDocument();
  });

  it('jumps directly to a requested companies page', async () => {
    const user = userEvent.setup();
    render(<CompaniesPage />);

    await screen.findByText('Acme Health');

    await user.clear(screen.getByLabelText(/jump to page/i));
    await user.type(screen.getByLabelText(/jump to page/i), '2');
    await user.click(screen.getByRole('button', { name: /go/i }));

    await waitFor(() => {
      expect(companyRequests.at(-1)).toBe('status=pending&q=&page=2&page_size=25');
    });
  });

  it('returns to the latest available page when a refreshed result set makes the current page invalid', async () => {
    const user = userEvent.setup();
    render(<CompaniesPage />);

    await screen.findByText('Acme Health');
    await user.click(screen.getByRole('button', { name: /^next$/i }));
    expect(await screen.findByText('Zulu Health')).toBeInTheDocument();

    createdRunResponse = {
      id: 'run-1',
      status: 'running',
      total_items: 2,
      pending_items: 1,
      completed_items: 1,
      failed_items: 0,
      current_company_name: 'Zulu Health',
      error_message: null,
      started_at: '2026-04-19T10:00:00Z',
      completed_at: null,
      created_at: '2026-04-19T10:00:00Z',
    };
    runResponsesById['run-1'] = [
      {
        id: 'run-1',
        status: 'completed',
        total_items: 2,
        pending_items: 0,
        completed_items: 2,
        failed_items: 0,
        current_company_name: null,
        error_message: null,
        started_at: '2026-04-19T10:00:00Z',
        completed_at: '2026-04-19T10:01:00Z',
        created_at: '2026-04-19T10:00:00Z',
      },
    ];
    companyPages['status=pending&q=&page=2&page_size=25'] = buildCompaniesPayload([], 2, 1);
    companyPages['status=pending&q=&page=1&page_size=25'] = companyPages['status=pending&q=&page=1&page_size=25#after-run'];

    await user.click(screen.getByRole('button', { name: /generate missing descriptions/i }));

    await waitFor(() => {
      expect(companyRequests).toContain('status=pending&q=&page=2&page_size=25');
      expect(companyRequests.at(-1)).toBe('status=pending&q=&page=1&page_size=25');
    });
    expect(await screen.findByText('Acme Health')).toBeInTheDocument();
    expect(screen.queryByLabelText(/jump to page/i)).not.toBeInTheDocument();
  });

  it('creates a persisted global run and refreshes the current page after completion', async () => {
    const user = userEvent.setup();
    render(<CompaniesPage />);

    await screen.findByText('Acme Health');

    runResponsesById['run-1'] = [
      {
        id: 'run-1',
        status: 'completed',
        total_items: 2,
        pending_items: 0,
        completed_items: 2,
        failed_items: 0,
        current_company_name: null,
        error_message: null,
        started_at: '2026-04-19T10:00:00Z',
        completed_at: '2026-04-19T10:01:00Z',
        created_at: '2026-04-19T10:00:00Z',
      },
    ];
    companyPages['status=pending&q=&page=1&page_size=25'] = companyPages['status=pending&q=&page=1&page_size=25#after-run'];

    await user.click(screen.getByRole('button', { name: /generate missing descriptions/i }));

    expect(createdRunCalls).toBe(1);
    expect(createdRunBodies).toEqual([{
      web_search_enabled: false,
      mode: 'generate_missing',
      requested_limit: 50,
      regenerate_confirmed: false,
    }]);

    await waitFor(() => {
      expect(companyRequests.at(-1)).toBe('status=pending&q=&page=1&page_size=25');
    });
    expect(await screen.findByText(/completed generating descriptions for 2 companies\. 2 succeeded, 0 failed\./i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /open details for acme health/i }));
    expect(await within(screen.getByRole('dialog')).findByText('Acme Health AI summary')).toBeInTheDocument();
  });

  it('keeps a list read failure independent from a successful run start', async () => {
    const user = userEvent.setup();
    let companiesRequestCount = 0;

    globalThis.fetch = vi.fn((input, init = {}) => {
      const url = new URL(String(input), 'http://localhost');

      if (url.pathname === '/api/companies' && (!init.method || init.method === 'GET')) {
        companiesRequestCount += 1;
        if (companiesRequestCount === 1) {
          return Promise.resolve({
            ok: false,
            status: 503,
            json: async () => ({ detail: 'Failed to load companies' }),
          });
        }

        return mockJsonResponse(companyPages['status=pending&q=&page=1&page_size=25']);
      }

      if (url.pathname === '/api/companies/enrichment-runs/current' && (!init.method || init.method === 'GET')) {
        return mockJsonResponse(null);
      }

      if (url.pathname === '/api/companies/enrichment-runs' && init.method === 'POST') {
        createdRunCalls += 1;
        return mockJsonResponse(createdRunResponse);
      }

      if (url.pathname === '/api/companies/enrichment-runs/run-1' && (!init.method || init.method === 'GET')) {
        return mockJsonResponse({
          id: 'run-1',
          status: 'running',
          total_items: 2,
          pending_items: 2,
          completed_items: 0,
          failed_items: 0,
          current_company_name: null,
          error_message: null,
          started_at: '2026-04-19T10:00:00Z',
          completed_at: null,
          created_at: '2026-04-19T10:00:00Z',
        });
      }

      return Promise.reject(new Error(`Unhandled fetch: ${url.pathname}`));
    });

    render(<CompaniesPage />);

    expect(await screen.findByText('Failed to load companies')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /generate missing descriptions/i }));

    await waitFor(() => {
      expect(createdRunCalls).toBe(1);
    });
    expect(screen.getByText('Failed to load companies')).toBeInTheDocument();
    expect(screen.getByText(/Generate run started\./i)).toBeInTheDocument();
  });

  it('adopts an existing active run and disables duplicate creation', async () => {
    currentRunResponses = [
      {
        id: 'run-current',
        status: 'running',
        total_items: 3,
        pending_items: 2,
        completed_items: 1,
        failed_items: 0,
        current_company_name: 'Beta Logistics',
        error_message: null,
        started_at: '2026-04-19T10:00:00Z',
        completed_at: null,
        created_at: '2026-04-19T10:00:00Z',
      },
    ];

    render(<CompaniesPage />);

    expect(await screen.findByText(/generating descriptions: 1 \/ 3/i)).toBeInTheDocument();
    expect(screen.getByText(/current company: beta logistics/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /generation in progress/i })).toBeDisabled();
    expect(createdRunCalls).toBe(0);
  });

  it('shows at least one percent once a large run has started making progress', async () => {
    currentRunResponses = [
      {
        id: 'run-current',
        status: 'running',
        total_items: 2748,
        pending_items: 2744,
        completed_items: 1,
        failed_items: 3,
        current_company_name: 'CL Technical Services Limited',
        error_message: null,
        started_at: '2026-06-02T07:51:06Z',
        completed_at: null,
        created_at: '2026-06-02T07:51:05Z',
      },
    ];

    render(<CompaniesPage />);

    expect(await screen.findByText(/generating descriptions: 4 \/ 2748/i)).toBeInTheDocument();
    expect(screen.getByText(/^1%$/i)).toBeInTheDocument();
    expect(screen.getByText(/current company: cl technical services limited/i)).toBeInTheDocument();
  });

  it('clears stale active item state after a run reaches a terminal status', async () => {
    let runPollCalls = 0;
    let runItemsCalls = 0;
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => false);
    currentRunResponses = [
      {
        id: 'run-current',
        status: 'running',
        total_items: 2,
        pending_items: 1,
        completed_items: 0,
        failed_items: 0,
        current_company_id: 'company-1',
        current_company_name: 'Acme Health',
        error_message: null,
        started_at: '2026-04-19T10:00:00Z',
        completed_at: null,
        created_at: '2026-04-19T10:00:00Z',
      },
    ];
    runResponsesById['run-current'] = [
      {
        id: 'run-current',
        status: 'completed_with_failures',
        total_items: 2,
        pending_items: 0,
        completed_items: 1,
        failed_items: 1,
        current_company_id: null,
        current_company_name: null,
        error_message: '1 item(s) failed. First error: provider timeout',
        started_at: '2026-04-19T10:00:00Z',
        completed_at: '2026-04-19T10:01:00Z',
        created_at: '2026-04-19T10:00:00Z',
      },
    ];
    const initialCompaniesPayload = buildCompaniesPayload(
      [
        {
          id: 'company-1',
          company_id: 'company-1',
          name: 'Acme Health',
          industry: 'Healthcare',
          location: 'Hong Kong',
          ai_description: null,
        },
        {
          id: 'company-2',
          company_id: 'company-2',
          name: 'Beta Logistics',
          industry: 'Logistics',
          location: 'Tsuen Wan',
          ai_description: null,
        },
      ],
      1,
      2,
    );
    const refreshedCompaniesPayload = buildCompaniesPayload(
      [
        {
          id: 'company-1',
          company_id: 'company-1',
          name: 'Acme Health',
          industry: 'Healthcare',
          location: 'Hong Kong',
          ai_description: 'Acme Health AI summary',
        },
        {
          id: 'company-2',
          company_id: 'company-2',
          name: 'Beta Logistics',
          industry: 'Logistics',
          location: 'Tsuen Wan',
          ai_description: null,
        },
      ],
      1,
      2,
    );
    companyPages['status=pending&q=&page=1&page_size=25'] = initialCompaniesPayload;

    const baseFetch = globalThis.fetch;
    globalThis.fetch = vi.fn((input, init = {}) => {
      const url = new URL(String(input), 'http://localhost');

      if (url.pathname === '/api/companies/enrichment-runs/run-current' && (!init.method || init.method === 'GET')) {
        runPollCalls += 1;
      }

      if (url.pathname === '/api/companies/enrichment-runs/run-current/items' && (!init.method || init.method === 'GET')) {
        runItemsCalls += 1;
        return mockJsonResponse(
          runItemsCalls === 1
            ? {
                items: [
                  {
                    id: 'item-1',
                    run_id: 'run-current',
                    company_id: 'company-1',
                    status: 'running',
                    error_message: null,
                  },
                  {
                    id: 'item-2',
                    run_id: 'run-current',
                    company_id: 'company-2',
                    status: 'pending',
                    error_message: null,
                  },
                ],
              }
            : {
                items: [
                  {
                    id: 'item-1',
                    run_id: 'run-current',
                    company_id: 'company-1',
                    status: 'running',
                    error_message: null,
                  },
                  {
                    id: 'item-2',
                    run_id: 'run-current',
                    company_id: 'company-2',
                    status: 'pending',
                    error_message: null,
                  },
                ],
              },
        );
      }

      return baseFetch(input, init);
    });

    vi.useFakeTimers();
    render(<CompaniesPage />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    companyPages['status=pending&q=&page=1&page_size=25'] = refreshedCompaniesPayload;

    expect(screen.getByText(/current company: acme health/i)).toBeInTheDocument();
    expect(within(screen.getByRole('button', { name: /open details for acme health/i })).getByText('Generating')).toBeInTheDocument();
    expect(within(screen.getByRole('button', { name: /open details for beta logistics/i })).getByText('Queued')).toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(2100);
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(runPollCalls).toBe(1);
    expect(companyRequests).toHaveLength(2);
    vi.useRealTimers();
    await waitFor(() => {
      expect(screen.queryByText(/current company: acme health/i)).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(runItemsCalls).toBeGreaterThanOrEqual(2);
    });
    expect(screen.getByText(/completed with failures while generating descriptions for 2 companies\. 1 succeeded, 1 failed\./i)).toBeInTheDocument();
    expect(screen.queryByText(/generating descriptions:/i)).not.toBeInTheDocument();
    expect(within(screen.getByRole('button', { name: /open details for acme health/i })).getByText('AI Ready')).toBeInTheDocument();
    expect(within(screen.getByRole('button', { name: /open details for beta logistics/i })).queryByText('Queued')).not.toBeInTheDocument();
  });

  it('discards the previous failed outcomes while retry items are loading', async () => {
    const oldRun = {
      id: 'failed-run', status: 'failed', mode: 'generate_missing',
      total_items: 1, pending_items: 0, completed_items: 0, failed_items: 1,
      current_company_id: null, current_company_name: null,
      error_message: 'Previous attempt failed.',
    };
    const retryRun = {
      ...oldRun, id: 'retry-run', status: 'pending', pending_items: 1,
      failed_items: 0, error_message: null,
    };
    currentRunResponses = [oldRun];
    runResponsesById['retry-run'] = [retryRun];
    runItemsById['failed-run'] = [{
      id: 'failed-item', run_id: 'failed-run', company_id: 'company-1',
      status: 'failed', error_message: 'Previous attempt failed.',
    }];
    let releaseItems;
    const pendingItems = new Promise((resolve) => { releaseItems = resolve; });
    const baseFetch = globalThis.fetch;
    globalThis.fetch = vi.fn((input, init = {}) => {
      const path = new URL(String(input), 'http://localhost').pathname;
      if (path === '/api/companies/enrichment-runs/failed-run/retry-failed') {
        return mockJsonResponse(retryRun);
      }
      if (path === '/api/companies/enrichment-runs/retry-run/items') {
        return pendingItems;
      }
      return baseFetch(input, init);
    });
    const user = userEvent.setup();
    render(<CompaniesPage />);
    const card = await screen.findByRole('button', { name: /open details for acme health/i });
    expect(await within(card).findByText('Failed')).toBeVisible();
    await user.click(screen.getByRole('button', { name: /retry failed items/i }));
    expect(await screen.findByText(/queued for execution/i)).toBeVisible();
    expect(within(card).queryByText('Failed')).not.toBeInTheDocument();
    expect(within(card).queryByText('Previous attempt failed.')).not.toBeInTheDocument();
    expect(within(card).getByText('Awaiting AI')).toBeVisible();
    await user.click(card);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByText('Previous attempt failed.')).not.toBeInTheDocument();
    expect(within(dialog).getByText('No AI description yet. Generate one for this company.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Close company details' }));

    await act(async () => {
      releaseItems(await mockJsonResponse({ items: [{
        id: 'retry-item', run_id: 'retry-run', company_id: 'company-1',
        status: 'pending', error_message: null,
      }] }));
    });
    expect(await within(card).findByText('Queued')).toBeVisible();
  });

  it('shows why retry was rejected and allows a later explicit retry', async () => {
    const oldRun = {
      id: 'failed-run', status: 'failed', mode: 'generate_missing',
      total_items: 1, pending_items: 0, completed_items: 0, failed_items: 1,
      error_message: 'Previous attempt failed.',
    };
    const retryRun = {
      ...oldRun, id: 'retry-run', status: 'pending', pending_items: 1,
      failed_items: 0, error_message: null,
    };
    currentRunResponses = [oldRun];
    runResponsesById['retry-run'] = [retryRun];
    runItemsById['failed-run'] = [{
      id: 'failed-item', run_id: 'failed-run', company_id: 'company-1',
      status: 'failed', error_message: 'Previous attempt failed.',
    }];
    let retryCalls = 0;
    const reason = 'Test the current Company profile to verify Web Search support.';
    const baseFetch = globalThis.fetch;
    globalThis.fetch = vi.fn((input, init = {}) => {
      const path = new URL(String(input), 'http://localhost').pathname;
      if (path === '/api/companies/enrichment-runs/failed-run/retry-failed') {
        retryCalls += 1;
        return retryCalls === 1
          ? Promise.resolve({ ok: false, status: 409, json: async () => ({ detail: reason }) })
          : mockJsonResponse(retryRun);
      }
      return baseFetch(input, init);
    });
    const user = userEvent.setup();
    render(<CompaniesPage />);
    const card = await screen.findByRole('button', { name: /open details for acme health/i });
    expect(await within(card).findByText('Failed')).toBeVisible();
    await user.click(screen.getByRole('button', { name: /retry failed items/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(reason);
    expect(retryCalls).toBe(1);
    expect(within(card).getByText('Failed')).toBeVisible();
    const retryButton = screen.getByRole('button', { name: /retry failed items/i });
    expect(retryButton).toBeEnabled();
    await user.click(retryButton);
    expect(await screen.findByText(/queued for execution/i)).toBeVisible();
    expect(retryCalls).toBe(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(within(card).queryByText('Failed')).not.toBeInTheDocument();
  });

  it('retains same-run outcomes while refreshing and ignores late items after retry', async () => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const running = {
      id: 'old-run', status: 'running', mode: 'generate_missing',
      total_items: 2, pending_items: 1, completed_items: 0, failed_items: 1,
      current_company_id: 'company-3', current_company_name: 'Cyan Retail',
    };
    const finished = {
      ...running, status: 'completed_with_failures', pending_items: 0,
      completed_items: 1, current_company_id: null, current_company_name: null,
    };
    const retry = {
      ...running, id: 'retry-run', status: 'pending', total_items: 1,
      failed_items: 0, current_company_id: null, current_company_name: null,
    };
    const failedItem = {
      id: 'old-item', run_id: 'old-run', company_id: 'company-1',
      status: 'failed', error_message: 'Old attempt failure.',
    };
    currentRunResponses = [running];
    runResponsesById['old-run'] = [finished];
    runResponsesById['retry-run'] = [retry];
    let oldItemsReads = 0;
    let releaseOldItems;
    let oldItemsSignal;
    const oldItems = new Promise((resolve) => { releaseOldItems = resolve; });
    const baseFetch = globalThis.fetch;
    globalThis.fetch = vi.fn((input, init = {}) => {
      const path = new URL(String(input), 'http://localhost').pathname;
      if (path === '/api/companies/enrichment-runs/old-run/items') {
        oldItemsReads += 1;
        if (oldItemsReads === 1) return mockJsonResponse({ items: [failedItem] });
        oldItemsSignal = init.signal;
        return oldItems;
      }
      if (path === '/api/companies/enrichment-runs/old-run/retry-failed') {
        return mockJsonResponse(retry);
      }
      if (path === '/api/companies/enrichment-runs/retry-run/items') {
        return mockJsonResponse({ items: [{
          ...failedItem, id: 'retry-item', run_id: 'retry-run',
          status: 'pending', error_message: null,
        }] });
      }
      return baseFetch(input, init);
    });
    const user = userEvent.setup();
    render(<CompaniesPage />);
    const card = await screen.findByRole('button', { name: /open details for acme health/i });
    expect(await within(card).findByText('Failed')).toBeVisible();
    hidden.mockReturnValue(false);
    fireEvent(document, new Event('visibilitychange'));
    expect(await screen.findByRole('button', { name: /retry failed items/i })).toBeEnabled();
    await waitFor(() => expect(oldItemsReads).toBe(2));
    expect(within(card).getByText('Failed')).toBeVisible();
    await user.click(screen.getByRole('button', { name: /retry failed items/i }));
    expect(await within(card).findByText('Queued')).toBeVisible();
    expect(oldItemsSignal.aborted).toBe(true);
    await act(async () => {
      releaseOldItems(await mockJsonResponse({ items: [failedItem] }));
    });
    expect(within(card).getByText('Queued')).toBeVisible();
    expect(within(card).queryByText('Failed')).not.toBeInTheDocument();
  });

  it('describes pending company runs as queued before the first company starts', async () => {
    currentRunResponses = [
      {
        id: 'run-current',
        status: 'pending',
        total_items: 3,
        pending_items: 3,
        completed_items: 0,
        failed_items: 0,
        current_company_name: null,
        error_message: null,
        started_at: null,
        completed_at: null,
        created_at: '2026-04-19T10:00:00Z',
      },
    ];

    render(<CompaniesPage />);

    expect(await screen.findByText(/queued for execution/i)).toBeInTheDocument();
    expect(screen.getByText(/waiting for worker pickup/i)).toBeInTheDocument();
    expect(screen.getByText(/remaining: 3/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /generation queued/i })).toBeDisabled();
  });

  it('marks targeted companies as queued when the current run has pending run items', async () => {
    currentRunResponses = [
      {
        id: 'run-current',
        status: 'pending',
        total_items: 2,
        pending_items: 2,
        completed_items: 0,
        failed_items: 0,
        current_company_name: null,
        error_message: null,
        started_at: null,
        completed_at: null,
        created_at: '2026-04-19T10:00:00Z',
      },
    ];
    runItemsById['run-current'] = [
      {
        id: 'item-queued-1',
        run_id: 'run-current',
        company_id: 'company-1',
        status: 'pending',
        error_message: null,
      },
      {
        id: 'item-queued-2',
        run_id: 'run-current',
        company_id: 'company-3',
        status: 'pending',
        error_message: null,
      },
    ];

    render(<CompaniesPage />);

    const acmeCard = await screen.findByRole('button', { name: /open details for acme health/i });
    const cyanCard = screen.getByRole('button', { name: /open details for cyan retail/i });

    expect(await within(acmeCard).findByText('Queued')).toBeInTheDocument();
    expect(await within(cyanCard).findByText('Queued')).toBeInTheDocument();
  });

  it('renders the latest terminal run as a completed summary instead of an active generation panel', async () => {
    currentRunResponses = [
      {
        id: 'run-terminal',
        status: 'completed_with_failures',
        total_items: 3,
        pending_items: 0,
        completed_items: 2,
        failed_items: 1,
        current_company_name: null,
        error_message: '1 item(s) failed. First error: provider timeout',
        started_at: '2026-04-19T10:00:00Z',
        completed_at: '2026-04-19T10:02:00Z',
        created_at: '2026-04-19T10:00:00Z',
      },
    ];

    render(<CompaniesPage />);

    expect(await screen.findByText(/latest run/i)).toBeInTheDocument();
    expect(screen.getByText(/^completed with failures$/i)).toBeInTheDocument();
    expect(screen.getByText(/completed with failures while generating descriptions for 3 companies\. 2 succeeded, 1 failed\./i)).toBeInTheDocument();
    expect(screen.getByText(/provider timeout/i)).toBeInTheDocument();
    expect(screen.queryByText(/generating descriptions:/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /generate missing descriptions/i })).not.toBeDisabled();
  });

  it.each([null, ' \t\n', '\u00a0\u3000', '\ufeff'])('shows the missing description message for blank content %j', async (description) => {
    companyPages['status=pending&q=&page=1&page_size=25'].items[0].ai_description = description;
    const user = userEvent.setup();
    render(<CompaniesPage />);

    await user.click(await screen.findByRole('button', { name: /open details for acme health/i }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Acme Health' })).toBeInTheDocument();
    expect(within(dialog).getByText(/No AI description yet\. Generate one for this company\./i)).toBeInTheDocument();
  });

  it('shows the run failure reason when a terminal run completes with failures', async () => {
    const user = userEvent.setup();
    render(<CompaniesPage />);

    await screen.findByText('Acme Health');

    runResponsesById['run-1'] = [
      {
        id: 'run-1',
        status: 'failed',
        total_items: 2,
        pending_items: 0,
        completed_items: 0,
        failed_items: 2,
        current_company_name: null,
        error_message: 'anthropic client does not support web_search requests',
        started_at: '2026-04-19T10:00:00Z',
        completed_at: '2026-04-19T10:01:00Z',
        created_at: '2026-04-19T10:00:00Z',
      },
    ];

    await user.click(screen.getByRole('button', { name: /generate missing descriptions/i }));

    expect(await screen.findByText(/failed to generate descriptions for 2 companies\. 0 succeeded, 2 failed\./i)).toBeInTheDocument();
    expect(screen.getByText(/anthropic client does not support web_search requests/i)).toBeInTheDocument();
  });

  it('marks companies with failed run items as failed when the latest terminal run includes item failures', async () => {
    currentRunResponses = [
      {
        id: 'run-terminal',
        status: 'completed_with_failures',
        total_items: 2,
        pending_items: 0,
        completed_items: 1,
        failed_items: 1,
        current_company_name: null,
        error_message: '1 item(s) failed. First error: provider timeout',
        started_at: '2026-04-19T10:00:00Z',
        completed_at: '2026-04-19T10:02:00Z',
        created_at: '2026-04-19T10:00:00Z',
      },
    ];
    runItemsById['run-terminal'] = [
      {
        id: 'item-failed',
        run_id: 'run-terminal',
        company_id: 'company-1',
        status: 'failed',
        error_message: 'provider timeout',
      },
      {
        id: 'item-completed',
        run_id: 'run-terminal',
        company_id: 'company-3',
        status: 'completed',
        error_message: null,
      },
    ];

    render(<CompaniesPage />);

    const acmeCard = await screen.findByRole('button', { name: /open details for acme health/i });
    const cyanCard = screen.getByRole('button', { name: /open details for cyan retail/i });

    expect(await within(acmeCard).findByText('Failed')).toBeInTheDocument();
    expect(within(cyanCard).getByText('Awaiting AI')).toBeInTheDocument();
  });

  it('keeps polling after a refresh failure and recovers on a later poll', async () => {
    let runPollCalls = 0;
    const realSetTimeout = window.setTimeout.bind(window);
    let pollTimeoutCalls = 0;
    vi.spyOn(window, 'setTimeout').mockImplementation((callback, delay, ...args) => {
      if (delay === 2000) {
        pollTimeoutCalls += 1;
        return realSetTimeout(callback, pollTimeoutCalls === 1 ? 0 : 25, ...args);
      }

      return realSetTimeout(callback, delay, ...args);
    });

    companyPages['status=pending&q=&page=1&page_size=25'] = companyPages['status=pending&q=&page=1&page_size=25#after-run'];

    globalThis.fetch = vi.fn((input, init = {}) => {
      const url = new URL(String(input), 'http://localhost');

      if (url.pathname === '/api/companies' && (!init.method || init.method === 'GET')) {
        const key = [
          `status=${url.searchParams.get('status') || ''}`,
          `q=${url.searchParams.get('q') || ''}`,
          `page=${url.searchParams.get('page') || ''}`,
          `page_size=${url.searchParams.get('page_size') || ''}`,
        ].join('&');
        companyRequests.push(key);
        return mockJsonResponse(companyPages[key]);
      }

      if (url.pathname === '/api/companies/enrichment-runs/current' && (!init.method || init.method === 'GET')) {
        return mockJsonResponse(null);
      }

      if (url.pathname === '/api/companies/enrichment-runs' && init.method === 'POST') {
        createdRunCalls += 1;
        return mockJsonResponse(createdRunResponse);
      }

      if (url.pathname === '/api/companies/enrichment-runs/run-1' && (!init.method || init.method === 'GET')) {
        runPollCalls += 1;

        if (runPollCalls === 1) {
          return mockJsonResponse({
            id: 'run-1',
            status: 'running',
            total_items: 2,
            pending_items: 1,
            completed_items: 1,
            failed_items: 0,
            current_company_name: 'Acme Health',
            error_message: null,
            started_at: '2026-04-19T10:00:00Z',
            completed_at: null,
            created_at: '2026-04-19T10:00:00Z',
          });
        }

        if (runPollCalls === 2) {
          return Promise.reject(new Error('network down'));
        }

        return mockJsonResponse({
          id: 'run-1',
          status: 'completed',
          total_items: 2,
          pending_items: 0,
          completed_items: 2,
          failed_items: 0,
          current_company_name: null,
          error_message: null,
          started_at: '2026-04-19T10:00:00Z',
          completed_at: '2026-04-19T10:02:00Z',
          created_at: '2026-04-19T10:00:00Z',
        });
      }

      if (url.pathname.endsWith('/items')) return mockJsonResponse({ items: [] });
      if (url.pathname === '/api/capabilities') return mockJsonResponse({});
      return Promise.reject(new Error(`Unhandled fetch: ${url.pathname}`));
    });

    render(<CompaniesPage />);

    await screen.findByText('Acme Health');
    fireEvent.click(screen.getByRole('button', { name: /generate missing descriptions/i }));

    expect(await screen.findByText(/current company: acme health/i)).toBeInTheDocument();
    expect(await screen.findByText(/could not read run status: network down/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /generation in progress/i })).toBeDisabled();

    await waitFor(() => {
      expect(screen.queryByText(/could not read run status: network down/i)).not.toBeInTheDocument();
    });
    expect(await screen.findByText(/completed generating descriptions for 2 companies\. 2 succeeded, 0 failed\./i)).toBeInTheDocument();
    expect(screen.getByText('Acme Health')).toBeInTheDocument();
  });

  it('pauses company run polling while the page is hidden and refreshes immediately when visible again', async () => {
    let runPollCalls = 0;
    let isHidden = false;
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => isHidden);

    currentRunResponses = [
      {
        id: 'run-current',
        status: 'running',
        total_items: 3,
        pending_items: 2,
        completed_items: 1,
        failed_items: 0,
        current_company_name: 'Acme Health',
        error_message: null,
        started_at: '2026-04-19T10:00:00Z',
        completed_at: null,
        created_at: '2026-04-19T10:00:00Z',
      },
    ];

    globalThis.fetch = vi.fn((input, init = {}) => {
      const url = new URL(String(input), 'http://localhost');

      if (url.pathname === '/api/companies' && (!init.method || init.method === 'GET')) {
        const key = [
          `status=${url.searchParams.get('status') || ''}`,
          `q=${url.searchParams.get('q') || ''}`,
          `page=${url.searchParams.get('page') || ''}`,
          `page_size=${url.searchParams.get('page_size') || ''}`,
        ].join('&');
        companyRequests.push(key);
        return mockJsonResponse(companyPages[key]);
      }

      if (url.pathname === '/api/companies/enrichment-runs/current' && (!init.method || init.method === 'GET')) {
        return mockJsonResponse(currentRunResponses[0]);
      }

      if (url.pathname === '/api/companies/enrichment-runs/run-current' && (!init.method || init.method === 'GET')) {
        runPollCalls += 1;
        const title = runPollCalls === 1 ? 'Beta Logistics' : 'Cyan Retail';
        return mockJsonResponse({
          id: 'run-current',
          status: 'running',
          total_items: 3,
          pending_items: Math.max(0, 3 - (runPollCalls + 1)),
          completed_items: runPollCalls + 1,
          failed_items: 0,
          current_company_name: title,
          error_message: null,
          started_at: '2026-04-19T10:00:00Z',
          completed_at: null,
          created_at: '2026-04-19T10:00:00Z',
        });
      }

      return Promise.reject(new Error(`Unhandled fetch: ${url.pathname}`));
    });

    vi.useFakeTimers();
    render(<CompaniesPage />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByText(/current company: acme health/i)).toBeInTheDocument();
    const baselineCalls = runPollCalls;
    expect(baselineCalls).toBeGreaterThanOrEqual(0);

    isHidden = true;
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(runPollCalls).toBe(baselineCalls);
    expect(screen.getByText(/current company: acme health/i)).toBeInTheDocument();

    isHidden = false;
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(runPollCalls).toBe(baselineCalls + 1);
    expect(screen.getByText(/current company: beta logistics/i)).toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(2100);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(runPollCalls).toBe(baselineCalls + 2);
    expect(screen.getByText(/current company: cyan retail/i)).toBeInTheDocument();
  }, 10000);

  it('does not start a second company run refresh while the visibility-resume refresh is still in flight', async () => {
    let runPollCalls = 0;
    let isHidden = false;
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => isHidden);

    currentRunResponses = [
      {
        id: 'run-current',
        status: 'running',
        total_items: 3,
        pending_items: 2,
        completed_items: 1,
        failed_items: 0,
        current_company_name: 'Acme Health',
        error_message: null,
        started_at: '2026-04-19T10:00:00Z',
        completed_at: null,
        created_at: '2026-04-19T10:00:00Z',
      },
    ];

    globalThis.fetch = vi.fn((input, init = {}) => {
      const url = new URL(String(input), 'http://localhost');

      if (url.pathname === '/api/companies' && (!init.method || init.method === 'GET')) {
        const key = [
          `status=${url.searchParams.get('status') || ''}`,
          `q=${url.searchParams.get('q') || ''}`,
          `page=${url.searchParams.get('page') || ''}`,
          `page_size=${url.searchParams.get('page_size') || ''}`,
        ].join('&');
        return mockJsonResponse(companyPages[key]);
      }

      if (url.pathname === '/api/companies/enrichment-runs/current' && (!init.method || init.method === 'GET')) {
        return mockJsonResponse(currentRunResponses[0]);
      }

      if (url.pathname === '/api/companies/enrichment-runs/run-current' && (!init.method || init.method === 'GET')) {
        runPollCalls += 1;
        return mockDelayedJsonResponse({
          id: 'run-current',
          status: 'running',
          total_items: 3,
          pending_items: 1,
          completed_items: 2,
          failed_items: 0,
          current_company_name: 'Beta Logistics',
          error_message: null,
          started_at: '2026-04-19T10:00:00Z',
          completed_at: null,
          created_at: '2026-04-19T10:00:00Z',
        }, 3000);
      }

      return Promise.reject(new Error(`Unhandled fetch: ${url.pathname}`));
    });

    vi.useFakeTimers();
    render(<CompaniesPage />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    isHidden = true;
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
      await Promise.resolve();
    });

    isHidden = false;
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(runPollCalls).toBe(1);

    await act(async () => {
      vi.advanceTimersByTime(2100);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(runPollCalls).toBe(1);
  }, 10000);

  it('marks only the current_company_id match as generating when duplicate company names exist', async () => {
    companyPages['status=pending&q=&page=1&page_size=25'] = buildCompaniesPayload(
      [
        {
          id: 'company-1',
          company_id: 'company-1',
          name: 'Acme Health',
          industry: 'Healthcare',
          location: 'Hong Kong',
          ai_description: null,
        },
        {
          id: 'company-2',
          company_id: 'company-2',
          name: 'Acme Health',
          industry: 'Healthcare',
          location: 'Kowloon',
          ai_description: null,
        },
      ],
      1,
      2,
    );
    currentRunResponses = [
      {
        id: 'run-current',
        status: 'running',
        total_items: 2,
        pending_items: 1,
        completed_items: 1,
        failed_items: 0,
        current_company_id: 'company-2',
        current_company_name: 'Acme Health',
        error_message: null,
        started_at: '2026-04-19T10:00:00Z',
        completed_at: null,
        created_at: '2026-04-19T10:00:00Z',
      },
    ];

    render(<CompaniesPage />);

    const companyCards = await screen.findAllByRole('button', { name: /open details for acme health/i });
    expect(companyCards).toHaveLength(2);
    expect(within(companyCards[0]).queryByText('Generating')).not.toBeInTheDocument();
    expect(within(companyCards[0]).getByText('Awaiting AI')).toBeInTheDocument();
    expect(within(companyCards[1]).getByText('Generating')).toBeInTheDocument();
  });
});
