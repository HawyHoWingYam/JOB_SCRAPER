import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import AIEnrichmentPage from './AIEnrichmentPage';

const overview = {
  pending_jobs: 396,
  ai_eligible_jobs: 400,
  manual_pending_jobs: 12,
  needs_job_description: 3,
  active_runs: 1,
  failed_jobs: 7,
};

const activeRun = {
  id: 'run-active-4',
  source_type: 'post_scrape',
  status: 'running',
  created_at: '2026-07-18T12:10:00Z',
  started_at: '2026-07-18T12:10:00Z',
  total_items: 7,
  pending_items: 2,
  completed_items: 4,
  failed_items: 0,
  cancelled_items: 0,
  excluded_items: 0,
  in_progress_items: 1,
  latest_started_job_title: 'Security Engineer',
};

const failedRun = {
  id: 'run-failed-3',
  source_type: 'manual_pending',
  status: 'completed_with_failures',
  created_at: '2026-07-18T12:00:00Z',
  completed_at: '2026-07-18T12:05:00Z',
  total_items: 5,
  pending_items: 0,
  completed_items: 3,
  failed_items: 2,
  cancelled_items: 0,
  excluded_items: 0,
  last_failed_job_title: 'Platform Analyst',
};

const completedRun = {
  ...failedRun,
  id: 'run-completed-2',
  status: 'completed',
  created_at: '2026-07-18T11:00:00Z',
  completed_items: 5,
  failed_items: 0,
};

const excludedRun = {
  ...completedRun,
  id: 'run-excluded-1',
  status: 'completed_with_exclusions',
  total_items: 4,
  completed_items: 2,
  excluded_items: 2,
  excluded_details: [
    {
      source_classification_id: 'offertoday:113000',
      source_classification_name: 'Farming',
      count: 2,
      reason: 'No defensible internal taxonomy domain is available for this OfferToday source category.',
    },
  ],
};

const sourceQualifiedFilterOptions = {
  sources: [
    {
      source_site: 'jobsdb',
      classification_paths: [
        {
          nodes: [
            { id: 'jobsdb:6281', name: 'Information Technology', source_position: 0 },
            { id: 'jobsdb:6287', name: 'Security', source_position: 1 },
          ],
        },
      ],
      classifications: [
        {
          id: 'jobsdb:6281',
          source_site: 'jobsdb',
          name: 'Information Technology',
          subclassifications: ['Security'],
          subclassification_options: [
            {
              id: 'jobsdb:6287',
              source_site: 'jobsdb',
              name: 'Security',
              breadcrumb: 'Information Technology / Security',
            },
          ],
        },
      ],
    },
    {
      source_site: 'ctgoodjobs',
      classification_paths: [
        {
          nodes: [
            { id: 'ctgoodjobs:021', name: 'Information Technology', source_position: 0 },
            { id: 'ctgoodjobs:022', name: 'Security', source_position: 1 },
          ],
        },
      ],
      classifications: [
        {
          id: 'ctgoodjobs:021',
          source_site: 'ctgoodjobs',
          name: 'Information Technology',
          subclassifications: ['Security'],
          subclassification_options: [
            {
              id: 'ctgoodjobs:022',
              source_site: 'ctgoodjobs',
              name: 'Security',
              breadcrumb: 'Information Technology / Security',
            },
          ],
        },
      ],
    },
  ],
};

function jsonResponse(payload, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  });
}

function installFetch({
  overviewPayload = overview,
  runs = [activeRun, failedRun],
  previewCount = 12,
  filterOptions = null,
  createRunResponse = null,
} = {}) {
  globalThis.fetch = vi.fn((input, init = {}) => {
    const url = String(input);
    if (url.includes('/ai/pending/filter-options')) {
      return jsonResponse(filterOptions || {
        sources: [
          {
            source_site: 'jobsdb',
            classifications: [
              { name: 'Information Technology', subclassifications: ['Software Engineering', 'Security'] },
            ],
          },
          {
            source_site: 'ctgoodjobs',
            classifications: [
              { name: 'Information Technology', subclassifications: ['Software Engineering'] },
            ],
          },
        ],
      });
    }
    if (url.includes('/ai/pending/preview')) {
      return jsonResponse({ matching_pending_count: previewCount, effective_item_count: Math.min(previewCount, 50) });
    }
    if (url.includes('/ai/overview')) {
      return jsonResponse(overviewPayload);
    }
    if (url.includes('/retry-failed')) {
      return jsonResponse({ ...activeRun, id: 'retry-run', status: 'pending' });
    }
    if (url.endsWith('/stop')) {
      return jsonResponse({ ...activeRun, status: 'stopping' });
    }
    if (url.includes('/ai/runs') && init.method === 'POST') {
      if (createRunResponse) {
        return jsonResponse(createRunResponse.payload, createRunResponse.status);
      }
      return jsonResponse({ ...activeRun, id: 'filtered-run', status: 'pending' });
    }
    if (url.includes('/ai/runs')) {
      return jsonResponse({ runs });
    }
    return Promise.reject(new Error(`Unhandled fetch: ${url}`));
  });
}

describe('AIEnrichmentPage', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    installFetch();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renders the compact metrics, monitoring-first panels, and no single-job controls', async () => {
    render(<AIEnrichmentPage />);

    const summary = await screen.findByLabelText('AI enrichment summary');
    expect(within(summary).getByText('Pending / eligible')).toBeInTheDocument();
    expect(within(summary).getByText('396 / 400')).toBeInTheDocument();
    expect(within(summary).getByText('Active runs')).toBeInTheDocument();
    expect(within(summary).getByText('Failed jobs')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Run Monitor' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Filtered Run' })).toBeInTheDocument();
    expect(screen.queryByText(/target job uuid/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /run job/i })).not.toBeInTheDocument();
    const reads = globalThis.fetch.mock.calls.map(([url]) => new URL(String(url), 'http://test'))
      .filter(url => url.pathname === '/api/ai/overview' || url.searchParams.has('monitor'));
    expect(reads).toHaveLength(2);
    expect(reads.every(url => url.searchParams.get('include_excluded_job_ids') === 'false')).toBe(true);
  });

  it('shows exactly active plus latest terminal monitor slots', async () => {
    render(<AIEnrichmentPage />);
    const cards = await screen.findAllByTestId('run-monitor-card');
    expect(cards).toHaveLength(2);
    expect(within(cards[0]).getByText('run-active-4')).toBeInTheDocument();
    expect(within(cards[1]).getByText('run-failed-3')).toBeInTheDocument();
  });

  it('announces a queued monitor as indeterminate progress', async () => {
    const queuedRun = {
      ...activeRun,
      id: 'run-queued-5',
      status: 'pending',
      started_at: null,
      pending_items: 7,
      completed_items: 0,
      failed_items: 0,
      in_progress_items: 0,
    };
    installFetch({ runs: [queuedRun, failedRun] });
    render(<AIEnrichmentPage />);

    const cardElement = (await screen.findAllByTestId('run-monitor-card'))[0];
    const card = within(cardElement);
    const progress = card.getByRole('progressbar', { name: 'Current Run progress' });
    expect(progress).not.toHaveAttribute('aria-valuenow');
    expect(progress).toHaveAttribute('aria-valuetext', 'Queued for execution');
    expect(cardElement).toHaveTextContent('Queued for execution');
  });

  it('keeps partial bootstrap truthful when one console request times out', async () => {
    vi.useFakeTimers();
    let overviewSignal;
    globalThis.fetch = vi.fn((input, init = {}) => {
      const url = String(input);
      if (url.includes('/ai/pending/filter-options')) {
        return jsonResponse({ sources: [] });
      }
      if (url.includes('/ai/overview')) {
        overviewSignal = init.signal;
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            reject(new DOMException('Cancelled', 'AbortError'));
          });
        });
      }
      if (url.includes('/ai/runs')) {
        return jsonResponse({ runs: [] });
      }
      return Promise.reject(new Error(`Unhandled fetch: ${url}`));
    });

    render(<AIEnrichmentPage />);
    await act(async () => {
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(8000);
      await Promise.resolve();
    });

    expect(screen.getByText(/Refresh failed: Overview: Overview request timed out after 8000ms/)).toBeInTheDocument();
    expect(screen.getByText('Unavailable / Unavailable')).toBeInTheDocument();
    expect(within(screen.getByLabelText('AI enrichment summary')).getAllByText('Unavailable')).toHaveLength(4);
    expect(screen.getAllByTestId('run-monitor-card')).toHaveLength(2);
    expect(overviewSignal?.aborted).toBe(true);
  });

  it('cancels console and filter metadata reads when leaving the page', async () => {
    const signals = [];
    globalThis.fetch = vi.fn((_input, init = {}) => {
      signals.push(init.signal);
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => {
          reject(new DOMException('Cancelled', 'AbortError'));
        });
      });
    });
    const { unmount } = render(<AIEnrichmentPage />);
    unmount();
    expect(signals.length).toBeGreaterThanOrEqual(3);
    expect(signals.every((signal) => signal?.aborted)).toBe(true);
  });

  it('does not fabricate queue metrics when both bootstrap requests fail', async () => {
    vi.useFakeTimers();
    globalThis.fetch = vi.fn((input) => {
      const url = String(input);
      if (url.includes('/ai/pending/filter-options')) {
        return jsonResponse({ sources: [] });
      }
      return Promise.reject(new Error('bootstrap unavailable'));
    });

    render(<AIEnrichmentPage />);
    await act(async () => {
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(8000);
      await Promise.resolve();
    });

    expect(screen.getByText(/Failed to load AI operations data: Overview: bootstrap unavailable/)).toBeInTheDocument();
    expect(screen.queryByLabelText('AI enrichment summary')).not.toBeInTheDocument();
    expect(screen.queryByText('0 / 0')).not.toBeInTheDocument();
  });

  it('recovers both initial console failures by GET without replaying commands or resetting filters', async () => {
    window.history.replaceState(null, '', '#ai?run=initial-run');
    installFetch({ overviewPayload: { ...overview, active_runs: 0 }, runs: [] });
    const original = globalThis.fetch;
    let unavailable = true;
    globalThis.fetch = vi.fn((url, init) => {
      if (unavailable && (String(url).includes('/ai/overview') || String(url).includes('monitor=true')))
        return Promise.reject(new Error('Console offline'));
      if (String(url).includes('/initial-run/items')) return jsonResponse({ items: [], total: 0,
        page: 1, page_size: 50, total_pages: 0 });
      if (String(url).endsWith('/initial-run')) return jsonResponse({ ...failedRun, id: 'initial-run' });
      return original(url, init);
    });
    const user = userEvent.setup();
    render(<AIEnrichmentPage />);
    const retry = await screen.findByRole('button', { name: 'Retry AI console' });
    expect(retry).toBeEnabled();
    expect(screen.queryByText('No persisted run available yet.')).not.toBeInTheDocument();
    const stored = localStorage.getItem('ai-enrichment-filtered-run:v1');
    unavailable = false;
    await user.click(retry);
    expect(await screen.findByLabelText('AI enrichment summary')).toHaveTextContent('396 / 400');
    await screen.findByRole('heading', { name: 'Run details: initial-run' });
    expect(retry).toHaveFocus();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh AI console' })).toBeEnabled());
    expect(localStorage.getItem('ai-enrichment-filtered-run:v1')).toBe(stored);
    expect(globalThis.fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0);
    expect(globalThis.fetch.mock.calls.filter(([url]) => String(url).includes('filter-options'))).toHaveLength(1);
  });

  it('keeps absent counts unavailable and never enables launch from an unknown active count', async () => {
    let payload = { pending_jobs: 30, ai_eligible_jobs: 40 };
    installFetch({ overviewPayload: payload, runs: [failedRun] });
    const original = globalThis.fetch;
    globalThis.fetch = vi.fn((url, init) => String(url).includes('/ai/overview') ? jsonResponse(payload) : original(url, init));
    const user = userEvent.setup();
    render(<AIEnrichmentPage />);
    const summary = await screen.findByLabelText('AI enrichment summary');
    for (const label of ['Manual pending', 'Needs job description', 'Active runs', 'Failed jobs'])
      expect(within(summary).getByLabelText(label)).toHaveTextContent('Unavailable');
    await user.click(screen.getByLabelText('jobsdb'));
    const launch = await screen.findByRole('button', { name: 'Run 12 filtered jobs' });
    expect(launch).toBeDisabled();
    expect(screen.getByText(/Refresh the AI overview and monitor before starting a run/)).toBeVisible();
    payload = { ...overview, active_runs: 0 };
    await user.click(screen.getByRole('button', { name: 'Refresh AI console' }));
    await waitFor(() => expect(launch).toBeEnabled());
    expect(globalThis.fetch.mock.calls.filter(([url, init]) => init?.method === 'POST' && !String(url).includes('/preview'))).toHaveLength(0);
  });

  it('does not turn a missing monitor array into empty persisted history and retains old cards', async () => {
    installFetch({ overviewPayload: { ...overview, active_runs: 0 }, runs: [failedRun] });
    const original = globalThis.fetch;
    let malformed = false;
    globalThis.fetch = vi.fn((url, init) => malformed && String(url).includes('monitor=true') ? jsonResponse({}) : original(url, init));
    const user = userEvent.setup();
    render(<AIEnrichmentPage />);
    const monitorCards = await screen.findAllByTestId('run-monitor-card');
    await waitFor(() => expect(within(monitorCards[0]).getByText('run-failed-3')).toBeVisible());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh AI console' })).toBeEnabled());
    malformed = true;
    await user.click(screen.getByRole('button', { name: 'Refresh AI console' }));
    expect(await screen.findByText(/Run monitor response is unavailable/)).toBeVisible();
    expect(within(monitorCards[0]).getByText('run-failed-3')).toBeVisible();
    expect(screen.getByLabelText('Run monitor read status')).toHaveTextContent('Stale');
    expect(screen.getByLabelText('Run monitor read status')).toHaveTextContent('Last successful update:');
    expect(screen.getByRole('button', { name: 'Retry failed jobs (2)' })).toBeDisabled();
    malformed = false;
    await user.click(screen.getByRole('button', { name: 'Retry AI console' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry failed jobs (2)' })).toBeEnabled());
    expect(globalThis.fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0);
  });

  it.each([
    ['null row', [failedRun, null]],
    ['missing count', [{ ...failedRun, total_items: undefined }]],
    ['negative count', [{ ...failedRun, pending_items: -1 }]],
    ['unsupported status', [{ ...failedRun, status: 'waiting' }]],
    ['duplicate ID', [failedRun, { ...failedRun }]],
  ])('retains the whole monitor and command prerequisites after a damaged %s', async (_, damagedRuns) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-10T00:00:00Z'));
    installFetch({ overviewPayload: { ...overview, active_runs: 0 }, runs: [failedRun] });
    const original = globalThis.fetch;
    let damaged = false;
    globalThis.fetch = vi.fn((url, init) => damaged && String(url).includes('monitor=true')
      ? jsonResponse({ runs: damagedRuns }) : original(url, init));
    const user = userEvent.setup();
    render(<AIEnrichmentPage />);
    await user.click(await screen.findByLabelText('jobsdb'));
    const launch = await screen.findByRole('button', { name: 'Run 12 filtered jobs' });
    await waitFor(() => expect(launch).toBeEnabled());
    const card = screen.getAllByTestId('run-monitor-card')[0];
    const retry = within(card).getByRole('button', { name: 'Retry failed jobs (2)' });
    const timestamp = screen.getByLabelText('Run monitor read status').querySelector('small').textContent;
    const storedFilters = window.localStorage.getItem('ai-enrichment-filtered-run:v1');
    vi.setSystemTime(new Date('2026-10-10T00:03:00Z'));
    damaged = true;
    await user.click(screen.getByRole('button', { name: 'Refresh AI console' }));
    expect(await screen.findByText(/Run monitor response is unavailable/)).toBeVisible();
    expect(screen.getByLabelText('Run monitor read status')).toHaveTextContent('Stale');
    expect(screen.getByLabelText('Run monitor read status').querySelector('small').textContent).toBe(`${timestamp}Previous values remain visible.`);
    expect(screen.getByLabelText('AI overview read status')).toHaveTextContent('Current');
    expect(within(card).getByText(failedRun.id)).toBeVisible();
    expect(within(card).getByText('Failure count 2')).toBeVisible();
    expect(retry).toBeDisabled();
    expect(launch).toBeDisabled();
    expect(window.localStorage.getItem('ai-enrichment-filtered-run:v1')).toBe(storedFilters);
    damaged = false;
    const before = globalThis.fetch.mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'Retry AI console' }));
    await waitFor(() => expect(retry).toBeEnabled());
    expect(launch).toBeEnabled();
    expect(screen.getByLabelText('Run monitor read status')).toHaveTextContent('Current');
    expect(screen.getByLabelText('Run monitor read status').querySelector('small').textContent).not.toContain(timestamp.trim());
    const recovery = globalThis.fetch.mock.calls.slice(before);
    expect(recovery.map(([url]) => String(url))).toEqual(expect.arrayContaining([
      expect.stringContaining('/ai/overview'), expect.stringContaining('monitor=true'),
    ]));
    expect(recovery.every(([, init]) => !init?.method || init.method === 'GET')).toBe(true);
    expect(globalThis.fetch.mock.calls.filter(([url, init]) => init?.method === 'POST' && !String(url).includes('/preview'))).toHaveLength(0);
  });

  it('rejects an initially damaged monitor instead of reporting successful empty slots', async () => {
    installFetch({ overviewPayload: { ...overview, active_runs: 0 }, runs: [null] });
    render(<AIEnrichmentPage />);
    expect(await screen.findByText(/Run monitor response is unavailable/)).toBeVisible();
    expect(screen.getByLabelText('Run monitor read status')).toHaveTextContent('Unavailable');
    expect(screen.getAllByText('Run data is unavailable. Retry the AI console read.')).toHaveLength(2);
    expect(screen.queryByText('No persisted run available in this monitor slot.')).not.toBeInTheDocument();
  });

  it('retains an active card but disables Stop after an unusable active count', async () => {
    const original = globalThis.fetch;
    let damaged = false;
    globalThis.fetch = vi.fn((url, init) => damaged && String(url).includes('monitor=true')
      ? jsonResponse({ runs: [{ ...activeRun, completed_items: null }, failedRun] }) : original(url, init));
    const user = userEvent.setup();
    render(<AIEnrichmentPage />);
    const stop = await screen.findByRole('button', { name: 'Stop' });
    await waitFor(() => expect(stop).toBeEnabled());
    damaged = true;
    await user.click(screen.getByRole('button', { name: 'Refresh AI console' }));
    expect(await screen.findByText(/Run monitor response is unavailable/)).toBeVisible();
    expect(screen.getAllByTestId('run-monitor-card')[0]).toHaveTextContent(activeRun.id);
    expect(stop).toBeDisabled();
    damaged = false;
    await user.click(screen.getByRole('button', { name: 'Retry AI console' }));
    await waitFor(() => expect(stop).toBeEnabled());
    expect(globalThis.fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0);
  });

  it('keeps fresh selected-history retry authority when only monitor records fail', async () => {
    window.history.replaceState(null, '', '#ai?run=run-failed-3');
    installFetch({ overviewPayload: { ...overview, active_runs: 0 }, runs: [failedRun] });
    const original = globalThis.fetch;
    let damaged = false;
    globalThis.fetch = vi.fn((url, init) => {
      const path = String(url);
      if (path.includes('/ai/runs/run-failed-3/items')) return jsonResponse({ items: [], total: 0, page: 1, page_size: 50, total_pages: 0 });
      if (path.includes('/ai/runs/run-failed-3?')) return jsonResponse(failedRun);
      if (damaged && path.includes('monitor=true')) return jsonResponse({ runs: [null] });
      return original(url, init);
    });
    const user = userEvent.setup();
    const view = render(<AIEnrichmentPage />);
    try {
      const command = await screen.findByRole('button', { name: 'Retry this run’s failed jobs (2)' });
      await waitFor(() => expect(command).toBeEnabled());
      damaged = true;
      const before = globalThis.fetch.mock.calls.length;
      await user.click(screen.getByRole('button', { name: 'Refresh AI console' }));
      expect(await screen.findByText(/Run monitor response is unavailable/)).toBeVisible();
      expect(command).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Retry failed jobs (2)', exact: true })).toBeDisabled();
      expect(globalThis.fetch.mock.calls.slice(before).some(([url]) => String(url).includes('/ai/runs/run-failed-3'))).toBe(false);
    } finally {
      view.unmount();
      window.history.replaceState(null, '', '#ai');
    }
  });

  it('settles read status independently while retaining cards and blocking commands during refresh', async () => {
    installFetch({ overviewPayload: { ...overview, active_runs: 0 }, runs: [failedRun] });
    const original = globalThis.fetch;
    let hold = false;
    let resolveOverview;
    let rejectMonitor;
    globalThis.fetch = vi.fn((url, init) => {
      if (hold && String(url).includes('/ai/overview')) return new Promise(resolve => { resolveOverview = resolve; });
      if (hold && String(url).includes('monitor=true')) return new Promise((_, reject) => { rejectMonitor = reject; });
      return original(url, init);
    });
    const user = userEvent.setup();
    render(<AIEnrichmentPage />);
    const refresh = await screen.findByRole('button', { name: 'Refresh AI console' });
    await waitFor(() => expect(refresh).toBeEnabled());
    await user.click(screen.getByLabelText('jobsdb'));
    const launch = await screen.findByRole('button', { name: 'Run 12 filtered jobs' });
    await waitFor(() => expect(launch).toBeEnabled());
    const monitorCard = screen.getAllByTestId('run-monitor-card')[0];
    const retry = within(monitorCard).getByRole('button', { name: 'Retry failed jobs (2)' });
    hold = true;
    await user.click(refresh);
    expect(refresh).toBeEnabled();
    expect(refresh).toHaveAttribute('aria-disabled', 'true');
    expect(refresh).toHaveAttribute('aria-busy', 'true');
    expect(refresh).toHaveFocus();
    expect(launch).toBeDisabled();
    expect(retry).toBeDisabled();
    expect(within(monitorCard).getByText(failedRun.id)).toBeVisible();
    expect(screen.getByLabelText('AI overview read status')).toHaveTextContent('Refreshing');
    expect(screen.getByLabelText('Run monitor read status')).toHaveTextContent('Refreshing');
    await user.click(refresh);
    await user.keyboard('{Enter} ');
    act(() => { refresh.click(); refresh.click(); });
    expect(globalThis.fetch.mock.calls.filter(([url]) => String(url).includes('monitor=true'))).toHaveLength(2);
    expect(globalThis.fetch.mock.calls.filter(([url]) => String(url).includes('/ai/overview'))).toHaveLength(2);
    await act(async () => { resolveOverview(await jsonResponse({ ...overview, active_runs: 0, pending_jobs: 19 })); });
    expect(screen.getByLabelText('AI overview read status')).toHaveTextContent('Current');
    expect(screen.getByLabelText('Run monitor read status')).toHaveTextContent('Refreshing');
    expect(within(screen.getByLabelText('AI enrichment summary')).getByLabelText('Pending / eligible')).toHaveTextContent('19 / 400');
    expect(launch).toBeDisabled();
    expect(refresh).toHaveAttribute('aria-busy', 'true');
    expect(refresh).toHaveFocus();
    await act(async () => { rejectMonitor(new Error('Monitor refresh unavailable')); });
    expect(screen.getByLabelText('Run monitor read status')).toHaveTextContent('Stale');
    expect(within(monitorCard).getByText(failedRun.id)).toBeVisible();
    expect(retry).toBeDisabled();
    expect(refresh).toHaveFocus();
    expect(refresh).toHaveTextContent('Retry AI console');
    expect(refresh).toHaveAttribute('aria-disabled', 'false');
    expect(refresh).toHaveAttribute('aria-busy', 'false');
    await user.keyboard('{Enter}');
    expect(refresh).toHaveAttribute('aria-busy', 'true');
    await user.tab();
    const laterFocus = document.activeElement;
    expect(laterFocus).not.toBe(refresh);
    await act(async () => {
      resolveOverview(await jsonResponse({ ...overview, active_runs: 0 }));
      rejectMonitor(new Error('Still unavailable'));
    });
    expect(laterFocus).toHaveFocus();
    expect(globalThis.fetch.mock.calls.filter(([url]) => String(url).includes('monitor=true'))).toHaveLength(3);
    hold = false;
    await user.click(screen.getByRole('button', { name: 'Retry AI console' }));
    await waitFor(() => expect(launch).toBeEnabled());
    expect(retry).toBeEnabled();
    expect(globalThis.fetch.mock.calls.filter(([url, init]) => init?.method === 'POST' && !String(url).includes('/preview'))).toHaveLength(0);
  });

  it('distinguishes invalid counts and legacy failed attempts from a valid zero overview', async () => {
    let payload = { pending_jobs: '', ai_eligible_jobs: Infinity, manual_pending_jobs: false, needs_job_description: [], active_runs: -1, failed_items: 6 };
    installFetch({ runs: [] });
    const original = globalThis.fetch;
    globalThis.fetch = vi.fn((url, init) => String(url).includes('/ai/overview') ? jsonResponse(payload) : original(url, init));
    const user = userEvent.setup();
    render(<AIEnrichmentPage />);
    const summary = await screen.findByLabelText('AI enrichment summary');
    expect(within(summary).getByLabelText('Pending / eligible')).toHaveTextContent('Unavailable / Unavailable');
    for (const label of ['Manual pending', 'Needs job description', 'Active runs'])
      expect(within(summary).getByLabelText(label)).toHaveTextContent('Unavailable');
    expect(within(summary).getByLabelText('Failed attempts')).toHaveTextContent('6');
    expect(within(summary).queryByLabelText('Failed jobs')).not.toBeInTheDocument();
    payload = { pending_jobs: 0, ai_eligible_jobs: 0, manual_pending_jobs: 0, needs_job_description: 0, active_runs: 0, failed_jobs: 0 };
    await user.click(screen.getByRole('button', { name: 'Refresh AI console' }));
    await waitFor(() => expect(within(summary).getByLabelText('Pending / eligible')).toHaveTextContent('0 / 0'));
    expect(within(summary).queryByText('Unavailable')).not.toBeInTheDocument();
    expect(within(summary).getByLabelText('Failed jobs')).toHaveTextContent('0');
    expect(screen.getByText(/No jobs are waiting for enrichment/)).toBeVisible();
  });

  it('marks initially unavailable monitor slots as unknown rather than successful empty', async () => {
    installFetch({ overviewPayload: { ...overview, active_runs: 0 }, runs: [] });
    const original = globalThis.fetch;
    globalThis.fetch = vi.fn((url, init) => String(url).includes('monitor=true') ? Promise.reject(new Error('Monitor offline')) : original(url, init));
    render(<AIEnrichmentPage />);
    expect(await screen.findByLabelText('Run monitor read status')).toHaveTextContent('Unavailable');
    expect(screen.queryByText('No persisted run available yet.')).not.toBeInTheDocument();
    expect(screen.getAllByText('Run data is unavailable. Retry the AI console read.')).toHaveLength(2);
  });

  it('shows the latest two terminal runs when there is no active run', async () => {
    installFetch({ overviewPayload: { ...overview, active_runs: 0 }, runs: [failedRun, completedRun] });
    render(<AIEnrichmentPage />);
    const cards = await screen.findAllByTestId('run-monitor-card');
    expect(within(cards[0]).getByText('run-failed-3')).toBeInTheDocument();
    expect(within(cards[1]).getByText('run-completed-2')).toBeInTheDocument();
  });

  it('shows exclusions as a terminal outcome and keeps them out of retry actions', async () => {
    installFetch({ overviewPayload: { ...overview, active_runs: 0 }, runs: [excludedRun] });
    render(<AIEnrichmentPage />);

    const card = within((await screen.findAllByTestId('run-monitor-card'))[0]);
    expect(card.getByText('completed with exclusions')).toBeInTheDocument();
    expect(card.getAllByText('Excluded 2')).toHaveLength(2);
    expect(card.getByText(/Farming \(offertoday:113000\)/)).toBeInTheDocument();
    expect(card.getByText(/No defensible internal taxonomy domain/)).toBeInTheDocument();
    expect(card.getByRole('link', { name: 'Inspect run outcomes' })).toHaveAttribute('href', '#ai?run=run-excluded-1');
    expect(card.getAllByRole('link')).toHaveLength(1);
    expect(card.queryByRole('button', { name: /Retry failed/i })).not.toBeInTheDocument();
    expect(card.queryByRole('button', { name: /assign|accept|reject/i })).not.toBeInTheDocument();
  });

  it('keeps server-selected terminal order when an older run finishes later', async () => {
    const latestCompletion = { ...completedRun, id: 'a-late-completion',
      created_at: '2026-07-18T10:00:00Z', completed_at: '2026-07-18T14:00:00Z' };
    const earlierCompletion = { ...completedRun, id: 'z-newer-created',
      created_at: '2026-07-18T13:00:00Z', completed_at: '2026-07-18T13:30:00Z' };
    installFetch({ overviewPayload: { ...overview, active_runs: 0 }, runs: [latestCompletion, earlierCompletion] });
    render(<AIEnrichmentPage />);
    await waitFor(() => expect(screen.getByLabelText('Run monitor read status')).toHaveTextContent('Current'));
    const cards = screen.getAllByTestId('run-monitor-card');
    expect(cards[0]).toHaveTextContent('Latest Run');
    expect(cards[0]).toHaveTextContent('a-late-completion');
    expect(cards[1]).toHaveTextContent('z-newer-created');
  });

  it('keeps server terminal order with missing creation time and opposing IDs', async () => {
    const first = { ...completedRun, id: 'a-server-first', created_at: null };
    const second = { ...completedRun, id: 'z-client-first', created_at: '2026-07-18T15:00:00Z' };
    installFetch({ overviewPayload: { ...overview, active_runs: 0 }, runs: [first, second] });
    render(<AIEnrichmentPage />);
    await waitFor(() => expect(screen.getByLabelText('Run monitor read status')).toHaveTextContent('Current'));
    const cards = screen.getAllByTestId('run-monitor-card');
    expect(cards[0]).toHaveTextContent('a-server-first');
    expect(cards[1]).toHaveTextContent('z-client-first');
  });

  it('renders empty placeholders to keep exactly two slots', async () => {
    installFetch({ overviewPayload: { ...overview, active_runs: 0 }, runs: [] });
    render(<AIEnrichmentPage />);
    expect(await screen.findAllByTestId('run-monitor-card')).toHaveLength(2);
    expect(screen.getAllByText('No persisted run available in this monitor slot.')).toHaveLength(2);
  });

  it('previews filters and submits the normalized filtered pending payload', async () => {
    installFetch({ overviewPayload: { ...overview, active_runs: 0 }, runs: [completedRun] });
    const user = userEvent.setup();
    render(<AIEnrichmentPage />);

    await user.click(await screen.findByLabelText('jobsdb'));
    await waitFor(() => expect(screen.getByText('12 match · 12 will run')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Run 12 filtered jobs' }));

    const createCall = globalThis.fetch.mock.calls.find(([url, init]) => String(url).includes('/ai/runs') && init?.method === 'POST');
    expect(JSON.parse(createCall[1].body)).toMatchObject({
      mode: 'pending',
      limit: 50,
      filters: { source_sites: ['jobsdb'] },
      all_pending_acknowledged: false,
    });
  });

  it('shows actionable Jobs profile readiness feedback for a 409', async () => {
    installFetch({
      overviewPayload: { ...overview, active_runs: 0 },
      runs: [completedRun],
      createRunResponse: {
        status: 409,
        payload: { detail: 'jobs profile is not configured' },
      },
    });
    const user = userEvent.setup();
    render(<AIEnrichmentPage />);

    await user.click(await screen.findByLabelText('jobsdb'));
    await waitFor(() => expect(screen.getByText('12 match · 12 will run')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Run 12 filtered jobs' }));

    expect(await screen.findByText(/jobs profile is not configured/i)).toBeInTheDocument();
    expect(screen.getByText(/configure and successfully test the Jobs profile/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open AI Settings/i })).toHaveAttribute('href', '#settings?section=ai-runtime&profile=jobs&return=ai');
  });

  it('preserves the active-run ID for a structured 409 conflict', async () => {
    installFetch({
      overviewPayload: { ...overview, active_runs: 0 },
      runs: [completedRun],
      createRunResponse: {
        status: 409,
        payload: { detail: { code: 'active_run_exists', run_id: 'run-conflict-9' } },
      },
    });
    const user = userEvent.setup();
    render(<AIEnrichmentPage />);

    await user.click(await screen.findByLabelText('jobsdb'));
    await waitFor(() => expect(screen.getByText('12 match · 12 will run')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Run 12 filtered jobs' }));

    expect(await screen.findByText('Another run is active: run-conflict-9')).toBeInTheDocument();
  });

  it('submits source-qualified path IDs when different Sources reuse a label', async () => {
    installFetch({
      overviewPayload: { ...overview, active_runs: 0 },
      runs: [completedRun],
      filterOptions: sourceQualifiedFilterOptions,
    });
    const user = userEvent.setup();
    render(<AIEnrichmentPage />);

    await user.click(await screen.findByLabelText(
      'jobsdb · Information Technology (jobsdb:6281)',
    ));

    await waitFor(() => {
      const previewCall = globalThis.fetch.mock.calls
        .filter(([url]) => String(url).includes('/ai/pending/preview'))
        .at(-1);
      expect(JSON.parse(previewCall[1].body).filters).toMatchObject({
        source_classification_ids: ['jobsdb:6281'],
        source_subclassification_ids: [],
      });
    });
    expect(screen.getByLabelText(
      'ctgoodjobs · Information Technology (ctgoodjobs:021)',
    )).not.toBeChecked();
  });

  it('requires ephemeral acknowledgement and confirmation for an all-pending run', async () => {
    installFetch({ overviewPayload: { ...overview, active_runs: 0 }, runs: [completedRun] });
    const user = userEvent.setup();
    render(<AIEnrichmentPage />);

    expect(await screen.findByRole('button', { name: 'Run 0 filtered jobs' })).toBeDisabled();
    await user.click(screen.getByText(/I understand this will select/i));
    await waitFor(() => expect(screen.getByText('12 match · 12 will run')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Run 12 filtered jobs' }));
    expect(window.confirm).toHaveBeenCalledOnce();
    expect(JSON.parse(window.localStorage.getItem('ai-enrichment-filtered-run:v1'))).not.toHaveProperty('all_pending_acknowledged');
  });

  it('persists ordinary filters and Reset clears them', async () => {
    installFetch({ overviewPayload: { ...overview, active_runs: 0 }, runs: [completedRun] });
    const user = userEvent.setup();
    const { unmount } = render(<AIEnrichmentPage />);
    await user.click(await screen.findByLabelText('jobsdb'));
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem('ai-enrichment-filtered-run:v1')).filters.source_sites).toEqual(['jobsdb']));
    unmount();

    render(<AIEnrichmentPage />);
    expect(await screen.findByLabelText('jobsdb')).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByLabelText('jobsdb')).not.toBeChecked();
    expect(window.localStorage.getItem('ai-enrichment-filtered-run:v1')).toBeNull();
  });

  it('keeps a stored absent Origin visible and requires acknowledgement after explicit removal', async () => {
    window.localStorage.setItem('ai-enrichment-filtered-run:v1', JSON.stringify({
      filters: { source_sites: ['jobsdb'] }, limit: 17,
    }));
    installFetch({
      overviewPayload: { ...overview, active_runs: 0 }, runs: [completedRun],
      previewCount: 0, filterOptions: { sources: [] },
    });
    const user = userEvent.setup();
    render(<AIEnrichmentPage />);
    const summary = await screen.findByRole('region', { name: 'Selected filters' });
    const remove = within(summary).getByRole('button', { name: 'Remove jobsdb from Origins' });
    await waitFor(() => expect(summary).toHaveTextContent('Not in current choices'));
    await waitFor(() => {
      const call = globalThis.fetch.mock.calls.filter(([url]) => String(url).includes('/ai/pending/preview')).at(-1);
      expect(JSON.parse(call[1].body)).toMatchObject({
        filters: { source_sites: ['jobsdb'] }, limit: 17, all_pending_acknowledged: false,
      });
    });
    expect(screen.queryByText(/I understand this will select/i)).not.toBeInTheDocument();
    await user.click(remove);
    expect(screen.queryByRole('region', { name: 'Selected filters' })).not.toBeInTheDocument();
    expect(screen.getByText(/I understand this will select/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Run 0 filtered jobs' })).toBeDisabled();
    expect(JSON.parse(window.localStorage.getItem('ai-enrichment-filtered-run:v1'))).toMatchObject({
      filters: { source_sites: [] }, limit: 17,
    });
    expect(globalThis.fetch.mock.calls.filter(([url]) => String(url).includes('/ai/pending/preview'))
      .every(([, init]) => JSON.parse(init.body).filters.source_sites.length > 0)).toBe(true);
  });

  it('removes only the requested condition while Manual-only classification controls are hidden', async () => {
    window.localStorage.setItem('ai-enrichment-filtered-run:v1', JSON.stringify({
      filters: {
        source_sites: ['manual'], source_classification_ids: ['jobsdb:999'],
        source_subclassification_ids: ['jobsdb:9999'], posted_date_from: '2026-01-01',
      }, limit: 17,
    }));
    installFetch({
      overviewPayload: { ...overview, active_runs: 0 }, runs: [completedRun],
      filterOptions: { sources: [{ source_site: 'manual', classifications: [] }] },
    });
    const user = userEvent.setup();
    render(<AIEnrichmentPage />);
    const summary = await screen.findByRole('region', { name: 'Selected filters' });
    expect(screen.queryByLabelText('Search Source Classifications')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Search Source Subclassifications')).not.toBeInTheDocument();
    await user.click(within(summary).getByRole('button', { name: 'Remove jobsdb:999 from Source Classifications' }));
    expect(within(summary).getByRole('button', { name: 'Remove jobsdb:9999 from Source Subclassifications' })).toBeInTheDocument();
    await waitFor(() => {
      const call = globalThis.fetch.mock.calls.filter(([url]) => String(url).includes('/ai/pending/preview')).at(-1);
      expect(JSON.parse(call[1].body)).toMatchObject({
        filters: {
          source_sites: ['manual'], source_classification_ids: [],
          source_subclassification_ids: ['jobsdb:9999'], posted_date_from: '2026-01-01',
        }, limit: 17,
      });
    });
    expect(JSON.parse(window.localStorage.getItem('ai-enrichment-filtered-run:v1')).filters.source_subclassification_ids).toEqual(['jobsdb:9999']);
    await user.click(within(summary).getByRole('button', { name: 'Remove jobsdb:9999 from Source Subclassifications' }));
    await waitFor(() => {
      const call = globalThis.fetch.mock.calls.filter(([url]) => String(url).includes('/ai/pending/preview')).at(-1);
      expect(JSON.parse(call[1].body).filters).toMatchObject({
        source_sites: ['manual'], source_classification_ids: [], source_subclassification_ids: [],
        posted_date_from: '2026-01-01',
      });
    });
  });

  it('exposes rejected and mixed stored conditions through search and preserves exact scoped submission', async () => {
    const filters = {
      source_sites: ['jobsdb', 'unknown'], source_classification_ids: ['jobsdb:6281', 'jobsdb:999'],
      source_subclassification_ids: ['jobsdb:6287', 'jobsdb:9999'],
      posted_date_from: '2026-01-01', posted_date_to: '2026-02-01',
    };
    window.localStorage.setItem('ai-enrichment-filtered-run:v1', JSON.stringify({ filters, limit: 29 }));
    installFetch({
      overviewPayload: { ...overview, active_runs: 0 }, runs: [completedRun],
      filterOptions: sourceQualifiedFilterOptions,
    });
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn((url, init) => (
      String(url).includes('/ai/pending/preview') && JSON.parse(init.body).filters.source_sites.includes('unknown')
        ? jsonResponse({ detail: 'Unknown Origin selection' }, 422)
        : originalFetch(url, init)
    ));
    const user = userEvent.setup();
    render(<AIEnrichmentPage />);
    const summary = await screen.findByRole('region', { name: 'Selected filters' });
    await screen.findByText(/Unknown Origin selection/);
    await user.type(screen.getByLabelText('Search Origins'), 'no matching option');
    await user.type(screen.getByLabelText('Search Source Classifications'), 'no matching option');
    expect(within(summary).getByRole('button', { name: 'Remove jobsdb · Information Technology (jobsdb:6281) from Source Classifications' })).toBeInTheDocument();
    expect(within(summary).getByRole('button', { name: 'Remove jobsdb:999 from Source Classifications' })).toBeInTheDocument();
    expect(within(summary).getByRole('button', { name: 'Remove jobsdb:9999 from Source Subclassifications' })).toBeInTheDocument();
    await user.click(within(summary).getByRole('button', { name: 'Remove unknown from Origins' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Run 12 filtered jobs' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Run 12 filtered jobs' }));
    await waitFor(() => {
      const create = globalThis.fetch.mock.calls.find(([url, init]) => String(url).endsWith('/ai/runs') && init?.method === 'POST');
      expect(JSON.parse(create[1].body)).toMatchObject({
        filters: { ...filters, source_sites: ['jobsdb'] }, limit: 29, all_pending_acknowledged: false,
      });
    });
    expect(window.confirm).not.toHaveBeenCalled();
  });

  it('retains selections during metadata loading and failure and marks absence only after successful retry', async () => {
    window.localStorage.setItem('ai-enrichment-filtered-run:v1', JSON.stringify({
      filters: { source_sites: ['manual'] }, limit: 19,
    }));
    installFetch({ filterOptions: { sources: [] } });
    const originalFetch = globalThis.fetch;
    let resolveChoices;
    const pendingChoices = new Promise((resolve) => { resolveChoices = resolve; });
    let pending = true;
    globalThis.fetch = vi.fn((url, init) => String(url).endsWith('/filter-options') && pending
      ? pendingChoices : originalFetch(url, init));
    const user = userEvent.setup();
    render(<AIEnrichmentPage />);
    const summary = await screen.findByRole('region', { name: 'Selected filters' });
    expect(within(summary).getByRole('button', { name: 'Remove Manual Entry from Origins' })).toBeInTheDocument();
    expect(within(summary).queryByText('Not in current choices')).not.toBeInTheDocument();
    await act(async () => { resolveChoices(await jsonResponse({}, 503)); });
    const retry = await screen.findByRole('button', { name: 'Retry filter choices' });
    expect(within(summary).queryByText('Not in current choices')).not.toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem('ai-enrichment-filtered-run:v1'))).toMatchObject({
      filters: { source_sites: ['manual'] }, limit: 19,
    });
    pending = false;
    await user.click(retry);
    await waitFor(() => expect(summary).toHaveTextContent('Not in current choices'));
    expect(within(summary).getByRole('button', { name: 'Remove Manual Entry from Origins' })).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem('ai-enrichment-filtered-run:v1')).filters.source_sites).toEqual(['manual']);
  });

  it('clears prior all-pending acknowledgement when the final summary condition is removed', async () => {
    installFetch({ overviewPayload: { ...overview, active_runs: 0 }, runs: [completedRun] });
    const user = userEvent.setup();
    render(<AIEnrichmentPage />);
    await user.click(await screen.findByText(/I understand this will select/i));
    await screen.findByText('12 match · 12 will run');
    await user.click(screen.getByLabelText('jobsdb'));
    await user.click(screen.getByRole('button', { name: 'Remove jobsdb from Origins' }));
    expect(screen.getByLabelText('I understand this will select from all pending AI-eligible jobs.')).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Run 0 filtered jobs' })).toBeDisabled();
    expect(screen.queryByText('12 match · 12 will run')).not.toBeInTheDocument();
    expect(window.confirm).not.toHaveBeenCalled();
  });

  it('uses available labels for retained conditions outside the current selector cascade', async () => {
    window.localStorage.setItem('ai-enrichment-filtered-run:v1', JSON.stringify({
      filters: {
        source_sites: ['manual'], source_classification_ids: ['jobsdb:6281'],
        source_subclassification_ids: ['jobsdb:6287'],
      }, limit: 17,
    }));
    installFetch({ filterOptions: {
      sources: [...sourceQualifiedFilterOptions.sources, { source_site: 'manual', classifications: [] }],
    } });
    render(<AIEnrichmentPage />);
    const summary = await screen.findByRole('region', { name: 'Selected filters' });
    await waitFor(() => expect(screen.queryByText('Loading filter choices…')).not.toBeInTheDocument());
    expect(within(summary).getByRole('button', { name: 'Remove jobsdb · Information Technology (jobsdb:6281) from Source Classifications' })).toBeInTheDocument();
    expect(within(summary).getByRole('button', { name: 'Remove jobsdb · Information Technology / Security (jobsdb:6287) from Source Subclassifications' })).toBeInTheDocument();
    expect(within(summary).queryByText('Not in current choices')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Search Source Classifications')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Search Source Subclassifications')).not.toBeInTheDocument();
  });

  it('treats Manual Entry as an Origin without Source classification filters', async () => {
    installFetch({
      overviewPayload: { ...overview, active_runs: 0 },
      runs: [completedRun],
      filterOptions: {
        sources: [
          ...sourceQualifiedFilterOptions.sources,
          { source_site: 'manual', classification_paths: [], classifications: [] },
        ],
      },
    });
    const user = userEvent.setup();
    render(<AIEnrichmentPage />);

    await user.click(await screen.findByLabelText('Manual Entry'));

    expect(screen.queryByLabelText('Search Source Classifications')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Search Source Subclassifications')).not.toBeInTheDocument();
    await waitFor(() => {
      const previewCall = globalThis.fetch.mock.calls
        .filter(([url]) => String(url).includes('/ai/pending/preview'))
        .at(-1);
      expect(JSON.parse(previewCall[1].body)).toMatchObject({
        filters: { source_sites: ['manual'] },
        all_pending_acknowledged: false,
      });
    });
  });

  it.each(['jobsdb', 'ctgoodjobs', 'offertoday'])('launches a scoped %s run without classification evidence', async (source) => {
    installFetch({
      overviewPayload: { ...overview, active_runs: 0 }, runs: [completedRun], previewCount: 1,
      filterOptions: { sources: [{ source_site: source, classification_paths: [], classifications: [] }] },
    });
    const user = userEvent.setup();
    render(<AIEnrichmentPage />);
    await user.click(await screen.findByLabelText(source));
    expect(screen.getByLabelText('Search Source Classifications')).toBeInTheDocument();
    expect(screen.getByLabelText('Search Source Subclassifications')).toBeInTheDocument();
    const launch = await screen.findByRole('button', { name: 'Run 1 filtered jobs' });
    await waitFor(() => expect(launch).toBeEnabled());
    await user.click(launch);
    await waitFor(() => {
      const create = globalThis.fetch.mock.calls.find(([url, init]) => String(url).endsWith('/ai/runs') && init?.method === 'POST');
      expect(create).toBeTruthy();
      expect(JSON.parse(create[1].body)).toMatchObject({
        filters: { source_sites: [source], source_classification_ids: [], source_subclassification_ids: [] },
        all_pending_acknowledged: false,
      });
    });
    expect(window.confirm).not.toHaveBeenCalled();
  });

  it('stops an active run from its card and renders stopping as active', async () => {
    const user = userEvent.setup();
    render(<AIEnrichmentPage />);
    await user.click(await screen.findByRole('button', { name: 'Stop' }));
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/ai/runs/run-active-4/stop', expect.objectContaining({ method: 'POST', signal: expect.any(AbortSignal) }));

    installFetch({ runs: [{ ...activeRun, status: 'stopping' }, failedRun] });
    render(<AIEnrichmentPage />);
    expect(await screen.findByRole('button', { name: /Stopping/i })).toBeDisabled();
    expect(screen.getByText('No new jobs will start.')).toBeInTheDocument();
  });

  it('retries failed items inline only when the active slot is free', async () => {
    installFetch({ overviewPayload: { ...overview, active_runs: 0 }, runs: [failedRun, completedRun] });
    const user = userEvent.setup();
    render(<AIEnrichmentPage />);
    await user.click(await screen.findByRole('button', { name: /Retry failed/i }));
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/ai/runs/run-failed-3/retry-failed', expect.objectContaining({ method: 'POST', signal: expect.any(AbortSignal) }));
  });

  it('copies the visible run UUID for debugging', async () => {
    const user = userEvent.setup();
    render(<AIEnrichmentPage />);
    await user.click(await screen.findByRole('button', { name: 'Copy run UUID run-active-4' }));
    expect(await screen.findByText('Copied run UUID run-active-4.')).toBeInTheDocument();
  });

  it.each(['missing', 'method', 'noncallable', 'getter', 'rejected'])('keeps %s clipboard failure local and never claims a copied UUID', async kind => {
    const user = userEvent.setup();
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    try {
      Object.defineProperty(navigator, 'clipboard', kind === 'getter'
        ? { configurable: true, get() { throw Error('Private clipboard getter'); } }
        : { configurable: true, value: kind === 'missing' ? undefined : kind === 'method' ? {}
          : kind === 'noncallable' ? { writeText: 1 }
            : { writeText: vi.fn().mockRejectedValue(Error('Private clipboard denial')) } });
      render(<AIEnrichmentPage />);
      const button = await screen.findByRole('button', { name: 'Copy run UUID run-active-4' });
      await user.click(button);
      const card = button.closest('article');
      const status = await within(card).findByRole('status', { name: 'Run UUID copy run-active-4' });
      expect(status).toHaveTextContent('Unable to copy the run UUID. Select and copy the UUID shown above.');
      expect(status).not.toHaveTextContent('Private');
      expect(screen.queryByText('Copied run UUID run-active-4.')).not.toBeInTheDocument();
      expect(card).toHaveTextContent('run-active-4'); expect(button).toHaveFocus();
    } finally {
      Object.defineProperty(navigator, 'clipboard', originalClipboard);
    }
  });

  it.each(['create', 'retry', 'stop'])('preserves the confirmed %s receipt and inspection link throughout an unrelated copy', async kind => {
    installFetch({ overviewPayload: { ...overview, active_runs: kind === 'stop' ? 1 : 0 },
      runs: kind === 'stop' ? [activeRun, failedRun] : [failedRun, completedRun], previewCount: 1 });
    const user = userEvent.setup(); render(<AIEnrichmentPage />);
    if (kind === 'create') {
      await user.click(await screen.findByLabelText('jobsdb'));
      const launch = await screen.findByRole('button', { name: 'Run 1 filtered jobs' });
      await waitFor(() => expect(launch).toBeEnabled()); await user.click(launch);
    } else await user.click(await screen.findByRole('button', { name: kind === 'stop' ? 'Stop' : /Retry failed jobs/ }));
    const receiptId = kind === 'create' ? 'filtered-run' : kind === 'retry' ? 'retry-run' : activeRun.id;
    const inspectName = `Inspect submitted run ${receiptId}`;
    const inspect = await screen.findByRole('link', { name: inspectName });
    const receipt = inspect.closest('[role="status"]'), original = receipt.textContent;
    let release;
    const writeText = vi.fn(() => new Promise(resolve => { release = resolve; }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const button = screen.getByRole('button', { name: 'Copy run UUID run-failed-3' });
    await user.click(button);
    expect(screen.getByRole('link', { name: inspectName })).toHaveAttribute('href', `#ai?run=${receiptId}`);
    expect(receipt).toHaveTextContent(original);
    await act(async () => { release(); });
    expect(await within(button.closest('article')).findByRole('status', { name: 'Run UUID copy run-failed-3' })).toHaveTextContent('Copied run UUID run-failed-3.');
    expect(receipt).toHaveTextContent(original); expect(screen.getByRole('link', { name: inspectName })).toBeVisible();
    expect(writeText).toHaveBeenCalledOnce(); expect(writeText).toHaveBeenCalledWith(failedRun.id);
  });

  it('preserves a rejected command and its Settings recovery when copying fails', async () => {
    installFetch({ overviewPayload: { ...overview, active_runs: 0 }, runs: [failedRun, completedRun], previewCount: 1,
      createRunResponse: { status: 409, payload: { detail: 'Jobs runtime must be tested first.' } } });
    const user = userEvent.setup(); render(<AIEnrichmentPage />);
    await user.click(await screen.findByLabelText('jobsdb'));
    const launch = await screen.findByRole('button', { name: 'Run 1 filtered jobs' });
    await waitFor(() => expect(launch).toBeEnabled()); await user.click(launch);
    await screen.findByText('Jobs runtime must be tested first.');
    const settings = screen.getByRole('link', { name: 'Open AI Settings' }), rejection = settings.closest('[role="alert"]');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockRejectedValue(Error('Private denial')) } });
    const copy = screen.getByRole('button', { name: 'Copy run UUID run-failed-3' }); await user.click(copy);
    expect(await within(copy.closest('article')).findByRole('status', { name: 'Run UUID copy run-failed-3' })).toHaveTextContent('Unable to copy');
    expect(rejection).toHaveTextContent('Jobs runtime must be tested first.'); expect(settings).toBeVisible();
  });

  it('owns one pending UUID write through synchronous duplicates, later focus and explicit recovery', async () => {
    const user = userEvent.setup(); let resolveCopy, rejectCopy;
    const writeText = vi.fn(() => new Promise((resolve, reject) => { resolveCopy = resolve; rejectCopy = reject; }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    render(<AIEnrichmentPage />);
    await screen.findByRole('button', { name: 'Copy run UUID run-active-4' });
    await act(async () => {});
    const button = screen.getByRole('button', { name: 'Copy run UUID run-active-4' });
    button.focus(); act(() => { button.click(); button.click(); });
    expect(writeText).toHaveBeenCalledOnce(); expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toHaveAttribute('aria-disabled', 'true'); expect(button).not.toBeDisabled(); expect(button).toHaveFocus();
    await user.keyboard('{Enter} '); expect(writeText).toHaveBeenCalledOnce();
    const refresh = screen.getByRole('button', { name: 'Refresh AI console' }); refresh.focus();
    await act(async () => { rejectCopy(Error('Private denial')); });
    expect(refresh).toHaveFocus(); expect(button).toHaveAttribute('aria-busy', 'false');
    expect(within(button.closest('article')).getByRole('status', { name: 'Run UUID copy run-active-4' })).toHaveTextContent('Unable to copy');
    await user.click(button); expect(writeText).toHaveBeenCalledTimes(2);
    await act(async () => { resolveCopy(); });
    expect(within(button.closest('article')).getByRole('status', { name: 'Run UUID copy run-active-4' })).toHaveTextContent('Copied run UUID run-active-4.');
    expect(button).toHaveFocus();
  });

  it.each(['resolve', 'reject'])('ignores late %s copy feedback after the monitor card is replaced', async outcome => {
    const user = userEvent.setup(); let resolveCopy, rejectCopy;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(() => new Promise((resolve, reject) => { resolveCopy = resolve; rejectCopy = reject; })) } });
    render(<AIEnrichmentPage />);
    await user.click(await screen.findByRole('button', { name: 'Copy run UUID run-active-4' }));
    installFetch({ overviewPayload: { ...overview, active_runs: 0 }, runs: [completedRun] });
    await user.click(screen.getByRole('button', { name: 'Refresh AI console' }));
    const current = await screen.findByRole('button', { name: `Copy run UUID ${completedRun.id}` }); current.focus();
    await act(async () => { if (outcome === 'resolve') resolveCopy(); else rejectCopy(Error('Private old denial')); });
    expect(current).toHaveFocus(); expect(screen.queryByText('Copied run UUID run-active-4.')).not.toBeInTheDocument();
    expect(screen.queryByText('Unable to copy the run UUID.')).not.toBeInTheDocument();
    expect(within(current.closest('article')).queryByRole('status', { name: `Run UUID copy ${completedRun.id}` })).not.toBeInTheDocument();
  });

  it('polls while a run is active and pauses once the page is hidden', async () => {
    vi.useFakeTimers();
    render(<AIEnrichmentPage />);
    await act(async () => Promise.resolve());
    const initialOverviewCalls = globalThis.fetch.mock.calls.filter(([url]) => String(url).includes('/ai/overview')).length;
    await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
    expect(globalThis.fetch.mock.calls.filter(([url]) => String(url).includes('/ai/overview')).length).toBeGreaterThan(initialOverviewCalls);

    await act(async () => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });
    const hiddenCallCount = globalThis.fetch.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    expect(globalThis.fetch).toHaveBeenCalledTimes(hiddenCallCount);
  });
});

beforeEach(() => { window.localStorage.clear(); window.history.replaceState(null, '', '#ai'); });

it('uses actual created membership rather than the preview in its receipt', async () => {
  installFetch({ overviewPayload: { ...overview, active_runs: 0 }, runs: [completedRun],
    createRunResponse: { status: 200, payload: { ...excludedRun, id: 'actual-run', total_items: 3, excluded_items: 3 } },
  });
  render(<AIEnrichmentPage />);
  await userEvent.click(await screen.findByLabelText('jobsdb'));
  await userEvent.click(await screen.findByRole('button', { name: 'Run 12 filtered jobs' }));
  expect(await screen.findByText('Filtered run submitted for 0 jobs; 3 excluded by taxonomy.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Inspect submitted run actual-run' })).toHaveAttribute('href', '#ai?run=actual-run');
});

it('invalidates an existing preview immediately when its limit changes', async () => {
  installFetch({ overviewPayload: { ...overview, active_runs: 0 }, runs: [completedRun] });
  const original = globalThis.fetch;
  globalThis.fetch = vi.fn((url, init) => {
    if (String(url).endsWith('/ai/pending/preview') && JSON.parse(init.body).limit === 7) return new Promise(() => {});
    return original(url, init);
  });
  render(<AIEnrichmentPage />);
  await userEvent.click(await screen.findByLabelText('jobsdb'));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Run 12 filtered jobs' })).toBeEnabled());
  const limit = screen.getByLabelText('Pending Limit');
  await userEvent.clear(limit);
  await userEvent.type(limit, '7');
  expect(screen.getByRole('button', { name: /Run .* filtered jobs/ })).toBeDisabled();
  expect(screen.queryByText('12 match · 12 will run')).not.toBeInTheDocument();
});

it('retries unavailable filter choices without requiring a page reload', async () => {
  installFetch();
  const original = globalThis.fetch;
  let unavailable = true;
  globalThis.fetch = vi.fn((url, init) => String(url).endsWith('/filter-options') && unavailable ? jsonResponse({}, 503) : original(url, init));
  render(<AIEnrichmentPage />);
  const retry = await screen.findByRole('button', { name: 'Retry filter choices' });
  unavailable = false;
  await userEvent.click(retry);
  expect(await screen.findByLabelText('jobsdb')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Retry filter choices' })).not.toBeInTheDocument();
});

it('rejects malformed filter choices without clearing stored selections or issuing commands', async () => {
  window.localStorage.setItem('ai-enrichment-filtered-run:v1', JSON.stringify({
    filters: { source_sites: ['jobsdb'] }, limit: 19,
  }));
  installFetch({ overviewPayload: { ...overview, active_runs: 0 }, runs: [completedRun] });
  const original = globalThis.fetch;
  let malformed = true;
  globalThis.fetch = vi.fn((url, init) => {
    if (String(url).endsWith('/filter-options') && malformed) {
      return jsonResponse({ sources: [{ source_site: 'jobsdb', classifications: null }] });
    }
    if (String(url).endsWith('/filter-options')) return jsonResponse({ sources: [] });
    return original(url, init);
  });

  render(<AIEnrichmentPage />);
  const summary = await screen.findByRole('region', { name: 'Selected filters' });
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('AI pending filter choices response is unavailable.');
  expect(within(summary).getByRole('button', { name: 'Remove jobsdb from Origins' })).toBeInTheDocument();
  expect(globalThis.fetch.mock.calls.filter(([, request]) => request?.method === 'POST')).toHaveLength(0);

  malformed = false;
  await userEvent.click(within(alert).getByRole('button', { name: 'Retry filter choices' }));
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  expect(within(summary).getByRole('button', { name: 'Remove jobsdb from Origins' })).toBeInTheDocument();
  expect(summary).toHaveTextContent('Not in current choices');
  expect(globalThis.fetch.mock.calls.filter(([, request]) => request?.method === 'POST')).toHaveLength(0);
});
