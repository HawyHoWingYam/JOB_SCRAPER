import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CompaniesPage from './CompaniesPage';

const company = { id: 'company-a', company_id: 'a', name: 'Saved Company', ai_description: 'Saved useful description.' };
const run = { id: 'run-a', mode: 'regenerate_existing', status: 'failed', total_items: 1, completed_items: 0, failed_items: 1, pending_items: 0 };
const item = { company_id: company.id, status: 'failed', error_message: 'Saved failure' };
const response = data => ({ ok: true, json: async () => data });
const list = { items: [company], total: 1, total_pages: 1 };

function setup(initial = run) {
  const state = { initial, list: async () => response(list), metadata: async () => response(run),
    items: async () => response({ items: [item] }), command: async () => response(run), reads: [] };
  vi.stubGlobal('fetch', vi.fn((input, options = {}) => {
    const url = new URL(String(input), 'http://localhost');
    state.reads.push({ path: url.pathname, method: options.method || 'GET', signal: options.signal });
    if (options.method === 'POST') return state.command();
    if (url.pathname === '/api/companies') return state.list(options);
    if (url.pathname === '/api/capabilities') return Promise.resolve(response({}));
    if (url.pathname.endsWith('/items')) return state.items(options);
    if (url.pathname.endsWith('/current')) return Promise.resolve(response(state.initial));
    return state.metadata(options);
  }));
  return state;
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Company persistent refresh focus and guards', () => {
  it.each([false, true])('keeps list focus/ownership through held failure or success (fail=%s)', async fail => {
    const state = setup();
    render(<CompaniesPage />);
    await screen.findByRole('button', { name: 'Open details for Saved Company' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh run status' })).toBeEnabled());
    let release, reject;
    state.list = () => new Promise((resolve, fail) => { release = resolve; reject = fail; });
    const count = state.reads.filter(read => read.path === '/api/companies').length;
    const button = screen.getByRole('button', { name: 'Refresh companies' });
    button.focus();
    act(() => { fireEvent.click(button); fireEvent.click(button); });
    expect(button).not.toBeDisabled(); expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAttribute('aria-busy', 'true'); expect(button).toHaveFocus();
    expect(state.reads.filter(read => read.path === '/api/companies')).toHaveLength(count + 1);
    const signal = state.reads.at(-1).signal;
    fireEvent.click(button); expect(signal.aborted).toBe(false);
    expect(state.reads.filter(read => read.path === '/api/companies')).toHaveLength(count + 1);
    await act(async () => { if (fail) reject(new Error('List read unavailable')); else release(response(list)); });
    await waitFor(() => expect(button).toHaveAttribute('aria-disabled', 'false'));
    expect(button).toHaveAttribute('aria-busy', 'false'); expect(button).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Open details for Saved Company' })).toBeVisible();
    if (fail) expect(button).toHaveTextContent('Retry company list');
    expect(state.reads.every(read => read.method === 'GET')).toBe(true);
  });

  it.each([run, null])('keeps run/discovery focus and rejects duplicates during a held metadata read (%j)', async initial => {
    const state = setup(initial);
    render(<CompaniesPage />);
    await screen.findByRole('button', { name: 'Open details for Saved Company' });
    const button = screen.getByRole('button', { name: 'Refresh run status' });
    await waitFor(() => expect(button).toBeEnabled());
    let release;
    if (initial) state.metadata = () => new Promise(resolve => { release = resolve; });
    else {
      const original = fetch.getMockImplementation();
      fetch.mockImplementation((input, options) => String(input).endsWith('/current')
        ? new Promise(resolve => { release = resolve; }) : original(input, options));
    }
    const before = fetch.mock.calls.length;
    button.focus(); act(() => { fireEvent.click(button); fireEvent.click(button); });
    expect(button).not.toBeDisabled(); expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAttribute('aria-busy', 'true'); expect(button).toHaveFocus();
    expect(fetch).toHaveBeenCalledTimes(before + 1);
    fireEvent.click(button); expect(fetch).toHaveBeenCalledTimes(before + 1);
    await act(async () => release(response(run)));
    await waitFor(() => expect(button).toHaveAttribute('aria-disabled', 'false'));
    expect(button).toHaveFocus(); expect(button).toHaveAttribute('aria-busy', 'false');
  });

  it('blocks metadata refresh until the accepted item read settles', async () => {
    const state = setup();
    render(<CompaniesPage />);
    const card = await screen.findByRole('button', { name: 'Open details for Saved Company' });
    await waitFor(() => expect(card).toHaveTextContent('Failed'));
    const button = screen.getByRole('button', { name: 'Refresh run status' });
    await waitFor(() => expect(button).toBeEnabled());
    const held = [];
    state.items = options => new Promise(resolve => held.push({ resolve, signal: options.signal }));
    button.focus(); fireEvent.click(button);
    await waitFor(() => expect(held.length).toBeGreaterThan(0));
    await act(async () => {});
    expect(button).toHaveAttribute('aria-disabled', 'true'); expect(button).toHaveFocus();
    const before = state.reads.length;
    act(() => { fireEvent.click(button); fireEvent.click(button); });
    expect(state.reads).toHaveLength(before);
    expect(held.at(-1).signal.aborted).toBe(false);
    card.focus();
    await act(async () => { for (const request of held) request.resolve(response({ items: [item] })); });
    await waitFor(() => expect(button).toHaveAttribute('aria-disabled', 'false'));
    expect(card).toHaveFocus(); expect(card).toHaveTextContent('Failed');
  });

  it('blocks a run refresh during a generation command without disabling native focus', async () => {
    const state = setup();
    render(<CompaniesPage />);
    await screen.findByRole('button', { name: 'Open details for Saved Company' });
    const button = screen.getByRole('button', { name: 'Refresh run status' });
    await waitFor(() => expect(button).toBeEnabled());
    let release;
    state.command = () => new Promise(resolve => { release = resolve; });
    fireEvent.click(screen.getByRole('button', { name: 'Generate Missing Descriptions', exact: true }));
    expect(button).not.toBeDisabled(); expect(button).toHaveAttribute('aria-disabled', 'true');
    button.focus(); const before = state.reads.length;
    fireEvent.click(button); expect(state.reads).toHaveLength(before); expect(button).toHaveFocus();
    await act(async () => release(response(run)));
    await waitFor(() => expect(button).toHaveAttribute('aria-disabled', 'false'));
    expect(button).toHaveFocus();
  });
});
