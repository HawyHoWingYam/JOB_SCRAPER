import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiFetchJson } from '../../api/client';
import AIEnrichmentHistory from './AIEnrichmentHistory';

vi.mock('../../api/client', () => ({ apiFetchJson: vi.fn() }));
const run = { id: 'poll-run', status: 'running', total_items: 1, failed_items: 1,
  completed_items: 0, cancelled_items: 0, excluded_items: 0 };
const props = { revision: 0, busy: false, hasActiveRun: false, onRetry: vi.fn(), onStop: vi.fn() };
const owner = url => url.includes('/items') ? 'items' : url.includes('?limit=') ? 'history' : 'details';
function valid(url, selected = run) {
  if (owner(url) === 'history') return { runs: [selected] };
  if (owner(url) === 'details') return selected;
  return { page: 1, page_size: 50, total: 1, total_pages: 1,
    items: [{ id: `item-${selected.id}`, run_id: selected.id, job_id: selected.id, status: 'failed', attempt_count: 1 }] };
}
const failure = (message, requestId) => Object.assign(new Error(message), { requestId });
const tick = () => act(async () => vi.advanceTimersByTimeAsync(5000));
function held() {
  const calls = [];
  apiFetchJson.mockImplementation((url, { signal }) => new Promise((resolve, reject) => calls.push({ url, signal, resolve, reject })));
  return calls;
}
beforeEach(() => {
  vi.useFakeTimers(); window.history.replaceState(null, '', '#ai?run=poll-run');
  apiFetchJson.mockImplementation(async url => valid(url));
});
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.restoreAllMocks(); vi.useRealTimers(); window.history.replaceState(null, '', '#ai'); });

it.each(['history', 'details', 'items'])('keeps the existing %s warning node during the next automatic request', async key => {
  await act(async () => render(<AIEnrichmentHistory {...props} />));
  apiFetchJson.mockImplementation(async url => { if (owner(url) === key) throw failure('Persistent failure', 'retained-id'); return valid(url); });
  await tick(); const alert = screen.getByRole('alert'); expect(alert).toHaveTextContent('retained-id');
  const calls = held(); await tick();
  expect(screen.getByRole('alert')).toBe(alert); expect(alert).toHaveTextContent('retained-id');
  expect(calls).toHaveLength(3);
  await act(async () => calls.forEach(call => owner(call.url) === key ? call.reject(failure('Persistent failure', 'current-id')) : call.resolve(valid(call.url))));
  expect(screen.getByRole('alert')).toBe(alert); expect(alert).toHaveTextContent('current-id');
});

it.each(['history', 'details', 'items'])('retains and silences repeated automatic %s errors, updates IDs, announces changed error/recovery', async key => {
  await act(async () => render(<AIEnrichmentHistory {...props} />));
  const outcome = screen.getByLabelText('Item outcome'); outcome.focus();
  apiFetchJson.mockImplementation(async url => {
    if (owner(url) === key) throw failure('Same delivery failure', 'first-id'); return valid(url);
  });
  await tick(); const alert = screen.getByRole('alert');
  expect(alert).toHaveAttribute('aria-live', 'assertive'); expect(alert).toHaveTextContent('first-id');
  const calls = held(); await tick();
  expect(screen.getByRole('alert')).toBe(alert); expect(alert).toHaveAttribute('aria-live', 'off');
  expect(alert).toHaveTextContent('first-id'); expect(outcome).toHaveFocus();
  for (const status of screen.getAllByRole('status').filter(node => node.textContent.includes('Refreshing'))) expect(status).toHaveAttribute('aria-live', 'off');
  await act(async () => vi.advanceTimersByTimeAsync(15000)); expect(calls).toHaveLength(3);
  await act(async () => calls.forEach(call => owner(call.url) === key ? call.reject(failure('Same delivery failure', 'second-id')) : call.resolve(valid(call.url))));
  expect(screen.getByRole('alert')).toBe(alert); expect(alert).toHaveAttribute('aria-live', 'off');
  expect(alert).toHaveTextContent('second-id'); expect(screen.queryByText('first-id')).not.toBeInTheDocument();
  apiFetchJson.mockImplementation(async url => { if (owner(url) === key) throw failure('Changed delivery failure', 'third-id'); return valid(url); });
  await tick(); expect(screen.getByRole('alert')).toBe(alert);
  expect(alert).toHaveAttribute('aria-live', 'assertive'); expect(alert).toHaveTextContent('Changed delivery failure');
  apiFetchJson.mockImplementation(async url => valid(url)); await tick();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument(); expect(screen.queryByText('third-id')).not.toBeInTheDocument();
  const messages = ['Run history loaded. 1 recent run.', 'Run poll-run details loaded. Status: running.', '1 of 1 failed items loaded. Page 1 of 1.'];
  for (const [index, name] of messages.entries()) expect(screen.getByRole('status', { name })).toHaveAttribute('aria-live', ['history', 'details', 'items'][index] === key ? 'polite' : 'off');
  await tick(); for (const name of messages) expect(screen.getByRole('status', { name })).toHaveAttribute('aria-live', 'off');
  apiFetchJson.mockImplementation(async url => { if (owner(url) === key) throw failure('Changed delivery failure', 'after-success-id'); return valid(url); });
  await tick(); expect(screen.getByRole('alert')).toHaveAttribute('aria-live', 'assertive');
  expect(props.onRetry).not.toHaveBeenCalled(); expect(props.onStop).not.toHaveBeenCalled();
});

it.each(['history', 'details', 'items'])('keeps explicit %s recovery isolated and clears old alert/diagnostic while waiting', async key => {
  await act(async () => render(<AIEnrichmentHistory {...props} />));
  apiFetchJson.mockImplementation(async url => { if (owner(url) === key) throw failure('Same failure', 'before-explicit'); return valid(url); });
  await tick(); await tick(); expect(screen.getByRole('alert')).toHaveAttribute('aria-live', 'off');
  const calls = held(); const name = key === 'history' ? 'Refresh history' : `Retry run ${key}`;
  act(() => fireEvent.click(screen.getByRole('button', { name, exact: true })));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument(); expect(screen.queryByText('before-explicit')).not.toBeInTheDocument();
  expect(calls.map(call => owner(call.url))).toEqual(key === 'history' ? ['history', 'details', 'items'] : key === 'details' ? ['details', 'items'] : ['items']);
  await act(async () => calls.forEach(call => owner(call.url) === key ? call.reject(failure('Same failure', 'explicit-id')) : call.resolve(valid(call.url))));
  expect(screen.getByRole('alert')).toHaveAttribute('aria-live', 'assertive'); expect(screen.getByRole('alert')).toHaveTextContent('explicit-id');
});

it('keeps failures from independent owners separate and announces only recovered owners', async () => {
  await act(async () => render(<AIEnrichmentHistory {...props} />));
  apiFetchJson.mockImplementation(async () => { throw failure('Shared failure text', 'shared-id'); });
  await tick(); expect(screen.getAllByRole('alert')).toHaveLength(3);
  await tick(); for (const alert of screen.getAllByRole('alert')) expect(alert).toHaveAttribute('aria-live', 'off');
  apiFetchJson.mockImplementation(async url => { if (owner(url) === 'details') return valid(url); throw failure('Shared failure text', 'updated-id'); });
  await tick(); expect(screen.getAllByRole('alert')).toHaveLength(2);
  expect(screen.getByRole('status', { name: 'Run poll-run details loaded. Status: running.' })).toHaveAttribute('aria-live', 'polite');
  expect(screen.getByRole('button', { name: 'Stop this run' })).toBeEnabled();
  for (const alert of screen.getAllByRole('alert')) expect(alert).toHaveAttribute('aria-live', 'off');
});

it('deduplicates malformed automatic payloads without inventing a diagnostic ID', async () => {
  await act(async () => render(<AIEnrichmentHistory {...props} />));
  apiFetchJson.mockImplementation(async url => owner(url) === 'items' ? {} : valid(url));
  await tick(); const alert = screen.getByRole('alert'); expect(alert).toHaveTextContent('Run items response is unavailable');
  expect(alert).toHaveAttribute('aria-live', 'assertive'); await tick(); expect(screen.getByRole('alert')).toBe(alert);
  expect(alert).toHaveAttribute('aria-live', 'off'); expect(screen.queryByRole('button', { name: 'Copy diagnostic ID' })).not.toBeInTheDocument();
});

it.each(['success', 'failure', 'invalid'])('rejects old %s announcement memory after explicit revision supersedes a slow automatic retry', async settlement => {
  let view; await act(async () => { view = render(<AIEnrichmentHistory {...props} />); });
  apiFetchJson.mockImplementation(async url => { if (owner(url) === 'items') throw failure('Repeated failure', 'old-id'); return valid(url); });
  await tick(); const calls = held(); await tick();
  await act(async () => view.rerender(<AIEnrichmentHistory {...props} revision={1} />));
  expect(calls.slice(0, 3).every(call => call.signal.aborted)).toBe(true); expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  await act(async () => calls.slice(0, 3).forEach(call => settlement === 'failure' ? call.reject(failure('Repeated failure', 'obsolete-id')) : call.resolve(settlement === 'invalid' ? {} : valid(call.url))));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  await act(async () => calls.slice(3).forEach(call => owner(call.url) === 'items' ? call.reject(failure('Repeated failure', 'current-id')) : call.resolve(valid(call.url))));
  expect(screen.getByRole('alert')).toHaveAttribute('aria-live', 'assertive'); expect(screen.getByRole('alert')).toHaveTextContent('current-id');
});

it('resets error memory on changed run and isolates late old failure from the selected owner', async () => {
  await act(async () => render(<AIEnrichmentHistory {...props} />));
  apiFetchJson.mockImplementation(async url => { if (owner(url) === 'details') throw failure('Same run failure', 'old-run-id'); return valid(url); });
  await tick(); const calls = held(); await tick();
  await act(async () => { window.history.replaceState(null, '', '#ai?run=new-run'); window.dispatchEvent(new HashChangeEvent('hashchange')); });
  expect(screen.queryByText('old-run-id')).not.toBeInTheDocument();
  const fresh = { ...run, id: 'new-run' };
  await act(async () => calls.slice(3).forEach(call => owner(call.url) === 'details' ? call.reject(failure('Same run failure', 'new-run-id')) : call.resolve(valid(call.url, fresh))));
  await act(async () => calls.slice(0, 3).forEach(call => owner(call.url) === 'history' ? call.resolve(valid(call.url)) : call.reject(failure('Old changed failure', 'obsolete-run-id'))));
  expect(screen.getByRole('alert')).toHaveAttribute('aria-live', 'assertive'); expect(screen.getByRole('alert')).toHaveTextContent('new-run-id');
  expect(screen.queryByText('obsolete-run-id')).not.toBeInTheDocument();
});

it('isolates StrictMode and removed owners from a fresh mount', async () => {
  const calls = held(); const view = render(<StrictMode><AIEnrichmentHistory {...props} /></StrictMode>);
  expect(calls).toHaveLength(6); expect(calls.slice(0, 3).every(call => call.signal.aborted)).toBe(true);
  await act(async () => calls.slice(0, 3).forEach(call => call.reject(failure('Removed StrictMode error', 'old-strict'))));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  await act(async () => calls.slice(3).forEach(call => call.resolve(valid(call.url))));
  await tick(); const poll = calls.slice(6); view.unmount(); expect(poll.every(call => call.signal.aborted)).toBe(true);
  render(<AIEnrichmentHistory {...props} />);
  await act(async () => poll.forEach(call => call.reject(failure('Same failure', 'removed-id'))));
  expect(screen.queryByText('removed-id')).not.toBeInTheDocument();
  await act(async () => calls.slice(9).forEach(call => owner(call.url) === 'items' ? call.reject(failure('Same failure', 'fresh-id')) : call.resolve(valid(call.url))));
  expect(screen.getByRole('alert')).toHaveAttribute('aria-live', 'assertive'); expect(screen.getByRole('alert')).toHaveTextContent('fresh-id');
});
