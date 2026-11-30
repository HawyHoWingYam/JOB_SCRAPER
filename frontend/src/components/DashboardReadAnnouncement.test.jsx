import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import Dashboard from './Dashboard';

const streams = [
  { path: '/stats/overview', label: 'Operational overview', error: 'Operational overview read', retry: 'Retry overview', heading: 'Dashboard', data: { total_jobs: 12, ai_eligible_jobs: 10, eligible_enriched_jobs: 7, pending_enrichment: 3 } },
  { path: '/ai/overview', label: 'AI run telemetry', error: 'AI telemetry read', retry: 'Retry AI telemetry', heading: 'AI run telemetry', data: { active_runs: 0, failed_jobs: 0, last_completed_run: null } },
  { path: '/stats/skills', label: 'Skills', error: 'Skills read', retry: 'Retry skills', heading: 'Top Matched Canonical Skills', data: { processed_total: 7, matched_job_total: 5, match_coverage: 71, skills: [{ code: 'python', name: 'Python', count: 4, prevalence: 57, dashboard_bucket: 'Backend' }] } },
];
const json = data => ({ ok: true, status: 200, statusText: 'OK', json: async () => data });
const error = () => ({ ok: false, status: 503, statusText: 'Unavailable', headers: new Headers({ 'X-Request-ID': 'actual-dashboard-read-id' }), json: async () => ({ detail: 'Actual delivery unavailable' }) });
const status = stream => screen.getByRole('status', { name: `${stream.label} updates`, exact: true });
function assertStatus(owner, value) {
  expect(within(owner).getByText(value, { exact: true })).toBeVisible();
  expect(owner).toHaveAttribute('aria-live', 'polite'); expect(owner).toHaveAttribute('aria-atomic', 'true');
  expect(owner.closest('[aria-busy="true"]')).toBeNull();
}
function readHarness(held = true) {
  const reads = []; let pending = held;
  globalThis.fetch = vi.fn((input, init) => {
    const stream = streams.find(item => String(input).includes(item.path));
    if (!stream) throw new Error(`Unexpected API ${input}`);
    if (!pending) return Promise.resolve(json(stream.data));
    let resolve, reject; const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
    reads.push({ stream, signal: init.signal, resolve: value => resolve(value || json(stream.data)), reject });
    return promise;
  });
  return { reads, hold: () => { pending = true; } };
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('keeps three named native-list statuses mounted through partial initial success and final completion', async () => {
  const { reads } = readHarness(); render(<Dashboard />); const owners = streams.map(status);
  expect(within(screen.getByRole('list', { name: 'Dashboard data status' })).getAllByRole('listitem')).toHaveLength(3);
  owners.forEach(owner => assertStatus(owner, 'Loading'));
  expect(document.querySelector('.dashboard-refresh-status')).toHaveAttribute('aria-live', 'off');
  expect(document.querySelector('.dashboard-refresh-status')).not.toHaveAttribute('role');
  await act(async () => reads[0].resolve()); assertStatus(owners[0], 'Current');
  expect(owners[0]).toHaveTextContent('Operational overview'); expect(owners[0]).toHaveTextContent('Updated at');
  owners.slice(1).forEach(owner => assertStatus(owner, 'Loading'));
  const refresh = screen.getByRole('button', { name: 'Refresh', exact: true }); expect(refresh).toHaveAttribute('aria-busy', 'true');
  fireEvent.click(refresh); expect(globalThis.fetch).toHaveBeenCalledTimes(3);
  await act(async () => { reads[1].resolve(); reads[2].resolve(); });
  streams.forEach((stream, index) => { expect(status(stream)).toBe(owners[index]); assertStatus(owners[index], 'Current'); });
  expect(refresh).toHaveAttribute('aria-busy', 'false');
});

it.each(streams)('announces $label stale failure and exact retry while another stream remains pending', async stream => {
  const harness = readHarness(false); render(<Dashboard />); await screen.findByText('Python');
  const owner = status(stream), originalTime = owner.querySelector('small').textContent;
  harness.hold(); const refresh = screen.getByRole('button', { name: 'Refresh', exact: true }); fireEvent.click(refresh);
  streams.forEach(item => assertStatus(status(item), 'Refreshing'));
  const target = harness.reads.find(read => read.stream === stream), slow = harness.reads.find(read => read !== target);
  await act(async () => { target.resolve(error()); harness.reads.filter(read => read !== target && read !== slow).forEach(read => read.resolve()); });
  assertStatus(owner, 'Stale'); expect(owner).toHaveTextContent('Last successful data remains visible.');
  const alert = screen.getByRole('alert', { name: stream.error, exact: true }); expect(alert.closest('[aria-busy="true"]')).toBeNull();
  expect(alert).toHaveTextContent('actual-dashboard-read-id'); expect(alert).toHaveTextContent(originalTime.replace(/^Updated at /, '').replace(/\.$/, ''));
  const retry = screen.getByRole('button', { name: stream.retry, exact: true }); retry.focus(); fireEvent.click(retry); fireEvent.click(retry);
  expect(globalThis.fetch).toHaveBeenCalledTimes(7); assertStatus(owner, 'Refreshing'); expect(retry).toHaveFocus();
  expect(retry).toHaveAttribute('aria-busy', 'true'); expect(harness.reads.at(-1).signal.aborted).toBe(false);
  await act(async () => harness.reads.at(-1).resolve()); expect(status(stream)).toBe(owner); assertStatus(owner, 'Current');
  assertStatus(status(slow.stream), 'Refreshing'); expect(refresh).toHaveAttribute('aria-busy', 'true');
  expect(screen.getByRole('heading', { name: stream.heading, exact: true })).toHaveFocus();
  expect(screen.getByRole('article', { name: 'Retained Jobs', exact: true })).toHaveTextContent('12');
  expect(screen.getByRole('button', { name: 'Browse retained Jobs matched to Python' })).toBeVisible();
  await act(async () => slow.resolve()); streams.forEach(item => assertStatus(status(item), 'Current'));
});

it.each(streams)('announces initial $label unavailability and independent recovery without a stale claim', async stream => {
  const { reads } = readHarness(); render(<Dashboard />); const owner = status(stream);
  await act(async () => reads.find(read => read.stream === stream).resolve(error())); assertStatus(owner, 'Unavailable');
  expect(owner).toHaveTextContent('No successful read is available.'); expect(owner).not.toHaveTextContent('Stale');
  const alert = screen.getByRole('alert', { name: stream.error, exact: true }); expect(alert.closest('[aria-busy="true"]')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: stream.retry, exact: true })); assertStatus(owner, 'Loading');
  expect(screen.getByRole('status', { name: stream.error, exact: true }).closest('[aria-busy="true"]')).toBeNull();
  expect(globalThis.fetch).toHaveBeenCalledTimes(4); await act(async () => reads.at(-1).resolve()); assertStatus(owner, 'Current');
  streams.filter(item => item !== stream).forEach(item => assertStatus(status(item), 'Loading'));
  await act(async () => reads.slice(0, 3).filter(read => read.stream !== stream).forEach(read => read.resolve()));
});

it.each(['success', 'invalid', 'failure'])('keeps current partial statuses through obsolete StrictMode %s settlement', async outcome => {
  const { reads } = readHarness(); render(<StrictMode><Dashboard /></StrictMode>);
  expect(reads).toHaveLength(6); expect(reads.slice(0, 3).every(read => read.signal.aborted)).toBe(true);
  const owners = streams.map(status); await act(async () => reads[3].resolve()); assertStatus(owners[0], 'Current');
  const current = owners[0].textContent;
  await act(async () => reads.slice(0, 3).forEach(read => outcome === 'failure' ? read.reject(new Error('Obsolete transport')) : read.resolve(outcome === 'invalid' ? json(null) : undefined)));
  expect(owners[0]).toHaveTextContent(current); owners.slice(1).forEach(owner => assertStatus(owner, 'Loading'));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument(); expect(globalThis.fetch).toHaveBeenCalledTimes(6);
  await act(async () => { reads[4].resolve(); reads[5].resolve(); }); streams.forEach(item => assertStatus(status(item), 'Current'));
});

it('aborts unmounted reads and gives a remounted Dashboard its own initial statuses', async () => {
  const { reads } = readHarness(); const old = render(<Dashboard />); old.unmount();
  expect(reads.every(read => read.signal.aborted)).toBe(true); render(<Dashboard />);
  const owners = streams.map(status); await act(async () => reads.slice(0, 3).forEach(read => read.resolve(error())));
  owners.forEach(owner => assertStatus(owner, 'Loading')); expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  await act(async () => reads.slice(3).forEach(read => read.resolve())); streams.forEach(item => assertStatus(status(item), 'Current'));
});
