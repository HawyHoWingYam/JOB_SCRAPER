import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import Dashboard from './Dashboard';

const streams = [
  { path: '/stats/overview', name: 'Operational overview read', retry: 'Retry overview',
    heading: 'Dashboard', payload: { total_jobs: 12, enriched_jobs: 7, eligible_enriched_jobs: 7, ai_eligible_jobs: 10, ineligible_jobs: 2, pending_enrichment: 3 } },
  { path: '/ai/overview', name: 'AI telemetry read', retry: 'Retry AI telemetry',
    heading: 'AI run telemetry', payload: { active_runs: 0, failed_jobs: 0, last_completed_run: null, manual_pending_jobs: 2, needs_job_description: 1 } },
  { path: '/stats/skills?limit=30', name: 'Skills read', retry: 'Retry skills',
    heading: 'Top Matched Canonical Skills', payload: { processed_total: 7, matched_job_total: 5, match_coverage: 71,
      skills: [{ code: 'python', name: 'Python', count: 4, prevalence: 57, category: 'Backend', dashboard_bucket: 'Backend' }] } },
];
const response = payload => new Response(JSON.stringify(payload), { status: 200 });
const failure = id => new Response(JSON.stringify({ detail: 'Section delivery unavailable.' }), { status: 503, headers: { 'X-Request-ID': id } });
afterEach(() => vi.restoreAllMocks());

for (const stale of [false, true]) it.each(streams)('diagnostics: $name retains independent ' + (stale ? 'stale' : 'initial') + ' recovery and replacement ownership', async stream => {
  const user = userEvent.setup(), clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  let fail = !stale, release;
  const pending = new Map();
  globalThis.fetch = vi.fn(input => {
    const url = String(input), owner = streams.find(value => url.endsWith(value.path));
    if (!owner) throw new Error('Unexpected endpoint ' + url);
    if (pending.has(owner.path)) return pending.get(owner.path);
    return Promise.resolve(fail ? failure('first-' + owner.name) : response(owner.payload));
  });
  render(<Dashboard />);
  if (stale) {
    await screen.findByText('Python');
    fail = true; await user.click(screen.getByRole('button', { name: 'Refresh', exact: true }));
  }
  const initial = await screen.findByRole('alert', { name: stream.name });
  const retry = within(initial).getByRole('button', { name: stream.retry });
  await user.click(within(initial).getByRole('button', { name: 'Copy diagnostic ID' }));
  expect(clipboard).toHaveBeenLastCalledWith('first-' + stream.name);
  const count = globalThis.fetch.mock.calls.length;
  pending.set(stream.path, new Promise(resolve => { release = resolve; }));
  retry.focus(); fireEvent.click(retry); fireEvent.click(retry);
  const held = screen.getByRole('status', { name: stream.name });
  expect(within(held).getByText('Copied')).toBeVisible();
  expect(held).toHaveTextContent('Previous failure: Section delivery unavailable.');
  expect(retry).toHaveFocus(); expect(retry).toHaveAttribute('aria-busy', 'true');
  expect(globalThis.fetch).toHaveBeenCalledTimes(count + 1);
  await act(async () => release(failure('replacement-' + stream.name)));
  const replaced = await screen.findByRole('alert', { name: stream.name });
  expect(within(replaced).queryByText('Copied')).not.toBeInTheDocument();
  expect(within(replaced).queryByText('first-' + stream.name)).not.toBeInTheDocument();
  await user.click(within(replaced).getByRole('button', { name: 'Copy diagnostic ID' }));
  expect(clipboard).toHaveBeenLastCalledWith('replacement-' + stream.name);
  expect(globalThis.fetch).toHaveBeenCalledTimes(count + 1);
  for (const other of streams.filter(value => value !== stream)) {
    expect(screen.getByRole('alert', { name: other.name })).toHaveTextContent('first-' + other.name);
  }
  if (stale) {
    expect(screen.getByRole('article', { name: 'Retained Jobs', exact: true })).toHaveTextContent('12');
    expect(screen.getByRole('button', { name: 'Browse retained Jobs matched to Python' })).toBeVisible();
  }
  pending.delete(stream.path); fail = false; retry.focus(); fireEvent.click(retry);
  await waitFor(() => {
    expect(screen.queryByRole('alert', { name: stream.name })).not.toBeInTheDocument();
    expect(screen.queryByRole('status', { name: stream.name })).not.toBeInTheDocument();
  });
  expect(screen.getByRole('heading', { name: stream.heading, exact: true })).toHaveFocus();
  expect(globalThis.fetch).toHaveBeenCalledTimes(count + 2);
  expect(String(globalThis.fetch.mock.lastCall[0])).toContain(stream.path);
  for (const other of streams.filter(value => value !== stream)) expect(screen.getByRole('alert', { name: other.name })).toBeVisible();
});

it('diagnostics: malformed Skills keeps a plain message without inventing a diagnostic', async () => {
  globalThis.fetch = vi.fn(input => response(String(input).includes('/stats/skills') ? {} : streams.find(value => String(input).endsWith(value.path)).payload));
  render(<Dashboard />);
  const alert = await screen.findByRole('alert', { name: 'Skills read' });
  expect(alert).toHaveTextContent('Skills response is unavailable.');
  expect(within(alert).queryByRole('button', { name: 'Copy diagnostic ID' })).not.toBeInTheDocument();
});

it('diagnostics: an obsolete unmounted failure cannot publish an ID after a new Dashboard succeeds', async () => {
  let reject, signal;
  globalThis.fetch = vi.fn((input, init) => String(input).includes('/stats/overview') ? new Promise((_, fail) => { reject = fail; signal = init.signal; })
    : Promise.resolve(response(streams.find(value => String(input).endsWith(value.path)).payload)));
  const view = render(<Dashboard />); await screen.findByText('Python'); view.unmount(); expect(signal.aborted).toBe(true);
  globalThis.fetch = vi.fn(input => Promise.resolve(response(streams.find(value => String(input).endsWith(value.path)).payload)));
  render(<Dashboard />); await screen.findByText('Python');
  await act(async () => reject(new Error('Obsolete section failure.')));
  expect(screen.queryByText('Obsolete section failure.')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Copy diagnostic ID' })).not.toBeInTheDocument();
});
