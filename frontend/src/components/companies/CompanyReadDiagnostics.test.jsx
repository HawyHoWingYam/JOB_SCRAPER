import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CompaniesPage from './CompaniesPage';
import CompanyDetailModal from './CompanyDetailModal';

const company = { id: 'company-a', company_id: 'source-a', name: 'Saved Company',
  ai_description: 'Previously saved useful description.' };
const item = { company_id: company.id, status: 'failed', error_message: 'Provider returned empty content.' };
const run = { id: 'run-a', mode: 'regenerate_existing', status: 'failed',
  total_items: 1, completed_items: 0, failed_items: 1, pending_items: 0 };
const response = (payload, status = 200, requestId = null) => ({
  ok: status === 200, status, json: async () => payload,
  headers: new Headers(requestId ? { 'X-Request-ID': requestId } : {}),
});

describe('Company read diagnostic ownership', () => {
  let state, requests, user, copy;

  beforeEach(() => {
    window.sessionStorage.clear();
    user = userEvent.setup();
    copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    requests = [];
    state = { failures: {}, capability: { available: true }, holdRun: null, retryRun: null };
    vi.stubGlobal('fetch', vi.fn(async (input, options = {}) => {
      const url = new URL(input, 'http://localhost'), path = url.pathname;
      requests.push({ url, method: options.method || 'GET', signal: options.signal });
      if (options.method === 'POST') {
        if (path.endsWith('/retry-failed') && state.retryRun) return response(state.retryRun);
        throw new Error(`Unexpected command ${path}`);
      }
      const owner = path === '/api/companies' ? 'list'
        : path === '/api/capabilities' ? 'capability'
          : path.endsWith('/current') ? 'discovery'
            : path.endsWith('/items') ? 'items' : 'run';
      if (owner === 'run' && state.retryRun && path.endsWith(`/${state.retryRun.id}`)) return response(state.retryRun);
      if (owner === 'run' && state.holdRun) return state.holdRun(options);
      if (state.failures[owner]) return response({ detail: `${owner} read unavailable` }, 503, state.failures[owner]);
      if (owner === 'list') return response({ items: [company], total: 1, total_pages: 1, page: 1 });
      if (owner === 'capability') return response({ ai: { companies: { web_search: state.capability } } });
      if (owner === 'items') return response({ items: path.includes('/new-run/') ? [] : [item] });
      if (owner === 'discovery' || path.endsWith('/run-a')) return response(run);
      throw new Error(`Unexpected read ${path}`);
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const settled = async () => {
    await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh run status', exact: true })).toBeEnabled());
  };
  const ready = async () => {
    render(<CompaniesPage />);
    const card = await screen.findByRole('button', { name: 'Open details for Saved Company' });
    await waitFor(() => expect(within(card).getByText('Failed')).toBeInTheDocument());
    await settled();
    return card;
  };
  const copyExact = async (container, requestId) => {
    const before = requests.length;
    await user.click(within(container).getByRole('button', { name: 'Copy diagnostic ID' }));
    expect(copy).toHaveBeenLastCalledWith(requestId);
    expect(within(container).getByText('Copied', { exact: true })).toBeInTheDocument();
    expect(requests).toHaveLength(before);
  };
  const onlyReads = () => expect(requests.every(value => value.method === 'GET')).toBe(true);

  it('copies the list header ID and recovers the applied scope without applying a later draft', async () => {
    const card = await ready();
    state.failures.list = 'company-list-diagnostic';
    await user.click(screen.getByRole('button', { name: 'Refresh companies', exact: true }));
    const alert = await screen.findByRole('alert', { name: 'Company list read error' });
    expect(within(alert).getByText(state.failures.list)).toBeInTheDocument();
    expect(card).toBeVisible();
    await user.type(screen.getByLabelText('Search companies'), 'unapplied draft');
    await copyExact(alert, state.failures.list);
    delete state.failures.list;
    await user.click(screen.getByRole('button', { name: 'Retry company list', exact: true }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Search companies')).toHaveValue('unapplied draft');
    expect(requests.at(-1).url.searchParams.get('q')).toBeNull();
    expect(card).toBeVisible();
    onlyReads();
  });

  it('keeps the same list diagnostic copyable inside an open saved detail until its GET retry succeeds', async () => {
    const card = await ready();
    let finishRun;
    state.holdRun = () => new Promise(resolve => { finishRun = resolve; });
    await user.click(screen.getByRole('button', { name: 'Refresh run status', exact: true }));
    await user.click(card);
    const dialog = screen.getByRole('dialog');
    state.failures.list = 'company-modal-list-diagnostic';
    await act(async () => finishRun(response(run)));
    const id = await within(dialog).findByText(state.failures.list);
    const alert = id.closest('[role="alert"]');
    expect(dialog).toHaveTextContent(company.ai_description);
    await settled();
    await copyExact(alert, state.failures.list);
    expect(screen.getByRole('dialog')).toBe(dialog);
    delete state.failures.list;
    await user.click(within(alert).getByRole('button', { name: 'Retry company list', exact: true }));
    await waitFor(() => expect(within(dialog).queryByText('company-modal-list-diagnostic')).not.toBeInTheDocument());
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(dialog).toHaveTextContent(company.ai_description);
    expect(dialog).toHaveTextContent(item.error_message);
    await user.click(within(dialog).getByRole('button', { name: 'Close company details' }));
    expect(card).toHaveFocus();
    onlyReads();
  });

  it('copies an initial discovery ID and clears it through current-run GET recovery', async () => {
    state.failures.discovery = 'company-discovery-diagnostic';
    render(<CompaniesPage />);
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(state.failures.discovery)).toBeInTheDocument();
    expect(alert).toHaveTextContent('The latest run status is unavailable.');
    await settled();
    await copyExact(alert, state.failures.discovery);
    delete state.failures.discovery;
    await user.click(screen.getByRole('button', { name: 'Refresh run status', exact: true }));
    await screen.findByRole('status', { name: 'Latest Company run' });
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    onlyReads();
  });

  it.each(['run', 'items'])('keeps %s diagnostics scoped and resets Copied when another failure ID replaces it', async owner => {
    const card = await ready();
    const first = `company-${owner}-first-diagnostic`, next = `company-${owner}-next-diagnostic`;
    state.failures[owner] = first;
    await user.click(screen.getByRole('button', { name: 'Refresh run status', exact: true }));
    await screen.findByText(first);
    await settled();
    await copyExact(screen.getByRole('alert'), first);
    state.failures[owner] = next;
    await user.click(screen.getByRole('button', { name: 'Refresh run status', exact: true }));
    await screen.findByText(next);
    expect(screen.queryByText(first)).not.toBeInTheDocument();
    expect(screen.queryByText('Copied', { exact: true })).not.toBeInTheDocument();
    expect(within(card).getByText('Failed')).toBeInTheDocument();
    await settled();
    await copyExact(screen.getByRole('alert'), next);
    delete state.failures[owner];
    await user.click(screen.getByRole('button', { name: 'Refresh run status', exact: true }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(within(card).getByText('Failed')).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Latest Company run' })).toHaveTextContent('Failed');
    onlyReads();
  });

  it('retains both run and item diagnostic owners and clears only the successfully recovered owner', async () => {
    await ready();
    state.failures.items = 'company-items-independent';
    await user.click(screen.getByRole('button', { name: 'Refresh run status', exact: true }));
    await screen.findByText(state.failures.items);
    await settled();
    state.failures.run = 'company-run-independent';
    await user.click(screen.getByRole('button', { name: 'Refresh run status', exact: true }));
    await screen.findByText(state.failures.run);
    expect(screen.getByText(state.failures.items)).toBeInTheDocument();
    delete state.failures.run;
    await settled();
    await user.click(screen.getByRole('button', { name: 'Refresh run status', exact: true }));
    await waitFor(() => expect(screen.queryByText('company-run-independent')).not.toBeInTheDocument());
    expect(screen.getByText(state.failures.items)).toBeInTheDocument();
    delete state.failures.items;
    await settled();
    await user.click(screen.getByRole('button', { name: 'Refresh run status', exact: true }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    onlyReads();
  });

  it('copies a capability read ID without enabling Web Search and separates later readiness reasons', async () => {
    state.failures.capability = 'company-capability-diagnostic';
    const view = render(<CompaniesPage />);
    const id = await screen.findByText(state.failures.capability);
    const help = id.closest('#company-web-search-help');
    expect(help).toHaveTextContent('capability read unavailable');
    expect(screen.getByRole('checkbox', { name: 'Use Web Search for this run' })).toBeDisabled();
    await settled();
    await copyExact(help, state.failures.capability);
    view.unmount();
    delete state.failures.capability;
    state.capability = { available: false, reason: 'Test the current Company profile.' };
    const unavailable = render(<CompaniesPage />);
    await screen.findByText(state.capability.reason);
    expect(screen.queryByText('company-capability-diagnostic')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy diagnostic ID' })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Use Web Search for this run' })).toBeDisabled();
    unavailable.unmount();
    state.capability = { available: true };
    render(<CompaniesPage />);
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Use Web Search for this run' })).toBeEnabled());
    onlyReads();
  });

  it('discards an obsolete run header ID after the explicit retry acknowledges another run', async () => {
    const card = await ready();
    let finishOld, oldSignal;
    state.holdRun = options => new Promise(resolve => { finishOld = resolve; oldSignal = options.signal; });
    await user.click(screen.getByRole('button', { name: 'Refresh run status', exact: true }));
    state.retryRun = { ...run, id: 'new-run', status: 'pending', failed_items: 0, pending_items: 1 };
    await user.click(screen.getByRole('button', { name: 'Retry failed items', exact: true }));
    await screen.findByText('Queued for execution');
    expect(oldSignal.aborted).toBe(true);
    await act(async () => finishOld(response({ detail: 'Old run read failure' }, 503, 'obsolete-run-diagnostic')));
    await settled();
    expect(screen.queryByText('obsolete-run-diagnostic')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(within(card).queryByText('Failed')).not.toBeInTheDocument();
    expect(requests.filter(value => value.method === 'POST')).toHaveLength(1);
    expect(requests.find(value => value.method === 'POST').url.pathname).toBe('/api/companies/enrichment-runs/run-a/retry-failed');
  });

  it('renders a readable dialog error without an absent diagnostic fragment', () => {
    const props = { company, statusLabel: 'Ready', statusClassName: 'ready',
      descriptionText: company.ai_description, onRetryList: vi.fn(), onClose: vi.fn(), onRestoreFocus: vi.fn() };
    const view = render(<CompanyDetailModal {...props} listReadError={{ message: 'Plain list failure.', requestId: null }} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Plain list failure.');
    expect(screen.queryByText(/Diagnostic ID:/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy diagnostic ID' })).not.toBeInTheDocument();
    view.rerender(<CompanyDetailModal {...props} listReadError="Legacy plain list failure." />);
    expect(screen.getByRole('alert')).toHaveTextContent('Legacy plain list failure.');
    expect(screen.queryByText(/Diagnostic ID:/)).not.toBeInTheDocument();
  });
});
