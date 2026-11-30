import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CompaniesPage from './CompaniesPage';

const company = { id: 'company-a', company_id: 'a', name: 'Saved Company', ai_description: 'Previously saved useful description.' };
const failedItem = { company_id: company.id, status: 'failed', error_message: 'Provider returned empty content.' };
const run = { id: 'run-a', mode: 'regenerate_existing', status: 'failed', total_items: 1, completed_items: 0, failed_items: 1, pending_items: 0 };
const response = (payload) => ({ ok: true, json: async () => payload });

function setup({ initial = run, readError = false, itemsError = false } = {}) {
  const state = { initial, readError, itemsError, items: [failedItem] };
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    const path = new URL(url, 'http://localhost').pathname;
    if (options.method === 'POST') throw new Error('Unexpected mutation during read recovery');
    if (path === '/api/companies') return response({ items: [company], total: 1, total_pages: 1, page: 1, page_size: 25 });
    if (path === '/api/capabilities') return response({ ai: { companies: { web_search: { available: true } } } });
    if (path.endsWith('/items')) {
      if (state.itemsError) throw new Error('Item connection lost');
      return response({ items: state.items });
    }
    if (path.includes('/enrichment-runs/')) {
      if (state.readError) throw new Error('Run connection lost');
      return response(state.initial);
    }
    throw new Error(`Unexpected read ${path}`);
  }));
  return state;
}

afterEach(() => vi.unstubAllGlobals());

describe('Company run outcomes and read recovery', () => {
  it.each([
    ['completed', 'Completed', 'success', 'Completed regenerating'],
    ['completed_with_failures', 'Completed With Failures', 'warning', 'Completed with failures'],
    ['failed', 'Failed', 'danger', 'Failed to regenerate'],
    ['future_status', 'Unknown', 'muted', 'status is unavailable'],
  ])('renders %s with truthful copy and a distinct tone', async (status, label, tone, copy) => {
    const counts = status === 'completed' ? { completed_items: 1, failed_items: 0 }
      : status === 'completed_with_failures' ? { total_items: 2, completed_items: 1, failed_items: 1 } : {};
    setup({ initial: { ...run, ...counts, status } });
    render(<CompaniesPage />);
    const panel = await screen.findByRole('status', { name: 'Latest Company run' });
    expect(within(panel).getByText(label)).toBeInTheDocument();
    expect(panel).toHaveClass(`companies-run-outcome ${tone}`);
    expect(panel).toHaveTextContent(copy);
    expect(screen.queryByText(/Finished regenerating/)).not.toBeInTheDocument();
  });

  it('keeps the saved description separate from a failed regeneration attempt', async () => {
    setup();
    render(<CompaniesPage />);
    const card = await screen.findByRole('button', { name: 'Open details for Saved Company' });
    await waitFor(() => expect(within(card).getByText('Failed')).toBeInTheDocument());
    fireEvent.click(card);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(company.ai_description);
    expect(dialog).toHaveTextContent(failedItem.error_message);
    expect(dialog).toHaveTextContent('Previously saved description is still available.');
  });

  it('recovers an initial failed run read using GET only', async () => {
    const state = setup({ readError: true });
    render(<CompaniesPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not read run status');
    expect(screen.queryByRole('status', { name: 'Latest Company run' })).not.toBeInTheDocument();
    state.readError = false;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh run status' }));
    await screen.findByRole('status', { name: 'Latest Company run' });
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(fetch.mock.calls.every(([, options]) => !options?.method || options.method === 'GET')).toBe(true);
  });

  it('retains known failed items on a failed item read and recovers explicitly', async () => {
    const state = setup();
    render(<CompaniesPage />);
    const card = await screen.findByRole('button', { name: 'Open details for Saved Company' });
    await waitFor(() => expect(within(card).getByText('Failed')).toBeInTheDocument());
    state.itemsError = true;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh run status' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not read item results');
    expect(within(card).getByText('Failed')).toBeInTheDocument();
    state.itemsError = false;
    await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh run status' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Refresh run status' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(within(card).getByText('Failed')).toBeInTheDocument();
    expect(fetch.mock.calls.every(([, options]) => !options?.method || options.method === 'GET')).toBe(true);
  });

  it('keeps a saved description visible while its replacement is running', async () => {
    const state = setup({ initial: { ...run, status: 'running' } });
    state.items = [{ company_id: company.id, status: 'running' }];
    render(<CompaniesPage />);
    const card = await screen.findByRole('button', { name: 'Open details for Saved Company' });
    await waitFor(() => expect(within(card).getByText('Generating')).toBeInTheDocument());
    fireEvent.click(card);
    expect(screen.getByRole('dialog')).toHaveTextContent(company.ai_description);
    expect(screen.queryByText('Generating company description...')).not.toBeInTheDocument();
  });

  it('ignores a late failed manual read after a new retry run is acknowledged', async () => {
    setup();
    const originalFetch = globalThis.fetch;
    let rejectOld;
    vi.stubGlobal('fetch', vi.fn((url, options = {}) => {
      const path = new URL(url, 'http://localhost').pathname;
      if (path.endsWith('/retry-failed')) return response({ ...run, id: 'new-run', status: 'pending', failed_items: 0, pending_items: 1 });
      if (path.endsWith('/new-run/items')) return response({ items: [] });
      if (path.endsWith('/new-run')) return response({ ...run, id: 'new-run', status: 'pending', failed_items: 0, pending_items: 1 });
      if (path.endsWith('/run-a')) return new Promise((resolve, reject) => { rejectOld = reject; });
      return originalFetch(url, options);
    }));
    render(<CompaniesPage />);
    await screen.findByRole('status', { name: 'Latest Company run' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh run status' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Refresh run status' }));
    await waitFor(() => expect(rejectOld).toBeTypeOf('function'));
    fireEvent.click(screen.getByRole('button', { name: 'Retry failed items' }));
    await screen.findByText('Queued for execution');
    rejectOld(new Error('Late old-run read failure'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh run status' })).toBeEnabled());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(within(screen.getByRole('button', { name: 'Open details for Saved Company' })).queryByText('Failed')).not.toBeInTheDocument();
  });

  it.each([null, { ...run, id: 'wrong-run' }, { ...run, failed_items: '1' }])('retains the complete known run after damaged exact status %j', async bad => {
    const state = setup();
    render(<CompaniesPage />);
    const panel = await screen.findByRole('status', { name: 'Latest Company run' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh run status' })).toHaveAttribute('aria-busy', 'false'));
    state.initial = bad;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh run status' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not read run status');
    expect(panel).toHaveTextContent('Failed to regenerate descriptions for 1 companies. 0 succeeded, 1 failed.');
    state.initial = run;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh run status' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(fetch.mock.calls.every(([, options]) => !options?.method || options.method === 'GET')).toBe(true);
  });

  it('treats damaged initial discovery as unavailable and recovers a real no-run response', async () => {
    const state = setup({ initial: {} });
    render(<CompaniesPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('The latest run status is unavailable');
    expect(screen.queryByRole('status', { name: 'Latest Company run' })).not.toBeInTheDocument();
    state.initial = null;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh run status' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(screen.queryByRole('status', { name: 'Latest Company run' })).not.toBeInTheDocument();
  });

  it('retains failed membership and saved detail when an item container is missing', async () => {
    setup();
    const originalFetch = globalThis.fetch;
    let damaged = false;
    vi.stubGlobal('fetch', vi.fn((url, options) => new URL(url, 'http://localhost').pathname.endsWith('/items') && damaged
      ? response({}) : originalFetch(url, options)));
    render(<CompaniesPage />);
    const card = await screen.findByRole('button', { name: 'Open details for Saved Company' });
    await waitFor(() => expect(within(card).getByText('Failed')).toBeInTheDocument());
    damaged = true;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh run status' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not read item results');
    expect(within(card).getByText('Failed')).toBeInTheDocument();
    fireEvent.click(card);
    expect(screen.getByRole('dialog')).toHaveTextContent(company.ai_description);
    expect(screen.getByRole('dialog')).toHaveTextContent(failedItem.error_message);
  });

  it('rejects mixed item damage wholly, then accepts real empty membership without erasing global failures', async () => {
    const state = setup();
    render(<CompaniesPage />);
    const card = await screen.findByRole('button', { name: 'Open details for Saved Company' });
    await waitFor(() => expect(within(card).getByText('Failed')).toBeInTheDocument());
    state.items = [failedItem, null];
    fireEvent.click(screen.getByRole('button', { name: 'Refresh run status' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not read item results');
    expect(within(card).getByText('Failed')).toBeInTheDocument();
    state.items = [];
    await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh run status' })).toHaveAttribute('aria-busy', 'false'));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh run status' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(within(card).getByText('AI Ready')).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Latest Company run' })).toHaveTextContent('1 failed');
  });

  it('ignores a late damaged exact run after a new retry identity is acknowledged', async () => {
    setup();
    const originalFetch = globalThis.fetch;
    let resolveOld;
    vi.stubGlobal('fetch', vi.fn((url, options = {}) => {
      const path = new URL(url, 'http://localhost').pathname;
      if (path.endsWith('/retry-failed')) return response({ ...run, id: 'new-run', status: 'pending', failed_items: 0, pending_items: 1 });
      if (path.endsWith('/new-run/items')) return response({ items: [] });
      if (path.endsWith('/new-run')) return response({ ...run, id: 'new-run', status: 'pending', failed_items: 0, pending_items: 1 });
      if (path.endsWith('/run-a')) return new Promise(resolve => { resolveOld = resolve; });
      return originalFetch(url, options);
    }));
    render(<CompaniesPage />);
    await screen.findByRole('status', { name: 'Latest Company run' });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh run status' }));
    await waitFor(() => expect(resolveOld).toBeTypeOf('function'));
    fireEvent.click(screen.getByRole('button', { name: 'Retry failed items' }));
    await screen.findByText('Queued for execution');
    resolveOld(response({ id: 'wrong-id', failed_items: {} }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh run status' })).toHaveAttribute('aria-busy', 'false'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('Queued for execution')).toBeInTheDocument();
  });
});
