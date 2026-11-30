import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CompaniesPage from './CompaniesPage';

const company = { id: 'saved-a', company_id: 'a', name: 'Saved Company', ai_description: 'Saved useful description.' };
const run = { id: 'run-a', mode: 'regenerate_existing', status: 'completed_with_failures', total_items: 1, completed_items: 0, failed_items: 1, pending_items: 0 };
const item = { company_id: company.id, status: 'failed', error_message: 'Saved generation failure' };
const list = { items: [company], total: 1, total_pages: 1 };
const response = (data, status = 200, requestId = '') => ({ ok: status === 200, status,
  headers: { get: key => key === 'X-Request-ID' ? requestId : null }, json: async () => data });

function setup() {
  const state = { list: async () => response(list), reads: [] };
  vi.stubGlobal('fetch', vi.fn((input, options = {}) => {
    const url = new URL(String(input), 'http://localhost');
    state.reads.push({ url, method: options.method || 'GET', signal: options.signal });
    if (url.pathname === '/api/companies') return state.list(options);
    if (url.pathname === '/api/capabilities') return Promise.resolve(response({}));
    if (url.pathname.endsWith('/items')) return Promise.resolve(response({ items: [item] }));
    return Promise.resolve(response(run));
  }));
  return state;
}

async function openRecovery(state) {
  const user = userEvent.setup();
  render(<CompaniesPage />);
  const card = await screen.findByRole('button', { name: 'Open details for Saved Company' });
  await waitFor(() => expect(card).toHaveTextContent('Failed'));
  state.list = async () => response({ detail: 'List delivery unavailable' }, 503, 'previous-list-id');
  await user.click(screen.getByRole('button', { name: 'Refresh companies', exact: true }));
  await screen.findByRole('alert', { name: 'Company list read error' });
  await user.click(card);
  const dialog = screen.getByRole('dialog');
  const retry = within(dialog).getByRole('button', { name: 'Retry company list', exact: true });
  retry.focus();
  return { user, card, dialog, retry, close: within(dialog).getByRole('button', { name: 'Close company details' }) };
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Company detail list retry focus', () => {
  it.each([false, true])('keeps the exact recovery control pending then settles success/failure (failure=%s)', async fail => {
    const state = setup();
    const { dialog, retry, close } = await openRecovery(state);
    let release;
    state.list = () => new Promise(resolve => { release = resolve; });
    fireEvent.click(retry);
    expect(retry).toBeInTheDocument(); expect(retry).not.toBeDisabled();
    expect(retry).toHaveAttribute('aria-disabled', 'true'); expect(retry).toHaveAttribute('aria-busy', 'true');
    expect(retry).toHaveFocus();
    expect(within(dialog).getByRole('status')).toHaveTextContent('Last loaded details remain available');
    expect(within(dialog).queryByText('previous-list-id')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('List delivery unavailable')).not.toBeInTheDocument();
    expect(within(dialog).getByText('Saved useful description.')).toBeVisible();
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Saved generation failure');
    await act(async () => release(fail ? response({ detail: 'Current list failure' }, 503, 'current-list-id') : response(list)));
    expect(screen.getByRole('dialog')).toBe(dialog);
    if (fail) {
      expect(within(dialog).getByRole('button', { name: 'Retry company list', exact: true })).toBe(retry);
      expect(retry).toHaveAttribute('aria-disabled', 'false'); expect(retry).toHaveAttribute('aria-busy', 'false');
      expect(retry).toHaveFocus(); expect(within(dialog).getByText('current-list-id')).toBeVisible();
    } else { expect(retry).not.toBeInTheDocument(); expect(close).toHaveFocus(); }
    expect(state.reads.every(read => read.method === 'GET')).toBe(true);
  });

  it('rejects same-tick and pending activations without aborting its current GET', async () => {
    const state = setup();
    const { retry } = await openRecovery(state);
    let release;
    state.list = () => new Promise(resolve => { release = resolve; });
    const before = state.reads.filter(read => read.url.pathname === '/api/companies').length;
    act(() => { fireEvent.click(retry); fireEvent.click(retry); });
    const reads = state.reads.filter(read => read.url.pathname === '/api/companies');
    expect(reads).toHaveLength(before + 1); expect(reads.at(-1).signal.aborted).toBe(false);
    fireEvent.click(retry); expect(state.reads.filter(read => read.url.pathname === '/api/companies')).toHaveLength(before + 1);
    await act(async () => release(response(list)));
  });

  it.each([false, true])('retains deliberate Close focus through pending success/failure (failure=%s)', async fail => {
    const state = setup();
    const { user, retry, close, dialog } = await openRecovery(state);
    let release;
    state.list = () => new Promise(resolve => { release = resolve; });
    fireEvent.click(retry); expect(retry).toHaveFocus();
    await user.tab(); expect(close).toHaveFocus();
    await act(async () => release(fail ? response({ detail: 'Later failure' }, 503, 'later-id') : response(list)));
    expect(close).toHaveFocus(); expect(screen.getByRole('dialog')).toBe(dialog);
  });

  it('allows Escape during pending recovery and cannot restore a closed dialog on settlement', async () => {
    const state = setup();
    const { user, retry, card } = await openRecovery(state);
    let release;
    state.list = () => new Promise(resolve => { release = resolve; });
    fireEvent.click(retry); expect(retry).toHaveFocus();
    await user.keyboard('{Escape}'); expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); expect(card).toHaveFocus();
    await act(async () => release(response(list)));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); expect(card).toHaveFocus();
  });
});
