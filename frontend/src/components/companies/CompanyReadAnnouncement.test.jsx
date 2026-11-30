import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiFetchJson } from '../../api/client';
import CompaniesPage from './CompaniesPage';
import CompanyDetailModal from './CompanyDetailModal';

vi.mock('../../api/client', async original => ({ ...await original(), apiFetchJson: vi.fn() }));
vi.mock('../../api/capabilities', () => ({ fetchCapabilities: async () => ({}) }));
const alpha = { id: 'alpha', company_id: 'alpha', name: 'Alpha Company', ai_description: null };
const beta = { id: 'beta', company_id: 'beta', name: 'Beta Company', ai_description: 'Saved Beta description 中文' };
const deferred = () => { let resolve, reject; const promise = new Promise((done, fail) => { resolve = done; reject = fail; }); return { promise, resolve, reject }; };
const payload = (items = [alpha], page = 1, total = 2) => ({ items, page, page_size: 25, total, total_pages: Math.ceil(total / 25) });
const listCalls = () => apiFetchJson.mock.calls.filter(([url]) => new URL(url, 'http://localhost').pathname === '/api/companies');
const updates = () => screen.getByRole('status', { name: 'Company list updates', exact: true });
const input = () => screen.getByRole('textbox', { name: 'Search companies', exact: true });
function reads(handler) {
  apiFetchJson.mockImplementation(async (url, options) => {
    const parsed = new URL(url, 'http://localhost');
    if (parsed.pathname === '/api/companies') return handler(parsed, options);
    if (parsed.pathname.endsWith('/current')) return null;
    if (parsed.pathname.endsWith('/items')) return { items: [] };
    if (parsed.pathname.endsWith('/capabilities')) return {};
    throw new Error(`Unexpected read ${parsed.pathname}`);
  });
}
beforeEach(() => { sessionStorage.clear(); window.history.replaceState(null, '', '#companies'); reads(() => payload()); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it('keeps initial and accepted completion in the same polite status outside busy results', async () => {
  const first = deferred(); reads(() => first.promise); render(<CompaniesPage />);
  const status = updates(); expect(status).toHaveTextContent('Loading companies...');
  expect(status).toHaveAttribute('aria-live', 'polite'); expect(status).toHaveAttribute('aria-atomic', 'true');
  expect(status.closest('[aria-busy="true"]')).toBeNull();
  const result = screen.getByRole('region', { name: 'Company results', exact: true });
  expect(result).toHaveAttribute('aria-busy', 'true');
  expect(within(result).queryByRole('status')).not.toBeInTheDocument();
  await act(async () => first.resolve(payload()));
  await waitFor(() => expect(status).toHaveTextContent('Company list loaded. 2 matching companies. Page 1 of 1.'));
  expect(updates()).toBe(status); expect(result).toHaveAttribute('aria-busy', 'false');
  expect(listCalls()).toHaveLength(1);
});

it('keeps accepted completion quiet during unapplied editing and independent run reads', async () => {
  const user = userEvent.setup(); render(<CompaniesPage />);
  await waitFor(() => expect(updates()).toHaveTextContent('Company list loaded. 2 matching companies. Page 1 of 1.'));
  const status = updates(), text = status.textContent;
  await user.type(input(), 'Later unapplied 中文');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh run status', exact: true })).toHaveAttribute('aria-busy', 'false'));
  await user.click(screen.getByRole('button', { name: 'Refresh run status', exact: true }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh run status', exact: true })).toHaveAttribute('aria-busy', 'false'));
  expect(updates()).toBe(status); expect(status.textContent).toBe(text); expect(listCalls()).toHaveLength(1);
});

it('clears current failure and retains the node through exact requested retry to genuine zero', async () => {
  const user = userEvent.setup(), failed = deferred(); let count = 0;
  reads(() => ++count === 2 ? failed.promise : count > 2 ? payload([], 1, 0) : payload());
  render(<CompaniesPage />); await waitFor(() => expect(updates()).toHaveTextContent('Company list loaded. 2 matching companies. Page 1 of 1.'));
  const status = updates(), card = screen.getByRole('button', { name: 'Open details for Alpha Company' });
  await user.type(input(), 'Applied query'); await user.click(screen.getByRole('button', { name: 'Search', exact: true }));
  expect(status).toHaveTextContent('Refreshing companies. Last loaded results remain available.'); expect(card).toBeVisible();
  await act(async () => failed.reject(new Error('Current list unavailable')));
  expect(await screen.findByRole('alert', { name: 'Company list read error' })).toHaveTextContent('Current list unavailable');
  expect(status).toBeEmptyDOMElement(); const captured = listCalls()[1][0];
  await user.clear(input()); await user.type(input(), 'Later unapplied');
  await user.click(screen.getByRole('button', { name: 'Retry company list', exact: true }));
  await waitFor(() => expect(status).toHaveTextContent('Company list loaded. No companies matched the applied search.'));
  expect(updates()).toBe(status); expect(listCalls()[2][0]).toBe(captured); expect(input()).toHaveValue('Later unapplied');
});

it('does not complete an invalid initial response and announces singular successful retry', async () => {
  const user = userEvent.setup(); let count = 0; reads(() => ++count === 1 ? { ...payload(), items: null } : payload([alpha], 1, 1));
  render(<CompaniesPage />); await screen.findByRole('alert', { name: 'Company list read error' });
  const status = updates(); expect(status).toBeEmptyDOMElement();
  await user.click(screen.getByRole('button', { name: 'Retry company list', exact: true }));
  await waitFor(() => expect(status).toHaveTextContent('Company list loaded. 1 matching company. Page 1 of 1.'));
  expect(updates()).toBe(status);
});

it('announces only the final accepted page through repeated shrinking-page correction', async () => {
  const user = userEvent.setup(), final = deferred(); let shrinking = false;
  reads(url => {
    const current = Number(url.searchParams.get('page'));
    return !shrinking ? payload([alpha], current, 76) : current === 4 ? payload([], 4, 51)
      : current === 3 ? payload([], 3, 26) : final.promise;
  });
  render(<CompaniesPage />); await waitFor(() => expect(updates()).toHaveTextContent('Page 1 of 4.'));
  for (const current of [2, 3]) { await user.click(screen.getByRole('button', { name: 'Next', exact: true })); await waitFor(() => expect(updates()).toHaveTextContent(`Page ${current} of 4.`)); }
  const status = updates(), messages = [], observer = new MutationObserver(() => messages.push(status.textContent));
  observer.observe(status, { subtree: true, childList: true, characterData: true });
  try {
    shrinking = true; await user.click(screen.getByRole('button', { name: 'Next', exact: true }));
    await waitFor(() => expect(new URL(listCalls().at(-1)[0], 'http://localhost').searchParams.get('page')).toBe('2'));
    expect(status).toHaveTextContent('Refreshing companies. Last loaded results remain available.');
    expect(messages.every(text => text === 'Refreshing companies. Last loaded results remain available.')).toBe(true);
    await act(async () => final.resolve(payload([alpha], 2, 26)));
    await waitFor(() => expect(status).toHaveTextContent('Company list loaded. 26 matching companies. Page 2 of 2.'));
    expect(updates()).toBe(status); expect(messages).not.toContain('Company list loaded. 51 matching companies. Page 3 of 3.');
  } finally { observer.disconnect(); }
});

it.each(['success', 'failure'])('ignores obsolete %s and finally while replacement read owns the announcement', async outcome => {
  const user = userEvent.setup(), old = deferred(), current = deferred(); let count = 0;
  reads(() => ++count === 2 ? old.promise : count === 3 ? current.promise : payload());
  render(<CompaniesPage />); await waitFor(() => expect(updates()).toHaveTextContent('Company list loaded. 2 matching companies. Page 1 of 1.'));
  const status = updates(); await user.click(screen.getByRole('button', { name: 'Search', exact: true }));
  await user.type(input(), 'Replacement'); await user.click(screen.getByRole('button', { name: 'Search', exact: true }));
  expect(listCalls()[1][1].signal.aborted).toBe(true);
  await act(async () => outcome === 'success' ? old.resolve(payload([beta], 1, 1)) : old.reject(new Error('Obsolete list failure')));
  expect(status).toHaveTextContent('Refreshing companies. Last loaded results remain available.');
  expect(screen.getByRole('region', { name: 'Company results' })).toHaveAttribute('aria-busy', 'true');
  expect(screen.queryByRole('alert', { name: 'Company list read error' })).not.toBeInTheDocument();
  await act(async () => current.resolve(payload([beta], 1, 1)));
  await waitFor(() => expect(status).toHaveTextContent('Company list loaded. 1 matching company. Page 1 of 1.'));
  expect(updates()).toBe(status);
});

it('keeps the current read status inside the same retained detail through failure and explicit retry', async () => {
  const user = userEvent.setup(), failed = deferred(), retried = deferred(); let count = 0;
  reads(() => ++count === 2 ? failed.promise : count === 3 ? retried.promise : payload([beta]));
  render(<CompaniesPage />); const card = await screen.findByRole('button', { name: 'Open details for Beta Company' });
  await user.click(screen.getByRole('button', { name: 'Refresh companies', exact: true })); await user.click(card);
  const dialog = screen.getByRole('dialog'), status = within(dialog).getByRole('status', { name: 'Company list updates', exact: true });
  expect(status).toHaveTextContent('Refreshing Company list. Last loaded details remain available.');
  expect(status).toHaveAttribute('aria-live', 'polite'); expect(status).toHaveAttribute('aria-atomic', 'true');
  expect(status.closest('[aria-busy="true"]')).toBeNull(); expect(dialog).toHaveTextContent(beta.ai_description);
  await act(async () => failed.reject(new Error('Detail list read unavailable')));
  expect(within(dialog).getByRole('alert')).toHaveTextContent('Detail list read unavailable'); expect(status).toBeEmptyDOMElement();
  const retry = within(dialog).getByRole('button', { name: 'Retry company list', exact: true }); await user.click(retry);
  expect(within(dialog).getByRole('button', { name: 'Refreshing company list...', exact: true })).toBe(retry);
  expect(status).toHaveTextContent('Refreshing Company list. Last loaded details remain available.');
  await act(async () => retried.resolve(payload([beta], 1, 1)));
  await waitFor(() => expect(status).toHaveTextContent('Company list loaded. 1 matching company. Page 1 of 1.'));
  expect(screen.getByRole('dialog')).toBe(dialog); expect(within(dialog).getByRole('status', { name: 'Company list updates', exact: true })).toBe(status);
  expect(dialog).toHaveTextContent(beta.ai_description); expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
  await user.keyboard('{Escape}'); expect(card).toHaveFocus();
});

it('preserves standalone legacy detail pending status without the optional read announcement', () => {
  render(<CompanyDetailModal company={beta} descriptionText={beta.ai_description} isRefreshingList onRetryList={() => {}} onClose={() => {}} />);
  expect(within(screen.getByRole('dialog')).getByRole('status')).toHaveTextContent('Last loaded details remain available.');
});
