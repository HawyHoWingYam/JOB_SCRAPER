import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiFetchJson } from '../../api/client';
import AIEnrichmentHistory from './AIEnrichmentHistory';

vi.mock('../../api/client', () => ({ apiFetchJson: vi.fn() }));
const run = { id: 'announcement-run', status: 'completed_with_failures', total_items: 120,
  failed_items: 120, completed_items: 0, cancelled_items: 0, excluded_items: 0 };
const props = { revision: 0, busy: false, hasActiveRun: false, onRetry: vi.fn(), onStop: vi.fn() };
const owner = url => url.includes('/items') ? 'items' : url.includes('?limit=') ? 'history' : 'details';
function result(url, total = 120, selected = run) {
  if (owner(url) === 'history') return { runs: [selected] };
  if (owner(url) === 'details') return selected;
  const query = new URL(url, 'http://test').searchParams;
  const page = Number(query.get('page')), outcome = query.get('status') || 'failed';
  const start = (page - 1) * 50;
  return { page, page_size: 50, total, total_pages: Math.ceil(total / 50),
    items: Array.from({ length: Math.max(0, Math.min(50, total - start)) }, (_, index) => ({
      id: `item-${start + index}`, run_id: selected.id, job_id: `job-${start + index}`,
      status: outcome, attempt_count: 2,
    })) };
}
function heldReads() {
  const calls = [];
  apiFetchJson.mockImplementation((url, options) => new Promise((resolve, reject) => {
    calls.push({ url, signal: options.signal, resolve, reject, owner: owner(url) });
  }));
  return calls;
}
const region = name => screen.getByRole('status', { name });
const settle = async call => act(async () => { call.resolve(result(call.url)); });
beforeEach(() => {
  window.history.replaceState(null, '', `#ai?run=${run.id}`);
  apiFetchJson.mockImplementation(async url => result(url));
});
afterEach(() => {
  cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); vi.useRealTimers();
  window.history.replaceState(null, '', '#ai');
});

it('keeps each pending status mounted through independent accepted completion', async () => {
  const calls = heldReads(); render(<AIEnrichmentHistory {...props} />);
  const history = region('Loading run history…'), details = region('Loading run details…'), items = region('Loading run items…');
  for (const node of [history, details, items]) {
    expect(node).toHaveAttribute('aria-live', 'polite'); expect(node).toHaveAttribute('aria-atomic', 'true');
  }
  await settle(calls.find(call => call.owner === 'history'));
  expect(region('Run history loaded. 1 recent run.')).toBe(history);
  expect(details).toHaveTextContent('Loading run details'); expect(items).toHaveTextContent('Loading run items');
  await settle(calls.find(call => call.owner === 'details'));
  expect(region(`Run ${run.id} details loaded. Status: completed with failures.`)).toBe(details);
  expect(items).toHaveTextContent('Loading run items');
  await settle(calls.find(call => call.owner === 'items'));
  expect(region('50 of 120 failed items loaded. Page 1 of 3.')).toBe(items);
  expect(screen.getByRole('heading', { name: `Run details: ${run.id}` })).toHaveFocus();
});

it('announces real empty history and outcomes without claiming unavailable data is empty', async () => {
  apiFetchJson.mockImplementation(async url => owner(url) === 'history' ? { runs: [] } : result(url, 0));
  render(<AIEnrichmentHistory {...props} />);
  expect(await screen.findByRole('status', { name: 'Run history loaded. No persisted runs yet.' })).toHaveAttribute('aria-live', 'polite');
  expect(region('No failed run items match this outcome.')).toHaveAttribute('aria-live', 'polite');
  expect(screen.getByText('No items match this outcome.')).toBeInTheDocument();
});

it('keeps current name/text and status nodes through retained manual refresh', async () => {
  const user = userEvent.setup(); render(<AIEnrichmentHistory {...props} />);
  const items = await screen.findByRole('status', { name: '50 of 120 failed items loaded. Page 1 of 3.' });
  const history = region('Run history loaded. 1 recent run.');
  const calls = heldReads();
  await user.click(screen.getByRole('button', { name: 'Refresh history', exact: true }));
  expect(region('Refreshing history. Previous history remains visible.')).toBe(history);
  expect(region('Refreshing run items. Previous items remain visible.')).toBe(items);
  expect(items).toHaveAttribute('aria-live', 'polite'); expect(screen.getByText('Job job-0')).toBeInTheDocument();
  await act(async () => calls.forEach(call => call.resolve(result(call.url))));
  expect(region('50 of 120 failed items loaded. Page 1 of 3.')).toBe(items);
});

it.each(['history', 'details', 'items'])('keeps %s errors in their alert and explicit recovery polite', async failedOwner => {
  const user = userEvent.setup(); render(<AIEnrichmentHistory {...props} />);
  await screen.findByText('Job job-0');
  apiFetchJson.mockImplementation(async url => {
    if (owner(url) === failedOwner) throw Object.assign(new Error('Owned read failure'), { requestId: 'owned-diagnostic' });
    return result(url);
  });
  await user.click(screen.getByRole('button', { name: 'Refresh history', exact: true }));
  await screen.findByText('owned-diagnostic');
  const empty = screen.getAllByRole('status').find(node => node.textContent === '');
  expect(empty).toHaveAttribute('aria-live', 'off'); expect(screen.getAllByRole('alert')).toHaveLength(1);
  expect(screen.getByText('Job job-0')).toBeInTheDocument();
  const calls = heldReads();
  await user.click(screen.getByRole('button', { name: failedOwner === 'history' ? 'Refresh history' : `Retry run ${failedOwner}`, exact: true }));
  expect(calls.map(call => call.owner)).toEqual(failedOwner === 'history' ? ['history', 'details', 'items'] : failedOwner === 'details' ? ['details', 'items'] : ['items']);
  await act(async () => calls.forEach(call => call.resolve(result(call.url))));
  expect(screen.queryByText('owned-diagnostic')).not.toBeInTheDocument();
  expect(screen.getAllByRole('status').every(node => node.getAttribute('aria-live') === 'polite')).toBe(true);
  expect(props.onRetry).not.toHaveBeenCalled(); expect(props.onStop).not.toHaveBeenCalled();
});

it('announces outcome/page reads and only accepted correction, preserving original GET ownership', async () => {
  const user = userEvent.setup(); const view = render(<AIEnrichmentHistory {...props} />);
  await screen.findByText('Job job-0');
  await user.click(screen.getByRole('button', { name: 'Next items' }));
  expect(await screen.findByRole('status', { name: '50 of 120 failed items loaded. Page 2 of 3.' })).toHaveAttribute('aria-live', 'polite');
  const calls = heldReads(); view.rerender(<AIEnrichmentHistory {...props} revision={1} />);
  const pending = calls.find(call => call.owner === 'items');
  await act(async () => pending.resolve(result(pending.url, 3)));
  expect(region('Refreshing run items. Previous items remain visible.')).toBeInTheDocument();
  expect(screen.queryByRole('status', { name: /0 of 3/ })).not.toBeInTheDocument();
  const correction = calls.at(-1); expect(correction.url).toContain('page=1&page_size=50&status=failed');
  await act(async () => correction.resolve(result(correction.url, 3)));
  expect(region('3 of 3 failed items loaded. Page 1 of 1.')).toHaveAttribute('aria-live', 'polite');
  apiFetchJson.mockImplementation(async url => result(url, 0));
  await user.selectOptions(screen.getByLabelText('Item outcome'), 'running');
  expect(await screen.findByRole('status', { name: 'No running run items match this outcome.' })).toHaveAttribute('aria-live', 'polite');
});

it('keeps ordinary poll pending/completion quiet and announces accepted lifecycle change once', async () => {
  vi.useFakeTimers(); const live = { ...run, status: 'running' };
  apiFetchJson.mockImplementation(async url => result(url, 120, live));
  await act(async () => render(<AIEnrichmentHistory {...props} />));
  const history = region('Run history loaded. 1 recent run.'), items = region('50 of 120 failed items loaded. Page 1 of 3.');
  const calls = heldReads();
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  expect(calls).toHaveLength(3);
  for (const node of screen.getAllByRole('status')) expect(node).toHaveAttribute('aria-live', 'off');
  await act(async () => vi.advanceTimersByTimeAsync(15000)); expect(calls).toHaveLength(3);
  await act(async () => calls.forEach(call => call.resolve(result(call.url, 120, { ...live, status: 'RUNNING' }))));
  expect(history).toHaveAttribute('aria-live', 'off'); expect(items).toHaveAttribute('aria-live', 'off');
  expect(region(`Run ${run.id} details loaded. Status: RUNNING.`)).toHaveAttribute('aria-live', 'off');
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  await act(async () => calls.slice(3).forEach(call => call.resolve(result(call.url))));
  expect(region(`Run ${run.id} details loaded. Status: completed with failures.`)).toHaveAttribute('aria-live', 'polite');
  expect(history).toHaveAttribute('aria-live', 'off'); expect(items).toHaveAttribute('aria-live', 'off');
  await act(async () => vi.advanceTimersByTimeAsync(15000)); expect(calls).toHaveLength(6);
});

it('treats command revision/manual reads during a quiet poll as explicit and rejects old settlements', async () => {
  vi.useFakeTimers(); const live = { ...run, status: 'running' };
  apiFetchJson.mockImplementation(async url => result(url, 120, live));
  let view; await act(async () => { view = render(<AIEnrichmentHistory {...props} />); });
  const calls = heldReads(); await act(async () => vi.advanceTimersByTimeAsync(5000));
  await act(async () => view.rerender(<AIEnrichmentHistory {...props} revision={1} />));
  expect(calls).toHaveLength(6); expect(calls.slice(0, 3).every(call => call.signal.aborted)).toBe(true);
  for (const node of screen.getAllByRole('status')) expect(node).toHaveAttribute('aria-live', 'polite');
  await act(async () => calls.slice(0, 3).forEach(call => call.resolve(result(call.url))));
  expect(region('Refreshing run details. Previous details remain visible.')).toHaveAttribute('aria-live', 'polite');
  await act(async () => calls.slice(3).forEach(call => call.resolve(result(call.url, 120, live))));
  expect(region(`Run ${run.id} details loaded. Status: running.`)).toHaveAttribute('aria-live', 'polite');
  fireEvent.click(screen.getByRole('button', { name: 'Refresh history', exact: true }));
  expect(calls).toHaveLength(9);
  for (const node of screen.getAllByRole('status')) expect(node).toHaveAttribute('aria-live', 'polite');
});

it.each(['history', 'details', 'items'])('announces automatic recovery only for the previously failed %s owner', async failedOwner => {
  vi.useFakeTimers(); const live = { ...run, status: 'running' };
  apiFetchJson.mockImplementation(async url => result(url, 120, live));
  await act(async () => render(<AIEnrichmentHistory {...props} />));
  let fail = true;
  apiFetchJson.mockImplementation(async url => {
    if (fail && owner(url) === failedOwner) throw new Error('Owned poll failure');
    return result(url, 120, live);
  });
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  expect(screen.getByRole('alert')).toHaveTextContent('Owned poll failure');
  const empty = screen.getAllByRole('status').find(node => node.textContent === '');
  expect(empty).toHaveAttribute('aria-live', 'off');
  fail = false; await act(async () => vi.advanceTimersByTimeAsync(5000));
  const statuses = screen.getAllByRole('status');
  expect(statuses.map(node => node.getAttribute('aria-live'))).toEqual(['history', 'details', 'items'].map(key => key === failedOwner ? 'polite' : 'off'));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  expect(statuses.every(node => node.getAttribute('aria-live') === 'off')).toBe(true);
});

it('pauses hidden polling without changing accepted announcements and resumes quiet reads', async () => {
  vi.useFakeTimers(); const live = { ...run, status: 'running' };
  apiFetchJson.mockImplementation(async url => result(url, 120, live));
  await act(async () => render(<AIEnrichmentHistory {...props} />));
  const statuses = screen.getAllByRole('status');
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  await act(async () => vi.advanceTimersByTimeAsync(15000)); expect(apiFetchJson).toHaveBeenCalledTimes(3);
  expect(statuses.every(node => node.getAttribute('aria-live') === 'polite')).toBe(true);
  hidden.mockReturnValue(false); act(() => document.dispatchEvent(new Event('visibilitychange')));
  await act(async () => vi.advanceTimersByTimeAsync(5000)); expect(apiFetchJson).toHaveBeenCalledTimes(6);
  expect(statuses.every(node => node.getAttribute('aria-live') === 'off')).toBe(true);
});

it.each(['success', 'failure', 'invalid'])('isolates StrictMode/unmounted old %s from current status owner', async settlement => {
  const calls = heldReads(); const view = render(<StrictMode><AIEnrichmentHistory {...props} /></StrictMode>);
  expect(calls).toHaveLength(6); expect(calls.slice(0, 3).every(call => call.signal.aborted)).toBe(true);
  const current = region('Loading run items…');
  await act(async () => calls.slice(0, 3).forEach(call => settlement === 'failure' ? call.reject(new Error('Old failure')) : call.resolve(settlement === 'invalid' ? {} : result(call.url))));
  expect(region('Loading run items…')).toBe(current); expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  await act(async () => calls.slice(3).forEach(call => call.resolve(result(call.url))));
  expect(region('50 of 120 failed items loaded. Page 1 of 3.')).toBe(current);
  fireEvent.click(screen.getByRole('button', { name: 'Refresh history', exact: true }));
  const late = calls.slice(6); view.unmount(); expect(late.every(call => call.signal.aborted)).toBe(true);
  render(<AIEnrichmentHistory {...props} />); const replacement = region('Loading run items…');
  await act(async () => late.forEach(call => call.reject(new Error('Removed owner failure'))));
  expect(region('Loading run items…')).toBe(replacement); expect(replacement).not.toBe(current);
});
