import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AISettingsPage from './AISettingsPage';
import { aiSettingsPayload } from '../../../e2e/scheduler/settingsFixtures';

const response = (body, status = 200, id = null) => ({
  ok: status < 400, status, headers: new Headers(id ? { 'X-Request-ID': id } : {}),
  json: async () => structuredClone(body),
});
const failure = id => response({ detail: 'Saved status unavailable' }, 503, id);
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

function setup() {
  window.history.replaceState(null, '', '/#settings?section=ai-runtime');
  const payload = structuredClone(aiSettingsPayload);
  for (const key of ['runtime_status', 'company_runtime_status']) {
    Object.assign(payload[key], { is_ready: true, requires_test: false, is_degraded: false });
  }
  const state = { payload, read: () => response(payload) };
  vi.stubGlobal('fetch', vi.fn((url, options = {}) => {
    expect(url).toBe('/api/settings/ai');
    expect(options.method || 'GET').toBe('GET');
    return Promise.resolve(state.read(options));
  }));
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  return { state, writeText };
}

async function failOwner(owner, state, id) {
  state.read = () => failure(id);
  if (owner === 'initial') render(<AISettingsPage />);
  else {
    state.read = () => response(state.payload);
    render(<AISettingsPage />);
    await screen.findByText('Saved runtime ready');
    state.read = () => failure(id);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh saved status' }));
  }
  return await screen.findByRole('alert');
}

afterEach(() => {
  vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks();
  if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
  else delete navigator.clipboard;
});

describe('AI Settings GET diagnostics through the shared client', () => {
  it.each(['initial', 'status'])('copies the response ID and clears it after GET-only %s recovery', async owner => {
    const { state, writeText } = setup();
    const alert = await failOwner(owner, state, `settings-${owner}-read-id`);
    expect(alert).toHaveTextContent(`Diagnostic ID: settings-${owner}-read-id`);
    expect(alert).toHaveTextContent(owner === 'initial'
      ? 'Failed to load AI settings (503)'
      : 'Could not refresh saved runtime status: Saved status unavailable. Showing last known values; your draft is retained.');
    const calls = fetch.mock.calls.length;
    fireEvent.click(within(alert).getByRole('button', { name: 'Copy diagnostic ID' }));
    await within(alert).findByRole('status');
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(`settings-${owner}-read-id`);
    expect(fetch).toHaveBeenCalledTimes(calls);
    if (owner === 'status') {
      fireEvent.change(screen.getByLabelText('AI Enrichment Model'), { target: { value: 'retained-jobs-draft' } });
      fireEvent.change(screen.getByLabelText('Companies Model'), { target: { value: 'retained-companies-draft' } });
    }
    state.read = () => response(state.payload);
    fireEvent.click(screen.getByRole('button', { name: owner === 'initial'
      ? 'Retry loading settings' : 'Refresh saved status' }));
    await screen.findByText('Saved runtime ready');
    expect(screen.queryByText(/Diagnostic ID:/)).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(calls + 1);
    if (owner === 'status') {
      expect(screen.getByLabelText('AI Enrichment Model')).toHaveValue('retained-jobs-draft');
      expect(screen.getByLabelText('Companies Model')).toHaveValue('retained-companies-draft');
    }
  });

  it('replaces failed status IDs and resets copied feedback without moving deliberate field focus', async () => {
    const { state, writeText } = setup();
    await failOwner('status', state, 'old-status-id');
    fireEvent.click(screen.getByRole('button', { name: 'Copy diagnostic ID' }));
    expect(await within(screen.getByRole('alert')).findByRole('status')).toHaveTextContent('Copied');
    let settle;
    state.read = () => new Promise(resolve => { settle = resolve; });
    const refresh = screen.getByRole('button', { name: 'Refresh saved status' });
    refresh.focus(); fireEvent.click(refresh);
    await waitFor(() => expect(settle).toBeTypeOf('function'));
    fireEvent.click(refresh);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(screen.getByRole('alert')).toHaveTextContent('old-status-id');
    const model = screen.getByLabelText('AI Enrichment Model');
    model.focus(); fireEvent.change(model, { target: { value: 'later-edit' } });
    await act(async () => settle(failure('new-status-id')));
    expect(screen.getByRole('alert')).toHaveTextContent('new-status-id');
    expect(screen.queryByText('Copied')).not.toBeInTheDocument();
    expect(model).toHaveFocus(); expect(model).toHaveValue('later-edit');
    fireEvent.click(screen.getByRole('button', { name: 'Copy diagnostic ID' }));
    await screen.findByText('Copied');
    expect(writeText.mock.calls.map(([id]) => id)).toEqual(['old-status-id', 'new-status-id']);
  });

  it.each(['initial', 'status'])('retains generated transport IDs for %s errors', async owner => {
    const { state } = setup();
    if (owner === 'status') {
      render(<AISettingsPage />);
      await screen.findByText('Saved runtime ready');
    }
    state.read = () => { throw new Error('Connection lost'); };
    if (owner === 'initial') render(<AISettingsPage />);
    else fireEvent.click(screen.getByRole('button', { name: 'Refresh saved status' }));
    const alert = await screen.findByRole('alert');
    const options = fetch.mock.calls.at(-1)[1];
    const generatedId = options.headers.get('X-Request-ID');
    expect(generatedId).toMatch(/^req-/);
    expect(alert).toHaveTextContent(`Diagnostic ID: ${generatedId}`);
    expect(alert).toHaveTextContent('Connection lost');
  });

  it.each(['initial', 'status'])('shows the generated diagnostic on an actual 15s %s deadline', async owner => {
    const { state } = setup();
    if (owner === 'status') {
      render(<AISettingsPage />);
      await screen.findByText('Saved runtime ready');
    }
    state.read = options => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    });
    vi.useFakeTimers();
    if (owner === 'initial') render(<AISettingsPage />);
    else fireEvent.click(screen.getByRole('button', { name: 'Refresh saved status' }));
    const id = fetch.mock.calls.at(-1)[1].headers.get('X-Request-ID');
    await act(async () => vi.advanceTimersByTimeAsync(15000));
    expect(screen.getByRole('alert')).toHaveTextContent('Request timed out after 15000 ms');
    expect(screen.getByRole('alert')).toHaveTextContent(`Diagnostic ID: ${id}`);
    vi.useRealTimers();
    state.read = () => response(state.payload);
    fireEvent.click(screen.getByRole('button', { name: owner === 'initial'
      ? 'Retry loading settings' : 'Refresh saved status' }));
    await screen.findByText('Saved runtime ready');
    expect(screen.queryByText(/Diagnostic ID:/)).not.toBeInTheDocument();
  });

  it('keeps selectable diagnostics without clipboard support', async () => {
    const { state } = setup();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    const alert = await failOwner('initial', state, 'selectable-id');
    expect(alert.querySelector('code')).toHaveTextContent('selectable-id');
    expect(screen.queryByRole('button', { name: 'Copy diagnostic ID' })).not.toBeInTheDocument();
  });

  it('reports rejected copy without clearing the read error or repeating a request', async () => {
    const { state, writeText } = setup();
    writeText.mockRejectedValue(new Error('Clipboard unavailable'));
    await failOwner('status', state, 'copy-rejected-id');
    fireEvent.click(screen.getByRole('button', { name: 'Copy diagnostic ID' }));
    expect(await within(screen.getByRole('alert')).findByRole('status')).toHaveTextContent('Copy unavailable');
    expect(screen.getByRole('alert')).toHaveTextContent('copy-rejected-id');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('does not invent a diagnostic for a locally rejected successful payload', async () => {
    const { state } = setup();
    state.read = () => response(null, 200, 'successful-response-id');
    render(<AISettingsPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Saved runtime response is incomplete.');
    expect(screen.queryByText(/Diagnostic ID:/)).not.toBeInTheDocument();
  });

  it.each([false, true])('ignores an obsolete StrictMode initial response (late failure=%s)', async lateFailure => {
    const { state } = setup();
    let settle, oldSignal, calls = 0;
    state.read = options => {
      calls += 1;
      if (calls !== 1) return response(state.payload);
      oldSignal = options.signal;
      return new Promise(resolve => { settle = resolve; });
    };
    render(<StrictMode><AISettingsPage /></StrictMode>);
    await screen.findByText('Saved runtime ready');
    expect(oldSignal.aborted).toBe(true);
    await act(async () => settle(lateFailure ? failure('obsolete-id') : response(state.payload)));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText(/Diagnostic ID:/)).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([false, true])('ignores an unmounted status refresh after a new Settings mount (late failure=%s)', async lateFailure => {
    const { state } = setup();
    const oldView = render(<AISettingsPage />);
    await screen.findByText('Saved runtime ready');
    let settle, oldSignal;
    state.read = options => {
      oldSignal = options.signal;
      return new Promise(resolve => { settle = resolve; });
    };
    fireEvent.click(screen.getByRole('button', { name: 'Refresh saved status' }));
    await waitFor(() => expect(settle).toBeTypeOf('function'));
    oldView.unmount();
    expect(oldSignal.aborted).toBe(true);
    state.read = () => response(state.payload);
    render(<AISettingsPage />);
    await screen.findByText('Saved runtime ready');
    await act(async () => settle(lateFailure ? failure('unmounted-status-id') : response(state.payload)));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText(/Diagnostic ID:/)).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});
