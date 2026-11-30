import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiFetchJson } from '../../api/client';
import AIEnrichmentHistory from './AIEnrichmentHistory';

vi.mock('../../api/client', () => ({ apiFetchJson: vi.fn() }));
const run = { id: 'record-run', status: 'completed_with_failures', total_items: 60,
  completed_items: 0, failed_items: 60, cancelled_items: 0, excluded_items: 0,
  created_at: '2026-10-10T00:00:00Z' };
const props = { revision: 0, busy: false, hasActiveRun: false, onRetry: vi.fn(), onStop: vi.fn() };
const item = index => ({ id: `item-${index}`, run_id: run.id, job_id: `job-${index}`, status: 'failed', attempt_count: 2 });
function itemsPage(page = 1) {
  return { page, page_size: 50, total: 60, total_pages: 2,
    items: Array.from({ length: page === 1 ? 50 : 10 }, (_, index) => item((page - 1) * 50 + index)) };
}
function read(url) {
  return url.includes('/items') ? itemsPage(Number(new URL(url, 'http://test').searchParams.get('page')))
    : url.includes('?limit=') ? { runs: [run] } : run;
}
beforeEach(() => {
  window.history.replaceState(null, '', '#ai?run=record-run');
  apiFetchJson.mockImplementation(async url => read(url));
});
afterEach(() => { cleanup(); vi.clearAllMocks(); window.history.replaceState(null, '', '#ai'); });

it.each(['history', 'details', 'items'])('keeps an initial malformed %s read unavailable instead of reporting zero', async owner => {
  apiFetchJson.mockImplementation(async url => owner === 'history' && url.includes('?limit=')
    ? { runs: [{ ...run, failed_items: null }] }
    : owner === 'details' && !url.includes('?limit=') && !url.includes('/items')
      ? { ...run, failed_items: null }
      : owner === 'items' && url.includes('/items')
        ? { ...itemsPage(), items: [{ ...item(0), attempt_count: false }, ...itemsPage().items.slice(1)] } : read(url));
  render(<AIEnrichmentHistory {...props} />);
  expect(await screen.findByRole('alert')).toHaveTextContent(owner === 'history' ? 'Run history is unavailable'
    : owner === 'details' ? 'Run details are unavailable' : 'Run items are unavailable');
  expect(screen.queryByText('No persisted runs yet.')).not.toBeInTheDocument();
  expect(screen.queryByText('No items match this outcome.')).not.toBeInTheDocument();
  if (owner === 'details') expect(screen.queryByRole('button', { name: /Retry this run/ })).not.toBeInTheDocument();
});

it.each([
  { ...run, failed_items: null }, { ...run, excluded_items: '0' },
  { ...run, id: ' ' }, { ...run, status: '' },
])('keeps the whole accepted history when one returned record is unusable: %j', async damaged => {
  const user = userEvent.setup(); const view = render(<AIEnrichmentHistory {...props} />);
  await screen.findByText('Job job-0');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh history' })).toBeEnabled());
  apiFetchJson.mockImplementation(async url => url.includes('?limit=') ? { runs: [{ ...run, id: 'replacement-run' }, damaged] } : read(url));
  view.rerender(<AIEnrichmentHistory {...props} revision={1} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('previous history remains visible');
  expect(screen.getByRole('link', { name: 'record-run', exact: true })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'replacement-run' })).not.toBeInTheDocument();
  apiFetchJson.mockImplementation(async url => read(url));
  await user.click(screen.getByRole('button', { name: 'Refresh history', exact: true }));
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  expect(props.onRetry).not.toHaveBeenCalled(); expect(props.onStop).not.toHaveBeenCalled();
});

it.each([
  { ...run, total_items: null }, { ...run, cancelled_items: -1 },
  { ...run, completed_items: undefined }, { ...run, pending_gate_reason: false },
])('retains accepted details but blocks their commands after unusable details: %j', async damaged => {
  const user = userEvent.setup(); const view = render(<AIEnrichmentHistory {...props} />);
  const command = await screen.findByRole('button', { name: 'Retry this run’s failed jobs (60)' });
  await waitFor(() => expect(command).toBeEnabled());
  apiFetchJson.mockImplementation(async url => url.includes('/items') || url.includes('?limit=') ? read(url) : damaged);
  view.rerender(<AIEnrichmentHistory {...props} revision={1} />);
  const retry = await screen.findByRole('button', { name: 'Retry run details' });
  expect(command).toBeDisabled(); expect(screen.getByRole('alert')).toHaveTextContent('previous run details remain visible');
  expect(screen.getByText(/60 selected/)).toHaveTextContent('0 cancelled');
  const historyReads = apiFetchJson.mock.calls.filter(([url]) => url.includes('?limit=')).length;
  apiFetchJson.mockImplementation(async url => read(url)); await user.click(retry);
  await waitFor(() => expect(command).toBeEnabled());
  expect(apiFetchJson.mock.calls.filter(([url]) => url.includes('?limit='))).toHaveLength(historyReads);
  expect(props.onRetry).not.toHaveBeenCalled(); expect(props.onStop).not.toHaveBeenCalled();
});

it.each([
  { ...item(50), job_id: null }, { ...item(50), attempt_count: undefined },
  { ...item(50), status: '' },
  { ...item(50), status: 'excluded' },
  { ...item(50), run_id: 'other-run' },
])('retains accepted page1 and retries only damaged page2: %j', async damaged => {
  const user = userEvent.setup(); render(<AIEnrichmentHistory {...props} />);
  await screen.findByText('Job job-0');
  const command = screen.getByRole('button', { name: 'Retry this run’s failed jobs (60)' });
  apiFetchJson.mockImplementation(async url => url.includes('/items') && url.includes('page=2')
    ? { ...itemsPage(2), items: [damaged, ...itemsPage(2).items.slice(1)] } : read(url));
  await user.click(screen.getByRole('button', { name: 'Next items' }));
  const retry = await screen.findByRole('button', { name: 'Retry run items' });
  expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();
  expect(screen.getByText('Job job-0')).toBeInTheDocument();
  expect(screen.queryByText('Job job-51')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Next items' })).toBeDisabled();
  expect(command).toBeEnabled();
  const nonItemReads = apiFetchJson.mock.calls.filter(([url]) => !url.includes('/items')).length;
  apiFetchJson.mockImplementation(async url => read(url)); await user.click(retry);
  expect(await screen.findByText('Job job-50')).toBeInTheDocument();
  expect(screen.getByText('Page 2 of 2')).toBeInTheDocument();
  expect(apiFetchJson.mock.calls.at(-1)[0]).toBe('/api/ai/runs/record-run/items?page=2&page_size=50&status=failed');
  expect(apiFetchJson.mock.calls.filter(([url]) => !url.includes('/items'))).toHaveLength(nonItemReads);
  expect(props.onRetry).not.toHaveBeenCalled(); expect(props.onStop).not.toHaveBeenCalled();
});

it('rejects initial mixed outcomes rather than labelling excluded rows as failed results', async () => {
  apiFetchJson.mockImplementation(async url => url.includes('/items')
    ? { ...itemsPage(), items: [{ ...item(0), status: 'excluded' }, ...itemsPage().items.slice(1)] } : read(url));
  render(<AIEnrichmentHistory {...props} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Run items are unavailable. Run items response is unavailable.');
  expect(screen.queryByText(/60 failed items\./)).not.toBeInTheDocument();
  expect(screen.queryByText('Job job-0')).not.toBeInTheDocument();
  expect(screen.queryByText('No items match this outcome.')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Retry this run’s failed jobs (60)' })).toBeEnabled();
});

it.each([undefined, null, 'other-run'])('rejects an initial page with invalid parent %j and recovers only its GET', async runId => {
  const user = userEvent.setup();
  apiFetchJson.mockImplementation(async url => url.includes('/items')
    ? { ...itemsPage(), items: [{ ...item(0), run_id: runId }, ...itemsPage().items.slice(1)] } : read(url));
  render(<AIEnrichmentHistory {...props} />);
  const retry = await screen.findByRole('button', { name: 'Retry run items' });
  expect(screen.getByRole('alert')).toHaveTextContent('Run items are unavailable');
  expect(screen.queryByText('Job job-1')).not.toBeInTheDocument();
  expect(screen.queryByText('No items match this outcome.')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Retry this run’s failed jobs (60)' })).toBeEnabled();
  const nonItemReads = apiFetchJson.mock.calls.filter(([url]) => !url.includes('/items')).length;
  apiFetchJson.mockImplementation(async url => read(url));
  await user.click(retry);
  expect(await screen.findByText('Job job-0')).toBeInTheDocument();
  expect(apiFetchJson.mock.calls.at(-1)[0]).toBe('/api/ai/runs/record-run/items?page=1&page_size=50&status=failed');
  expect(apiFetchJson.mock.calls.filter(([url]) => !url.includes('/items'))).toHaveLength(nonItemReads);
  expect(props.onRetry).not.toHaveBeenCalled(); expect(props.onStop).not.toHaveBeenCalled();
});

it('retains an accepted refresh and hides old rows after a changed run receives the old run page', async () => {
  const user = userEvent.setup(); const view = render(<AIEnrichmentHistory {...props} />);
  await screen.findByText('Job job-0');
  apiFetchJson.mockImplementation(async url => url.includes('/items')
    ? { ...itemsPage(), items: [{ ...item(0), run_id: 'other-run', job_id: 'foreign-job' }, ...itemsPage().items.slice(1)] }
    : read(url));
  view.rerender(<AIEnrichmentHistory {...props} revision={1} />);
  await screen.findByRole('button', { name: 'Retry run items' });
  expect(screen.getByRole('alert')).toHaveTextContent('previous failed items remain visible');
  expect(screen.getAllByText(/^Job job-/)).toHaveLength(50);
  expect(screen.queryByText('Job foreign-job')).not.toBeInTheDocument();
  apiFetchJson.mockImplementation(async url => url.includes('/items') ? itemsPage()
    : url.includes('?limit=') ? { runs: [run] } : { ...run, id: 'other-run' });
  await act(async () => { window.history.replaceState(null, '', '#ai?run=other-run'); window.dispatchEvent(new HashChangeEvent('hashchange')); });
  const retry = await screen.findByRole('button', { name: 'Retry run items' });
  expect(screen.getByRole('alert')).toHaveTextContent('Run items are unavailable');
  expect(screen.queryByText('Job job-0')).not.toBeInTheDocument();
  apiFetchJson.mockImplementation(async url => url.includes('/items')
    ? { ...itemsPage(), items: itemsPage().items.map(row => ({ ...row, run_id: 'other-run', job_id: `other-${row.job_id}` })) }
    : read(url));
  await user.click(retry);
  expect(await screen.findByText('Job other-job-0')).toBeInTheDocument();
  expect(screen.queryByText('Job job-0')).not.toBeInTheDocument();
});

it('preserves an encoded opaque selected ID through the item request and parent comparison', async () => {
  const id = 'Run/中文:Case %1';
  const selected = { ...run, id };
  window.history.replaceState(null, '', `#ai?run=${encodeURIComponent(id)}`);
  apiFetchJson.mockImplementation(async url => url.includes('/items')
    ? { ...itemsPage(), items: itemsPage().items.map(row => ({ ...row, run_id: id })) }
    : url.includes('?limit=') ? { runs: [selected] } : selected);
  render(<AIEnrichmentHistory {...props} />);
  expect(await screen.findByText('Job job-0')).toBeInTheDocument();
  expect(apiFetchJson).toHaveBeenCalledWith(`/api/ai/runs/${encodeURIComponent(id)}/items?page=1&page_size=50&status=failed`, expect.anything());
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Retry this run’s failed jobs (60)' }));
  expect(props.onRetry).toHaveBeenCalledWith(selected);
});

it('retains the whole accepted outcome page when a refreshed row changes outcome and recovers only its GET', async () => {
  const user = userEvent.setup(); const view = render(<AIEnrichmentHistory {...props} />);
  await screen.findByText('Job job-0');
  const firstRows = screen.getAllByText(/^Job job-/).map(row => row.textContent);
  apiFetchJson.mockImplementation(async url => url.includes('/items')
    ? { ...itemsPage(), items: [{ ...item(0), job_id: 'wrong-job', status: 'excluded' }, ...itemsPage().items.slice(1)] } : read(url));
  view.rerender(<AIEnrichmentHistory {...props} revision={1} />);
  const retry = await screen.findByRole('button', { name: 'Retry run items' });
  expect(screen.getByRole('alert')).toHaveTextContent('previous failed items remain visible');
  expect(screen.getAllByText(/^Job job-/).map(row => row.textContent)).toEqual(firstRows);
  expect(screen.queryByText('Job wrong-job')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Retry this run’s failed jobs (60)' })).toBeEnabled();
  const nonItemReads = apiFetchJson.mock.calls.filter(([url]) => !url.includes('/items')).length;
  apiFetchJson.mockImplementation(async url => read(url)); await user.click(retry);
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  expect(apiFetchJson.mock.calls.at(-1)[0]).toBe('/api/ai/runs/record-run/items?page=1&page_size=50&status=failed');
  expect(apiFetchJson.mock.calls.filter(([url]) => !url.includes('/items'))).toHaveLength(nonItemReads);
  expect(props.onRetry).not.toHaveBeenCalled(); expect(props.onStop).not.toHaveBeenCalled();
});

it('keeps changed-outcome data unavailable until its exact filtered retry succeeds', async () => {
  const user = userEvent.setup(); render(<AIEnrichmentHistory {...props} />);
  await screen.findByText('Job job-0');
  const excluded = { page: 1, page_size: 50, total: 1, total_pages: 1,
    items: [{ ...item(80), status: 'excluded', attempt_count: 0 }] };
  apiFetchJson.mockImplementation(async url => url.includes('status=excluded')
    ? { ...excluded, items: [{ ...excluded.items[0], status: 'failed' }] } : read(url));
  await user.selectOptions(screen.getByLabelText('Item outcome'), 'excluded');
  const retry = await screen.findByRole('button', { name: 'Retry run items' });
  expect(screen.getByRole('alert')).toHaveTextContent('Run items are unavailable');
  expect(screen.queryByText('Job job-0')).not.toBeInTheDocument();
  expect(screen.queryByText('Job job-80')).not.toBeInTheDocument();
  expect(screen.queryByText(/1 excluded items\./)).not.toBeInTheDocument();
  const nonItemReads = apiFetchJson.mock.calls.filter(([url]) => !url.includes('/items')).length;
  apiFetchJson.mockImplementation(async url => url.includes('status=excluded') ? excluded : read(url));
  await user.click(retry); expect(await screen.findByText('Job job-80')).toBeInTheDocument();
  expect(screen.getByText(/1 excluded items\./)).toBeInTheDocument();
  expect(apiFetchJson.mock.calls.at(-1)[0]).toBe('/api/ai/runs/record-run/items?page=1&page_size=50&status=excluded');
  expect(apiFetchJson.mock.calls.filter(([url]) => !url.includes('/items'))).toHaveLength(nonItemReads);
});

it('requests unfiltered membership and renders mixed future outcomes after selecting All outcomes', async () => {
  const user = userEvent.setup(); render(<AIEnrichmentHistory {...props} />);
  await screen.findByText('Job job-0');
  const mixed = { page: 1, page_size: 50, total: 3, total_pages: 1,
    items: [item(0), { ...item(80), status: 'excluded', attempt_count: 0 },
      { ...item(81), status: 'future_outcome', attempt_count: 0 }] };
  apiFetchJson.mockImplementation(async url => url.includes('/items') ? mixed : read(url));
  await user.selectOptions(screen.getByLabelText('Item outcome'), 'all');
  expect(await screen.findByText('future_outcome · 0 attempts')).toBeInTheDocument();
  expect(screen.getByText('failed · 2 attempts')).toBeInTheDocument();
  expect(screen.getByText('excluded · 0 attempts')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(apiFetchJson.mock.calls.at(-1)[0]).toBe('/api/ai/runs/record-run/items?page=1&page_size=50');
});

it('ignores a mismatched obsolete response after outcome changes', async () => {
  const user = userEvent.setup(); let finish;
  const excluded = { page: 1, page_size: 50, total: 1, total_pages: 1,
    items: [{ ...item(80), status: 'excluded', attempt_count: 0 }] };
  apiFetchJson.mockImplementation(url => url.includes('status=failed')
    ? new Promise(resolve => { finish = resolve; }) : Promise.resolve(url.includes('/items') ? excluded : read(url)));
  render(<AIEnrichmentHistory {...props} />);
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  const old = apiFetchJson.mock.calls.find(([url]) => url.includes('status=failed'));
  await user.selectOptions(screen.getByLabelText('Item outcome'), 'excluded');
  expect(await screen.findByText('Job job-80')).toBeInTheDocument(); expect(old[1].signal.aborted).toBe(true);
  await act(async () => finish({ ...itemsPage(), items: [{ ...item(0), status: 'excluded' }, ...itemsPage().items.slice(1)] }));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByText('Job job-0')).not.toBeInTheDocument();
  expect(screen.getByText('Job job-80')).toBeInTheDocument();
});

it('ignores a late damaged item response after the selected run changes', async () => {
  let finish;
  apiFetchJson.mockImplementation(url => url.includes('page=2') ? new Promise(resolve => { finish = resolve; }) : Promise.resolve(read(url)));
  render(<AIEnrichmentHistory {...props} />); await screen.findByText('Job job-0');
  await userEvent.click(screen.getByRole('button', { name: 'Next items' }));
  const pending = apiFetchJson.mock.calls.find(([url]) => url.includes('page=2'));
  apiFetchJson.mockImplementation(async url => url.includes('/items') ? { page: 1, page_size: 50, total: 0, total_pages: 0, items: [] }
    : url.includes('?limit=') ? { runs: [run] } : { ...run, id: 'next-run', failed_items: 0 });
  await act(async () => { window.history.replaceState(null, '', '#ai?run=next-run'); window.dispatchEvent(new HashChangeEvent('hashchange')); });
  await waitFor(() => expect(pending[1].signal.aborted).toBe(true));
  await act(async () => finish({ ...itemsPage(2), items: [null, ...itemsPage(2).items.slice(1)] }));
  expect(await screen.findByText('No items match this outcome.')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByText('Job job-0')).not.toBeInTheDocument();
});
