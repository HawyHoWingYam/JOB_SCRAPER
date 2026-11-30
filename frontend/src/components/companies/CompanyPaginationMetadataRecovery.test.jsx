import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiFetchJson } from '../../api/client';
import CompaniesPage from './CompaniesPage';

vi.mock('../../api/client', async original => ({ ...await original(), apiFetchJson: vi.fn() }));
vi.mock('../../api/capabilities', () => ({ fetchCapabilities: async () => ({}) }));
const row = { id: 'company-a', company_id: 'source-a', name: 'Saved Company 中文', ai_description: 'Saved description 中文' };
const payload = (page = 1, total = 30, items = [row]) => ({ items, page, total, page_size: 25, total_pages: Math.ceil(total / 25) });
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { resolve, promise }; };
const calls = () => apiFetchJson.mock.calls.filter(([url]) => new URL(url, 'http://localhost').pathname === '/api/companies');
const updates = () => screen.getByRole('status', { name: 'Company list updates', exact: true });
const input = () => screen.getByRole('textbox', { name: 'Search companies', exact: true });
function reads(handler) { apiFetchJson.mockImplementation(async (url, options) => {
  const parsed = new URL(url, 'http://localhost');
  if (parsed.pathname === '/api/companies') return handler(parsed, options);
  if (parsed.pathname.endsWith('/current')) return null;
  if (parsed.pathname.endsWith('/items')) return { items: [] };
  if (parsed.pathname.endsWith('/capabilities')) return {};
  throw new Error(`Unexpected read ${parsed.pathname}`);
}); }
beforeEach(() => { sessionStorage.clear(); window.history.replaceState(null, '', '#companies'); reads(() => payload()); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it('keeps initial counts unknown after contradictory derived pages and accepts only valid retry', async () => {
  const user = userEvent.setup(); let count = 0; reads(() => ++count === 1 ? { ...payload(), total_pages: 0 } : payload());
  render(<CompaniesPage />);
  expect(await screen.findByRole('alert', { name: 'Company list read error' })).toHaveTextContent('Company list response is incomplete or invalid');
  expect(screen.getByText('Visible results').parentElement).toHaveTextContent('—'); expect(updates()).toBeEmptyDOMElement();
  expect(screen.queryByRole('button', { name: 'Open details for Saved Company 中文' })).not.toBeInTheDocument();
  const captured = calls()[0][0]; await user.click(screen.getByRole('button', { name: 'Retry company list', exact: true }));
  await waitFor(() => expect(updates()).toHaveTextContent('Company list loaded. 30 matching companies. Page 1 of 2.'));
  expect(calls()[1][0]).toBe(captured);
});

it.each(['pages', 'page', 'size', 'capacity'])('retains snapshot and later draft after invalid %s metadata until exact retry', async damage => {
  const user = userEvent.setup(); let count = 0;
  reads(() => {
    if (++count !== 2) return payload();
    return damage === 'pages' ? { ...payload(), total_pages: 1 } : damage === 'page' ? { ...payload(), page: 0 }
      : damage === 'size' ? { ...payload(), page_size: 0 } : { ...payload(), page_size: 1, total_pages: 30, items: [row, { ...row, id: 'other' }] };
  });
  render(<CompaniesPage />); const card = await screen.findByRole('button', { name: 'Open details for Saved Company 中文' });
  await user.click(screen.getByRole('button', { name: 'Refresh companies', exact: true }));
  await screen.findByRole('alert', { name: 'Company list read error' }); expect(card).toBeInTheDocument(); expect(updates()).toBeEmptyDOMElement();
  expect(screen.getByText('Page 1 of 2 (30 companies)', { exact: true })).toBeVisible();
  const captured = calls()[1][0]; await user.type(input(), 'Later unapplied 中文');
  await user.click(screen.getByRole('button', { name: 'Retry company list', exact: true }));
  await waitFor(() => expect(updates()).toHaveTextContent('Company list loaded. 30 matching companies. Page 1 of 2.'));
  expect(calls()).toHaveLength(3); expect(calls()[2][0]).toBe(captured); expect(input()).toHaveValue('Later unapplied 中文');
});

it('rejects malformed page2 before corrective GET and retains requested page for retry', async () => {
  const user = userEvent.setup(); let count = 0;
  reads(url => ++count === 2 ? { ...payload(2), total_pages: 1 } : payload(Number(url.searchParams.get('page'))));
  render(<CompaniesPage />); await screen.findByRole('button', { name: 'Open details for Saved Company 中文' });
  await user.click(screen.getByRole('button', { name: 'Next', exact: true }));
  await screen.findByRole('alert', { name: 'Company list read error' }); expect(calls()).toHaveLength(2);
  expect(screen.getByText(/^Requested:/)).toHaveTextContent('Page 2'); expect(updates()).toBeEmptyDOMElement();
  await user.click(screen.getByRole('button', { name: 'Retry company list', exact: true }));
  await waitFor(() => expect(updates()).toHaveTextContent('Page 2 of 2.')); expect(calls()[2][0]).toBe(calls()[1][0]);
});

it('keeps native saved detail and alert through unusable pagination and retry', async () => {
  const user = userEvent.setup(), held = deferred(); let count = 0;
  reads(() => ++count === 2 ? held.promise : payload()); render(<CompaniesPage />);
  const card = await screen.findByRole('button', { name: 'Open details for Saved Company 中文' });
  await user.click(screen.getByRole('button', { name: 'Refresh companies', exact: true })); await user.click(card);
  const dialog = screen.getByRole('dialog'); await act(async () => held.resolve({ ...payload(), page_size: 0 }));
  expect(within(dialog).getByRole('alert')).toHaveTextContent('Company list response is incomplete or invalid');
  expect(dialog).toHaveTextContent(row.ai_description); expect(within(dialog).getByRole('status', { name: 'Company list updates' })).toBeEmptyDOMElement();
  await user.click(within(dialog).getByRole('button', { name: 'Retry company list', exact: true }));
  await waitFor(() => expect(within(dialog).getByRole('status', { name: 'Company list updates' })).toHaveTextContent('Page 1 of 2.'));
  expect(screen.getByRole('dialog')).toBe(dialog); expect(dialog).toHaveTextContent(row.ai_description);
  await user.keyboard('{Escape}'); expect(card).toHaveFocus();
});

it('ignores obsolete contradictory metadata while a current read remains pending', async () => {
  const user = userEvent.setup(), old = deferred(), current = deferred(); let count = 0;
  reads(() => ++count === 2 ? old.promise : count === 3 ? current.promise : payload());
  render(<CompaniesPage />); await screen.findByRole('button', { name: 'Open details for Saved Company 中文' });
  await user.click(screen.getByRole('button', { name: 'Refresh companies', exact: true }));
  await user.type(input(), 'Replacement'); await user.click(screen.getByRole('button', { name: 'Search', exact: true }));
  expect(calls()[1][1].signal.aborted).toBe(true); await act(async () => old.resolve({ ...payload(), total_pages: 0 }));
  expect(updates()).toHaveTextContent('Refreshing companies. Last loaded results remain available.');
  expect(screen.getByRole('region', { name: 'Company results' })).toHaveAttribute('aria-busy', 'true');
  expect(screen.queryByRole('alert', { name: 'Company list read error' })).not.toBeInTheDocument();
  await act(async () => current.resolve(payload(1, 0, [])));
  await waitFor(() => expect(updates()).toHaveTextContent('Company list loaded. No companies matched the applied search.'));
});
