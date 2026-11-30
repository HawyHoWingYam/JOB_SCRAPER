import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import CompaniesPage from './CompaniesPage';

const company = { id: 'company-a', name: 'Saved Company', ai_description: 'Saved useful description.' };
const failed = { id: 'failed-run', status: 'failed', mode: 'regenerate_existing', total_items: 1, pending_items: 0, completed_items: 0, failed_items: 1 };
const item = { company_id: company.id, status: 'failed', error_message: 'Saved failure evidence.' };
const key = 'company-enrichment-command-review:v1';
const response = (payload, status = 200) => ({ ok: status < 400, status, json: async () => payload,
  headers: new Headers({ 'X-Request-ID': 'company-command-request-id' }) });

function setup({ initial = null, receipt = {}, postError = null } = {}) {
  const state = { initial, receipt, postError, current: initial, exact: failed, company, readError: null, body: null, posts: [], reads: [] };
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    const path = new URL(url, 'http://localhost').pathname;
    if (options.method === 'POST') {
      state.posts.push({ path, options });
      if (state.postError) throw state.postError;
      return typeof state.body === 'function' ? state.body(options) : state.body || response(state.receipt);
    }
    state.reads.push(path);
    if (path === '/api/companies') return response({ items: [state.company], total: 1, total_pages: 1 });
    if (path === '/api/capabilities') return response({ ai: { companies: { web_search: { available: true } } } });
    if (path.endsWith('/items')) return response({ items: state.initial ? [item] : [] });
    if (state.readError) throw state.readError;
    if (path.endsWith('/current')) return response(state.current);
    return response(state.exact);
  }));
  return state;
}

beforeEach(() => { window.sessionStorage.clear(); vi.spyOn(window, 'confirm').mockReturnValue(true); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const region = () => screen.getByRole('region', { name: 'Unconfirmed Company run command', exact: true });
const launch = () => screen.getByRole('button', { name: 'Generate Missing Descriptions', exact: true });

it.each(['create', 'retry'])('retains known records after a malformed %s receipt and reviews without replay', async kind => {
  const state = setup({ initial: kind === 'retry' ? failed : null });
  render(<CompaniesPage />);
  await screen.findByRole('button', { name: 'Open details for Saved Company' });
  if (kind === 'retry') await screen.findByRole('status', { name: 'Latest Company run' });
  fireEvent.click(kind === 'retry' ? screen.getByRole('button', { name: 'Retry failed items' }) : launch());
  expect(await screen.findByRole('region', { name: 'Unconfirmed Company run command' })).toHaveTextContent('may have been accepted');
  expect(launch()).toBeDisabled(); expect(state.posts).toHaveLength(1);
  const saved = JSON.parse(sessionStorage.getItem(key));
  expect(saved.kind).toBe(kind); expect(saved).not.toHaveProperty('body');
  const count = state.posts.length;
  fireEvent.click(within(region()).getByRole('button', { name: 'Check current runs' }));
  await within(region()).findByText('Current records were read successfully.');
  expect(state.posts).toHaveLength(count);
  const ack = within(region()).getByRole('button', { name: 'I have reviewed current runs' }); ack.focus(); fireEvent.click(ack);
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Unconfirmed Company run command' })).not.toBeInTheDocument());
  expect(screen.getByRole('button', { name: 'Refresh run status' })).toHaveFocus();
  expect(sessionStorage.getItem(key)).toBeNull();
});

it('excludes synchronous duplicate submissions before disabled render', async () => {
  const state = setup(); let release;
  state.body = { ...response({}), json: () => new Promise(resolve => { release = resolve; }) };
  render(<CompaniesPage />); await screen.findByRole('button', { name: 'Open details for Saved Company' });
  act(() => { launch().click(); launch().click(); });
  await waitFor(() => expect(release).toBeTypeOf('function'));
  expect(state.posts).toHaveLength(1);
  await act(async () => release({}));
});

it('restores response loss and actual diagnostic after same-tab remount without a POST', async () => {
  const state = setup({ postError: new Error('Connection lost after acceptance') });
  const owner = render(<CompaniesPage />); await screen.findByRole('button', { name: 'Open details for Saved Company' });
  fireEvent.click(launch()); await screen.findByRole('region', { name: 'Unconfirmed Company run command' });
  const diagnostic = region().textContent.match(/req-[a-f0-9-]+/)[0];
  owner.unmount(); render(<CompaniesPage />);
  expect(region()).toHaveTextContent(diagnostic); expect(state.posts).toHaveLength(1);
});

it('bounds a real command body at 15 seconds and keeps uncertain submission context', async () => {
  const state = setup(); state.body = options => ({ ...response({}), json: () => new Promise((_, reject) => {
    options.signal.addEventListener('abort', () => reject(new DOMException('Body aborted', 'AbortError')), { once: true });
  }) });
  render(<CompaniesPage />); await screen.findByRole('button', { name: 'Open details for Saved Company' });
  vi.useFakeTimers(); fireEvent.click(launch());
  await act(async () => { await Promise.resolve(); });
  expect(state.posts).toHaveLength(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
  expect(region()).toHaveTextContent(/timed out/i); expect(state.posts).toHaveLength(1);
  expect(sessionStorage.getItem(key)).toBeTruthy();
});

it('keeps a valid empty create response distinct from unconfirmed receipt', async () => {
  setup({ receipt: { status: 'empty', run: null } }); render(<CompaniesPage />);
  await screen.findByRole('button', { name: 'Open details for Saved Company' }); fireEvent.click(launch());
  expect(await screen.findByText('All Companies already have AI descriptions.')).toBeInTheDocument();
  expect(sessionStorage.getItem(key)).toBeNull();
});

it('keeps known readiness rejection separate from uncertain acceptance', async () => {
  const state = setup(); state.body = response({ detail: 'Test the Company profile first.' }, 409);
  render(<CompaniesPage />); await screen.findByRole('button', { name: 'Open details for Saved Company' }); fireEvent.click(launch());
  expect(await screen.findByRole('alert')).toHaveTextContent('Test the Company profile first.');
  expect(screen.queryByRole('region', { name: 'Unconfirmed Company run command' })).not.toBeInTheDocument();
  expect(sessionStorage.getItem(key)).toBeNull();
});

it('keeps damaged review blocked and ordinary refresh cannot acknowledge a command', async () => {
  const state = setup(); render(<CompaniesPage />);
  await screen.findByRole('button', { name: 'Open details for Saved Company' }); fireEvent.click(launch());
  await screen.findByRole('region', { name: 'Unconfirmed Company run command' }); state.current = {};
  fireEvent.click(within(region()).getByRole('button', { name: 'Check current runs' }));
  expect(await within(region()).findByRole('alert', { name: 'Company command review error' })).toHaveTextContent('unavailable');
  expect(within(region()).queryByRole('button', { name: 'I have reviewed current runs' })).not.toBeInTheDocument();
  state.current = null; fireEvent.click(screen.getByRole('button', { name: 'Refresh run status' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh run status' })).toHaveAttribute('aria-busy', 'false'));
  expect(region()).toBeInTheDocument(); expect(state.posts).toHaveLength(1);
});

it('accepts an existing active receipt but uses only its exact decoded GET for presentation', async () => {
  const state = setup({ receipt: { id: 'active-run', status: 'running', total_items: 1, current_company_name: {} } });
  state.exact = { ...failed, id: 'active-run', status: 'pending', pending_items: 1, failed_items: 0 };
  render(<CompaniesPage />); await screen.findByRole('button', { name: 'Open details for Saved Company' }); fireEvent.click(launch());
  await screen.findByText('Queued for execution');
  expect(screen.getByText(/Company run active-run acknowledged/)).toBeInTheDocument();
  expect(state.reads).toContain('/api/companies/enrichment-runs/active-run');
  expect(screen.queryByText(/run started|new run created/i)).not.toBeInTheDocument();
  expect(sessionStorage.getItem(key)).toBeNull();
});

it('keeps confirmed receipt separate from failed exact GET and recovers that acknowledged identity', async () => {
  const state = setup({ initial: failed, receipt: { id: 'new-run', status: 'pending', total_items: 1 } });
  state.exact = {};
  render(<CompaniesPage />); await screen.findByRole('status', { name: 'Latest Company run' });
  fireEvent.click(screen.getByRole('button', { name: 'Retry failed items' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not read run status');
  expect(screen.getByRole('status', { name: 'Latest Company run' })).toHaveTextContent('1 failed');
  expect(screen.queryByRole('region', { name: 'Unconfirmed Company run command' })).not.toBeInTheDocument();
  expect(sessionStorage.getItem(key)).toBeNull(); expect(screen.getByRole('button', { name: 'Retry failed items' })).toBeDisabled();
  state.exact = { ...failed, id: 'new-run', status: 'pending', failed_items: 0, pending_items: 1 };
  fireEvent.click(screen.getByRole('button', { name: 'Refresh run status' }));
  await screen.findByText('Queued for execution'); expect(state.posts).toHaveLength(1);
  expect(state.reads.filter(path => path.endsWith('/new-run'))).toHaveLength(2);
});

it('keeps uncertain500 diagnostic and scope, with a current-null causal warning', async () => {
  const state = setup(); state.body = response({ detail: 'Receipt delivery unavailable' }, 500);
  render(<CompaniesPage />); await screen.findByRole('button', { name: 'Open details for Saved Company' }); fireEvent.click(launch());
  await screen.findByRole('region', { name: 'Unconfirmed Company run command' });
  expect(region()).toHaveTextContent('company-command-request-id');
  fireEvent.click(within(region()).getByRole('button', { name: 'Check current runs' }));
  expect(await within(region()).findByText(/No current run was returned/)).toHaveTextContent('does not prove');
  expect(state.posts).toHaveLength(1);
});

it('rereads current saved descriptions when explicit review discovers a completed replacement', async () => {
  const state = setup({ initial: failed });
  render(<CompaniesPage />); await screen.findByRole('status', { name: 'Latest Company run' });
  const input = screen.getByRole('textbox', { name: 'Search companies' });
  fireEvent.change(input, { target: { value: 'later unapplied draft' } });
  fireEvent.click(screen.getByRole('button', { name: 'Retry failed items' }));
  await screen.findByRole('region', { name: 'Unconfirmed Company run command' });
  state.current = { ...failed, id: 'replacement-run', status: 'completed', failed_items: 0, completed_items: 1 };
  state.company = { ...company, ai_description: 'Current saved replacement.' };
  fireEvent.click(within(region()).getByRole('button', { name: 'Check current runs' }));
  await within(region()).findByText(/Current run: replacement-run/);
  fireEvent.click(screen.getByRole('button', { name: 'Open details for Saved Company' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Current saved replacement.');
  expect(input).toHaveValue('later unapplied draft');
  expect(state.reads.filter(path => path === '/api/companies')).toHaveLength(2);
  expect(state.posts).toHaveLength(1);
});

it('bounds explicit command review at its actual body deadline without permitting replay', async () => {
  const state = setup(); render(<CompaniesPage />);
  await screen.findByRole('button', { name: 'Open details for Saved Company' }); fireEvent.click(launch());
  await screen.findByRole('region', { name: 'Unconfirmed Company run command' });
  const originalFetch = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn((url, options) => String(url).endsWith('/current')
    ? Promise.resolve({ ...response(null), json: () => new Promise((_, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('Body aborted', 'AbortError')), { once: true });
    }) }) : originalFetch(url, options)));
  vi.useFakeTimers(); fireEvent.click(within(region()).getByRole('button', { name: 'Check current runs' }));
  await act(async () => { await Promise.resolve(); await vi.advanceTimersByTimeAsync(15000); });
  expect(within(region()).getByRole('alert', { name: 'Company command review error' })).toHaveTextContent(/timed out/i);
  expect(within(region()).queryByRole('button', { name: 'I have reviewed current runs' })).not.toBeInTheDocument();
  expect(launch()).toBeDisabled(); expect(state.posts).toHaveLength(1);
});

it('shows exact missing target evidence without inferring that the command was rejected', async () => {
  const state = setup({ receipt: { id: 'possibly-accepted', status: 'pending', total_items: 'damaged' } });
  render(<CompaniesPage />); await screen.findByRole('button', { name: 'Open details for Saved Company' }); fireEvent.click(launch());
  await screen.findByRole('region', { name: 'Unconfirmed Company run command' });
  const originalFetch = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn((url, options) => String(url).endsWith('/possibly-accepted')
    ? Promise.resolve(response({ detail: 'Run not found' }, 404)) : originalFetch(url, options)));
  fireEvent.click(within(region()).getByRole('button', { name: 'Check current runs' }));
  expect(await within(region()).findByText(/Run possibly-accepted was not found/)).toHaveTextContent('does not prove');
  expect(region()).toHaveTextContent('No current run was returned'); expect(state.posts).toHaveLength(1);
});

it('excludes duplicate checks and preserves later focus', async () => {
  const state = setup(); render(<CompaniesPage />);
  await screen.findByRole('button', { name: 'Open details for Saved Company' }); fireEvent.click(launch());
  await screen.findByRole('region', { name: 'Unconfirmed Company run command' });
  const oldFetch = globalThis.fetch; let release;
  vi.stubGlobal('fetch', vi.fn((url, options) => new URL(url, 'http://localhost').pathname.endsWith('/current')
    ? new Promise(resolve => { release = resolve; }) : oldFetch(url, options)));
  const check = within(region()).getByRole('button', { name: 'Check current runs' });
  act(() => { check.click(); check.click(); });
  await waitFor(() => expect(release).toBeTypeOf('function'));
  expect(globalThis.fetch.mock.calls.filter(([url]) => String(url).endsWith('/current'))).toHaveLength(1);
  const input = screen.getByRole('textbox', { name: 'Search companies' }); input.focus();
  await act(async () => release(response(null)));
  await within(region()).findByText('Current records were read successfully.');
  expect(input).toHaveFocus(); expect(state.posts).toHaveLength(1);
});

it('retains interrupted delivery on unmount and ignores its late accepted receipt', async () => {
  const state = setup(); let release;
  state.body = { ...response({}), json: () => new Promise(resolve => { release = resolve; }) };
  const owner = render(<CompaniesPage />); await screen.findByRole('button', { name: 'Open details for Saved Company' }); fireEvent.click(launch());
  await waitFor(() => expect(release).toBeTypeOf('function'));
  const signal = state.posts[0].options.signal; owner.unmount(); expect(signal.aborted).toBe(true);
  render(<CompaniesPage />); expect(region()).toBeInTheDocument();
  await act(async () => release({ id: 'late-run', status: 'pending', total_items: 1 }));
  expect(region()).toBeInTheDocument(); expect(sessionStorage.getItem(key)).toBeTruthy(); expect(state.posts).toHaveLength(1);
});

it('keeps storage write failure recoverable in memory and malformed stored context blocked', async () => {
  const spy = vi.spyOn(Object.getPrototypeOf(window.sessionStorage), 'setItem').mockImplementation(() => { throw new Error('Storage unavailable'); });
  const state = setup(); const owner = render(<CompaniesPage />);
  await screen.findByRole('button', { name: 'Open details for Saved Company' }); fireEvent.click(launch());
  await screen.findByRole('region', { name: 'Unconfirmed Company run command' });
  expect(screen.getByText(/This tab could not save the command review/)).toBeInTheDocument(); expect(state.posts).toHaveLength(1);
  owner.unmount(); spy.mockRestore(); sessionStorage.setItem(key, '{broken');
  render(<CompaniesPage />); expect(region()).toHaveTextContent('previous command context could not be read');
  await screen.findByRole('button', { name: 'Open details for Saved Company' }); expect(launch()).toBeDisabled();
});
