import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ScraperPacingSettings from './ScraperPacingSettings';

const items = ['jobsdb', 'ctgoodjobs', 'offertoday'].map(source_site => ({
  source_site, interval_min_seconds: 1, interval_max_seconds: 3,
  burst_size: 20, burst_pause_seconds: 30,
}));
const payload = () => ({ items: structuredClone(items), active_detail_task_count: 2 });
const response = (body, status = 200, id = null) => ({
  ok: status < 400, status, headers: new Headers(id ? { 'X-Request-ID': id } : {}),
  json: async () => structuredClone(body),
});
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
function setup(body = payload()) {
  const state = { read: () => response(body) };
  vi.stubGlobal('fetch', vi.fn((url, options = {}) => {
    expect(url).toBe('/api/settings/scraper-pacing');
    expect(options.method || 'GET').toBe('GET');
    return Promise.resolve(state.read(options));
  }));
  return state;
}
afterEach(() => {
  vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks();
  if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
  else delete navigator.clipboard;
});

const malformed = [
  ['null', () => null], ['missing list', () => ({ active_detail_task_count: 0 })],
  ['non-array list', () => ({ items: {}, active_detail_task_count: 0 })],
  ['empty list', () => ({ items: [], active_detail_task_count: 0 })],
  ['null row', data => ({ ...data, items: [null, ...data.items] })],
  ['missing source', data => ({ ...data, items: data.items.slice(1) })],
  ['duplicate source', data => ({ ...data, items: [...data.items, data.items[0]] })],
  ['missing task count', data => { delete data.active_detail_task_count; return data; }],
  ...[null, -1, 1.5, '2', false].map(value => [`invalid task count ${value}`, data => ({ ...data, active_detail_task_count: value })]),
  ...['interval_min_seconds', 'interval_max_seconds', 'burst_size', 'burst_pause_seconds'].map(key => [
    `missing ${key}`, data => { delete data.items[0][key]; return data; },
  ]),
  ...[null, '20', true, Infinity, NaN, 0, 1001, 1.5].map(value => [
    `invalid burst ${value}`, data => { data.items[0].burst_size = value; return data; },
  ]),
  ['invalid interval order', data => { data.items[0].interval_min_seconds = 4; return data; }],
  ['interval below minimum', data => { data.items[0].interval_min_seconds = 0; return data; }],
  ['interval above maximum', data => { data.items[0].interval_max_seconds = 61; return data; }],
  ['negative pause', data => { data.items[0].burst_pause_seconds = -1; return data; }],
  ['excessive pause', data => { data.items[0].burst_pause_seconds = 3601; return data; }],
];

describe('Scraper Pacing truthful GET recovery', () => {
  it.each(malformed)('rejects %s without claiming Saved or inventing task counts', async (_label, transform) => {
    const state = setup(transform(payload()));
    render(<ScraperPacingSettings />);
    await waitFor(() => expect(screen.queryByText('Loading scraper pacing...')).not.toBeInTheDocument());
    expect(screen.getByRole('alert')).toHaveTextContent('Scraper pacing response is incomplete. Retry loading pacing.');
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    expect(screen.queryByText(/active manual detail tasks?/)).not.toBeInTheDocument();
    expect(screen.queryByText('Saved', { exact: true })).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(1);
    state.read = () => response(payload());
    fireEvent.click(screen.getByRole('button', { name: 'Retry loading pacing' }));
    expect(await screen.findByLabelText('JobsDB Burst size')).toHaveValue(20);
    expect(screen.getByText('2 active manual detail tasks')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('accepts zero, numeric boundaries, reordered sources and unused future metadata', async () => {
    const data = payload();
    data.active_detail_task_count = 0;
    data.items[0] = { ...data.items[0], interval_min_seconds: 0.1, interval_max_seconds: 60, burst_size: 1, burst_pause_seconds: 0 };
    data.items[1] = { ...data.items[1], interval_min_seconds: 60, interval_max_seconds: 60, burst_size: 1000, burst_pause_seconds: 3600 };
    data.items.reverse();
    data.items.push({ source_site: 'future-source', extra: true });
    data.metadata = { revision: 2 };
    setup(data); render(<ScraperPacingSettings />);
    expect(await screen.findByLabelText('JobsDB Minimum interval')).toHaveValue(0.1);
    expect(screen.getByLabelText('CTGoodJobs Burst size')).toHaveValue(1000);
    expect(screen.getByLabelText('JobsDB Burst pause')).toHaveValue(0);
    expect(screen.getByLabelText('OfferToday Burst size')).toHaveValue(20);
    expect(screen.getByText('0 active manual detail tasks')).toBeInTheDocument();
    expect(screen.getAllByText('Saved', { exact: true })).toHaveLength(3);
  });

  it('names pending loading and cancels the actual request on unmount', async () => {
    const state = setup();
    let settle, signal;
    state.read = options => { signal = options.signal; return new Promise(resolve => { settle = resolve; }); };
    const view = render(<ScraperPacingSettings />);
    expect(screen.getByRole('status', { name: 'Loading scraper pacing' })).toHaveTextContent('Loading scraper pacing...');
    view.unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => settle(response(payload())));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([false, true])('isolates and aborts an obsolete StrictMode response (failure=%s)', async failure => {
    const state = setup();
    let settle, oldSignal, calls = 0;
    state.read = options => {
      if (++calls !== 1) return response(payload());
      oldSignal = options.signal;
      return new Promise(resolve => { settle = resolve; });
    };
    render(<StrictMode><ScraperPacingSettings /></StrictMode>);
    expect(await screen.findByLabelText('JobsDB Burst size')).toHaveValue(20);
    expect(oldSignal.aborted).toBe(true);
    fireEvent.change(screen.getByLabelText('JobsDB Burst size'), { target: { value: '45' } });
    await act(async () => settle(failure ? response({ detail: 'Old read failure' }, 503, 'old-id') : response(null)));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText('JobsDB Burst size')).toHaveValue(45);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('keeps header-backed IDs copyable and clears them after one explicit valid GET', async () => {
    const state = setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    state.read = () => response({ detail: 'Pacing read unavailable' }, 503, 'pacing-read-id');
    render(<ScraperPacingSettings />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Pacing read unavailable');
    expect(alert).toHaveTextContent('Diagnostic ID: pacing-read-id');
    fireEvent.click(within(alert).getByRole('button', { name: 'Copy diagnostic ID' }));
    expect(await within(alert).findByRole('status')).toHaveTextContent('Copied');
    expect(writeText).toHaveBeenCalledWith('pacing-read-id');
    expect(fetch).toHaveBeenCalledTimes(1);
    state.read = () => response(payload());
    fireEvent.click(screen.getByRole('button', { name: 'Retry loading pacing' }));
    await screen.findByLabelText('JobsDB Burst size');
    expect(screen.queryByText(/Diagnostic ID:/)).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('releases an actual 15s deadline with its generated ID then recovers', async () => {
    const state = setup();
    state.read = options => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    });
    vi.useFakeTimers(); render(<ScraperPacingSettings />);
    const id = fetch.mock.calls[0][1].headers.get('X-Request-ID');
    await act(async () => vi.advanceTimersByTimeAsync(15000));
    expect(screen.getByRole('alert')).toHaveTextContent('Request timed out after 15000 ms');
    expect(screen.getByRole('alert')).toHaveTextContent(`Diagnostic ID: ${id}`);
    vi.useRealTimers(); state.read = () => response(payload());
    fireEvent.click(screen.getByRole('button', { name: 'Retry loading pacing' }));
    expect(await screen.findByLabelText('JobsDB Burst size')).toHaveValue(20);
  });
});
