import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import AIEnrichmentPage from './AIEnrichmentPage';

const storageKey = 'ai-enrichment-command-review:v1';
const failed = { id: 'failed-run', status: 'completed_with_failures', total_items: 2,
  pending_items: 0, completed_items: 0, failed_items: 2, cancelled_items: 0, excluded_items: 0 };
const active = { ...failed, id: 'active-run', status: 'running', pending_items: 1,
  total_items: 1, failed_items: 0, in_progress_items: 0 };
const json = (payload, status = 200) => Promise.resolve({ ok: status < 400, status,
  headers: new Headers({ 'X-Request-ID': 'owned-command-diagnostic' }), json: async () => payload });
let submitted;
function fixture({ runs = [failed], command = () => json({}) } = {}) {
  submitted = [];
  globalThis.fetch = vi.fn((input, init = {}) => {
    const url = new URL(String(input), 'http://test');
    if (url.pathname.endsWith('/filter-options')) return json({ sources: [{ source_site: 'jobsdb', classifications: [] }] });
    if (url.pathname.endsWith('/preview')) return json({ matching_pending_count: 1, effective_item_count: 1 });
    if (init.method === 'POST') { submitted.push({ url, init }); return command(url, init); }
    if (url.pathname.endsWith('/overview')) return json({ active_runs: runs.some(row => row.status === 'running') ? 1 : 0,
      pending_jobs: 1, ai_eligible_jobs: 1, failed_jobs: 2 });
    if (url.pathname.endsWith('/items')) return json({ items: [], total: 0, page: 1, page_size: 50, total_pages: 0 });
    if (url.pathname === '/api/ai/runs') return json({ runs });
    return json(runs.find(row => row.id === url.pathname.split('/').at(-1)) ?? failed);
  });
}
beforeEach(() => {
  window.history.replaceState(null, '', '#ai');
  window.localStorage.clear(); window.sessionStorage.clear();
  localStorage.setItem('ai-enrichment-filtered-run:v1', JSON.stringify({ filters: { source_sites: ['jobsdb'],
    source_classification_ids: [], source_subclassification_ids: [], posted_date_from: '', posted_date_to: '' }, limit: 50 }));
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  fixture();
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); window.sessionStorage.clear(); });
const posts = () => submitted;
const launch = async () => {
  const button = await screen.findByRole('button', { name: 'Run 1 filtered jobs' });
  await waitFor(() => expect(button).toBeEnabled()); return button;
};

it.each(['create', 'retry', 'stop'])('retains unconfirmed %s outcomes and checks current state without another POST', async kind => {
  fixture({ runs: kind === 'stop' ? [active, failed] : [failed] });
  const user = userEvent.setup(); render(<AIEnrichmentPage />);
  const command = kind === 'create' ? await launch() : await screen.findByRole('button', {
    name: kind === 'retry' ? 'Retry failed jobs (2)' : 'Stop', exact: true });
  await waitFor(() => expect(command).toBeEnabled());
  const stored = localStorage.getItem('ai-enrichment-filtered-run:v1');
  await user.click(command);
  const region = await screen.findByRole('region', { name: 'Unconfirmed AI run command' });
  expect(region).toHaveTextContent('The command may have been accepted');
  expect(posts()).toHaveLength(1);
  expect(command).toBeDisabled();
  expect(sessionStorage.getItem(storageKey)).toContain(kind);
  expect(localStorage.getItem('ai-enrichment-filtered-run:v1')).toBe(stored);
  expect(screen.queryByText(/Filtered run submitted|Retry run created|Stop requested for/)).not.toBeInTheDocument();
  await user.click(within(region).getByRole('button', { name: 'Check current runs' }));
  expect(await within(region).findByText('Current records were read successfully.')).toBeVisible();
  const reviewReads = globalThis.fetch.mock.calls
    .filter(([, init]) => init?.method !== 'POST')
    .map(([input]) => new URL(String(input), 'http://test'))
    .filter(url => url.pathname === '/api/ai/runs' && url.searchParams.has('limit')
      || url.pathname === `/api/ai/runs/${kind === 'stop' ? active.id : failed.id}`);
  expect(reviewReads.length).toBeGreaterThanOrEqual(2);
  expect(reviewReads.every(url => url.searchParams.get('include_job_ids') === 'false'
    && url.searchParams.get('include_excluded_job_ids') === 'false')).toBe(true);
  expect(posts()).toHaveLength(1);
  expect(command).toBeDisabled();
  const acknowledgement = within(region).getByRole('button', { name: 'I have reviewed current runs' });
  await waitFor(() => expect(acknowledgement).toBeEnabled());
  await user.click(acknowledgement);
  await waitFor(() => expect(region).not.toBeInTheDocument());
  expect(sessionStorage.getItem(storageKey)).toBeNull();
  expect(screen.getByRole('button', { name: 'Refresh AI console' })).toHaveFocus();
  expect(posts()).toHaveLength(1);
});

it('treats the legal empty create receipt as no run created without guessing a count', async () => {
  fixture({ command: () => json({ status: 'empty', run: null }) });
  const user = userEvent.setup(); render(<AIEnrichmentPage />);
  await user.click(await launch());
  expect(await screen.findByText('No pending jobs matched; no run was created.')).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Unconfirmed AI run command' })).not.toBeInTheDocument();
  expect(posts()).toHaveLength(1);
});

it.each(['copied', 'failed'])('keeps an unconfirmed command and its review independent of a %s UUID copy', async outcome => {
  const user = userEvent.setup();
  const writeText = vi.spyOn(navigator.clipboard, 'writeText');
  if (outcome === 'copied') writeText.mockResolvedValue();
  else writeText.mockRejectedValue(new Error('Controlled clipboard rejection'));
  render(<AIEnrichmentPage />);
  const command = await launch();
  await user.click(command);
  const review = await screen.findByRole('region', { name: 'Unconfirmed AI run command' });
  const stored = sessionStorage.getItem(storageKey);
  const reads = globalThis.fetch.mock.calls.length;
  await user.click(screen.getByRole('button', { name: 'Copy run UUID failed-run' }));
  const status = await screen.findByRole('status', { name: 'Run UUID copy failed-run' });
  expect(status).toHaveTextContent(outcome === 'copied'
    ? 'Copied run UUID failed-run.' : 'Unable to copy the run UUID. Select and copy the UUID shown above.');
  expect(review).toHaveTextContent('The command may have been accepted');
  expect(command).toBeDisabled();
  expect(sessionStorage.getItem(storageKey)).toBe(stored);
  expect(globalThis.fetch.mock.calls).toHaveLength(reads);
  expect(posts()).toHaveLength(1);
  await user.click(within(review).getByRole('button', { name: 'Check current runs' }));
  expect(await within(review).findByText('Current records were read successfully.')).toBeVisible();
  expect(posts()).toHaveLength(1);
});

it('excludes synchronous duplicate activations before React updates the disabled state', async () => {
  let release;
  fixture({ command: () => new Promise(resolve => { release = resolve; }) });
  render(<AIEnrichmentPage />);
  const button = await launch();
  act(() => { button.click(); button.click(); });
  expect(posts()).toHaveLength(1);
  await act(async () => { release(await json({ status: 'empty', run: null })); });
});

it.each([500, 'transport'])('retains uncertainty after %s and restores it after same-tab remount', async failure => {
  fixture({ command: () => failure === 'transport' ? Promise.reject(new TypeError('Connection lost')) : json({ detail: 'Server delivery failed' }, failure) });
  const user = userEvent.setup(), view = render(<AIEnrichmentPage />);
  await user.click(await launch());
  expect(await screen.findByRole('region', { name: 'Unconfirmed AI run command' })).toBeVisible();
  expect(posts()).toHaveLength(1);
  view.unmount(); render(<AIEnrichmentPage />);
  const region = await screen.findByRole('region', { name: 'Unconfirmed AI run command' });
  expect(region).toHaveTextContent('The command may have been accepted');
  expect(region).toHaveTextContent(failure === 500 ? 'owned-command-diagnostic' : 'req-');
  expect(posts()).toHaveLength(1);
});

it('keeps the readiness rejection and Settings link without an unconfirmed outcome', async () => {
  fixture({ command: () => json({ detail: 'Jobs runtime must be tested first.' }, 409) });
  const user = userEvent.setup(); render(<AIEnrichmentPage />);
  await user.click(await launch());
  expect(await screen.findByText('Jobs runtime must be tested first.')).toBeVisible();
  expect(screen.getByRole('link', { name: /Settings/ })).toHaveAttribute('href', '#settings?section=ai-runtime&profile=jobs&return=ai');
  expect(screen.queryByRole('region', { name: 'Unconfirmed AI run command' })).not.toBeInTheDocument();
  expect(posts()).toHaveLength(1);
});

it.each([400, 404, 422])('keeps known route rejection %s editable without replay or uncertainty', async status => {
  fixture({ command: () => json({ detail: 'Known command rejection' }, status) });
  const user = userEvent.setup(); render(<AIEnrichmentPage />);
  await user.click(await launch());
  expect(await screen.findByText('Known command rejection')).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Unconfirmed AI run command' })).not.toBeInTheDocument();
  expect(sessionStorage.getItem(storageKey)).toBeNull(); expect(posts()).toHaveLength(1);
});

it('bounds a pending command body at 15 seconds and retains its diagnostic without retry', async () => {
  fixture({ command: (_, init) => Promise.resolve({ ok: true, status: 200, headers: new Headers(),
    json: () => new Promise((_, reject) => {
      init.signal.addEventListener('abort', () => reject(new DOMException('Body cancelled', 'AbortError')), { once: true });
    }) }) });
  render(<AIEnrichmentPage />); const button = await launch();
  vi.useFakeTimers(); act(() => { button.click(); });
  await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
  const region = screen.getByRole('region', { name: 'Unconfirmed AI run command' });
  expect(region).toHaveTextContent('Request timed out after 15000 ms');
  expect(region).toHaveTextContent('Diagnostic ID:');
  expect(posts()).toHaveLength(1); expect(button).toBeDisabled();
});

it('keeps a failed storage write recoverable in memory and names the reload limitation', async () => {
  const prototype = Object.getPrototypeOf(window.sessionStorage);
  const original = prototype.setItem;
  vi.spyOn(prototype, 'setItem').mockImplementation(function (key, value) {
    if (key === storageKey) throw new Error('Storage unavailable');
    return original.call(this, key, value);
  });
  const user = userEvent.setup(); render(<AIEnrichmentPage />);
  await user.click(await launch());
  expect(await screen.findByRole('region', { name: 'Unconfirmed AI run command' })).toBeVisible();
  expect(screen.getByText(/This tab could not save the command review/)).toBeVisible();
  expect(posts()).toHaveLength(1);
});

it('keeps a malformed stored command unresolved instead of silently permitting launch', async () => {
  sessionStorage.setItem(storageKey, '{bad JSON');
  render(<AIEnrichmentPage />);
  const region = await screen.findByRole('region', { name: 'Unconfirmed AI run command' });
  expect(region).toHaveTextContent('previous command context could not be read');
  const button = await screen.findByRole('button', { name: 'Run 1 filtered jobs' });
  expect(button).toBeDisabled(); expect(posts()).toHaveLength(0);
});

it('retains check uncertainty after its real body deadline without replaying the command', async () => {
  const user = userEvent.setup(); render(<AIEnrichmentPage />); await user.click(await launch());
  const region = await screen.findByRole('region', { name: 'Unconfirmed AI run command' });
  const original = globalThis.fetch;
  globalThis.fetch = vi.fn((url, init) => String(url).includes('limit=20')
    ? Promise.resolve({ ok: true, status: 200, headers: new Headers(), json: () => new Promise((_, reject) => {
      init.signal.addEventListener('abort', () => reject(new DOMException('Body cancelled', 'AbortError')), { once: true });
    }) }) : original(url, init));
  vi.useFakeTimers();
  act(() => { within(region).getByRole('button', { name: 'Check current runs' }).click(); });
  await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
  expect(region).toHaveTextContent('Request timed out after 15000 ms');
  expect(within(region).getByRole('button', { name: 'Check current runs' })).toHaveAttribute('aria-busy', 'false');
  expect(within(region).queryByRole('button', { name: 'I have reviewed current runs' })).not.toBeInTheDocument();
  expect(posts()).toHaveLength(1);
});

it('keeps uncertainty after a malformed review and ordinary refresh; a valid check remains GET-only', async () => {
  const user = userEvent.setup(); render(<AIEnrichmentPage />);
  await user.click(await launch());
  const region = await screen.findByRole('region', { name: 'Unconfirmed AI run command' });
  const original = globalThis.fetch;
  let damaged = true;
  globalThis.fetch = vi.fn((url, init) => damaged && String(url).includes('limit=20') ? json({ runs: [null] }) : original(url, init));
  await user.click(within(region).getByRole('button', { name: 'Check current runs' }));
  expect(await within(region).findByText('Run history response is unavailable.')).toBeVisible();
  expect(within(region).queryByRole('button', { name: 'I have reviewed current runs' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Refresh AI console' }));
  expect(region).toBeVisible(); expect(posts()).toHaveLength(1);
  damaged = false; await user.click(within(region).getByRole('button', { name: 'Check current runs' }));
  expect(await within(region).findByText('Current records were read successfully.')).toBeVisible();
  expect(posts()).toHaveLength(1);
});

it('guards duplicate checks and respects intentional later focus', async () => {
  const user = userEvent.setup(); render(<AIEnrichmentPage />); await user.click(await launch());
  const region = await screen.findByRole('region', { name: 'Unconfirmed AI run command' });
  const original = globalThis.fetch; let release;
  globalThis.fetch = vi.fn((url, init) => String(url).includes('limit=20')
    ? new Promise(resolve => { release = resolve; }) : original(url, init));
  const check = within(region).getByRole('button', { name: 'Check current runs' });
  check.focus(); act(() => { check.click(); check.click(); });
  expect(check).toHaveAttribute('aria-disabled', 'true');
  expect(globalThis.fetch.mock.calls.filter(([url]) => String(url).includes('limit=20'))).toHaveLength(1);
  const later = screen.getByLabelText('Pending Limit'); later.focus();
  await act(async () => { release(await json({ runs: [failed] })); });
  expect(later).toHaveFocus(); expect(posts()).toHaveLength(1);
});

it('aborts delivery on unmount, preserves the pending descriptor and ignores its late receipt', async () => {
  let release, signal;
  fixture({ command: (_, init) => { signal = init.signal; return new Promise(resolve => { release = resolve; }); } });
  const user = userEvent.setup(), view = render(<AIEnrichmentPage />);
  await user.click(await launch());
  expect(JSON.parse(sessionStorage.getItem(storageKey)).kind).toBe('create');
  view.unmount(); expect(signal.aborted).toBe(true);
  render(<AIEnrichmentPage />);
  const region = await screen.findByRole('region', { name: 'Unconfirmed AI run command' });
  await act(async () => { release(await json({ status: 'empty', run: null })); });
  expect(region).toBeVisible(); expect(posts()).toHaveLength(1);
  expect(screen.queryByText('No pending jobs matched; no run was created.')).not.toBeInTheDocument();
});

it('does not insert an unused malformed receipt projection into monitor cards', async () => {
  fixture({ command: () => json({ ...active, id: 'accepted-new-run', total_items: 1, excluded_items: 0,
    current_job_title: { unusable: true }, completed_items: null }) });
  const user = userEvent.setup(); render(<AIEnrichmentPage />);
  await user.click(await launch());
  expect(await screen.findByText('Filtered run submitted for 1 jobs.')).toBeVisible();
  expect(screen.getAllByTestId('run-monitor-card').every(card => !card.textContent.includes('accepted-new-run'))).toBe(true);
  expect(posts()).toHaveLength(1);
});
