import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AISettingsPage from './AISettingsPage';
import { aiSettingsPayload } from '../../../e2e/scheduler/settingsFixtures';

const response = (payload, status = 200) => ({ ok: status < 400, status, json: async () => structuredClone(payload) });

function setup() {
  window.history.replaceState(null, '', '/#settings?section=ai-runtime');
  const payload = structuredClone(aiSettingsPayload);
  for (const key of ['runtime_status', 'company_runtime_status']) {
    Object.assign(payload[key], { is_ready: true, requires_test: false, is_degraded: false, last_test_status: 'passed', degradation_reason: null, web_search: { available: false, reason: 'Search probe did not pass.' } });
  }
  const state = { payload, failedScope: null, readFailure: false };
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    if (url === '/api/settings/ai' && !options.method) {
      if (state.readFailure) throw new Error('Status connection lost');
      return response(state.payload);
    }
    if (url === '/api/settings/ai/test' && options.method === 'POST') {
      const { scope } = JSON.parse(options.body);
      const runtime = state.payload[scope === 'jobs' ? 'runtime_status' : 'company_runtime_status'];
      if (state.failedScope === scope) {
        Object.assign(runtime, { is_ready: false, is_degraded: true, last_test_status: 'failed', degradation_reason: `${scope} profile is blocked by the last failed test`, last_test_error: 'Model probe failed.' });
        return response({ detail: { scope, error_message: 'Model probe failed.' } }, 422);
      }
      return response({ ok: true, scope, latency_ms: 12, model_check: { ok: true, latency_ms: 12 }, web_search_check: scope === 'companies' ? { ok: false, supported: false, error_message: 'Search is unsupported.' } : null });
    }
    throw new Error(`Unexpected request ${options.method || 'GET'} ${url}`);
  }));
  return state;
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Settings saved readiness and draft test ownership', () => {
  it('interprets persisted timezone-free probe timestamps as UTC', async () => {
    const state = setup();
    state.payload.runtime_status.last_tested_at = '2026-10-07T16:30:00';
    state.payload.company_runtime_status.last_tested_at = '2026-10-07T16:30:00+00:00';
    render(<AISettingsPage />);
    for (const label of ['AI Enrichment saved runtime', 'Companies saved runtime']) {
      const region = await screen.findByRole('region', { name: label });
      expect(region).toHaveTextContent(/Last probe: 08 Oct 2026, 12:30 am HKT/);
    }
  });

  it('rereads failed-probe state instead of retaining the old ready header', async () => {
    const state = setup();
    state.failedScope = 'jobs';
    render(<AISettingsPage />);
    await screen.findByText('Saved runtime ready');
    fireEvent.click(screen.getByRole('button', { name: 'Test AI Enrichment configuration' }));
    await screen.findByText('Model probe failed.');
    await waitFor(() => expect(screen.queryByText('Saved runtime ready')).not.toBeInTheDocument());
    expect(fetch.mock.calls.filter(([url, options]) => url === '/api/settings/ai' && !options.method)).toHaveLength(2);
  });

  it('shows independent saved readiness and Company search availability', async () => {
    setup();
    render(<AISettingsPage />);
    const jobs = await screen.findByRole('region', { name: 'AI Enrichment saved runtime' });
    const companies = screen.getByRole('region', { name: 'Companies saved runtime' });
    expect(jobs).toHaveTextContent('Ready');
    expect(companies).toHaveTextContent('Ready');
    expect(companies).toHaveTextContent('Web Search unavailable');
    expect(companies).toHaveTextContent('Search probe did not pass.');
    expect(jobs).not.toHaveTextContent('Web Search');
  });

  it('preserves edited model and credential input while refreshing saved state using GET only', async () => {
    setup();
    render(<AISettingsPage />);
    const model = await screen.findByLabelText('AI Enrichment Model');
    fireEvent.change(model, { target: { value: 'edited-draft-model' } });
    const key = screen.getByLabelText('AI Enrichment API key', { selector: 'input' });
    fireEvent.change(key, { target: { value: 'draft-test-key' } });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh saved status' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh saved status' })).toHaveAttribute('aria-disabled', 'false'));
    expect(model).toHaveValue('edited-draft-model');
    expect(key).toHaveValue('draft-test-key');
    expect(fetch.mock.calls.every(([, options]) => !options?.method || options.method === 'GET')).toBe(true);
  });

  it('marks an edited profile test as stale without retesting or moving focus', async () => {
    setup();
    render(<AISettingsPage />);
    const model = await screen.findByLabelText('AI Enrichment Model');
    fireEvent.click(screen.getByRole('button', { name: 'Test AI Enrichment configuration' }));
    await screen.findByText('Configuration test passed');
    await waitFor(() => expect(model).toBeEnabled());
    model.focus();
    fireEvent.change(model, { target: { value: 'different-draft' } });
    expect(await screen.findByText('Draft changed after this test')).toBeInTheDocument();
    expect(model).toHaveFocus();
    fireEvent.change(model, { target: { value: 'gemini-2.5-flash' } });
    await screen.findByText('Configuration test passed');
    expect(model).toHaveFocus();
    expect(fetch.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1);
  });

  it.each([false, true])('keeps a pending saved-status read focusable and ignores duplicate activation (failure=%s)', async (failure) => {
    const state = setup();
    const initialFetch = globalThis.fetch;
    let hold = false, settle, signal;
    vi.stubGlobal('fetch', vi.fn((url, options = {}) => {
      if (hold && url === '/api/settings/ai' && !options.method) {
        signal = options.signal;
        return new Promise((resolve, reject) => { settle = () => failure ? reject(new Error('Status connection lost')) : resolve(response(state.payload)); });
      }
      return initialFetch(url, options);
    }));
    render(<AISettingsPage />);
    const model = await screen.findByLabelText('AI Enrichment Model');
    fireEvent.change(model, { target: { value: 'later-status-draft' } });
    const refresh = screen.getByRole('button', { name: 'Refresh saved status' });
    hold = true; refresh.focus(); fireEvent.click(refresh);
    await waitFor(() => expect(settle).toBeTypeOf('function'));
    expect(refresh).toHaveAttribute('aria-disabled', 'true');
    expect(refresh).toHaveAttribute('aria-busy', 'true');
    expect(refresh).not.toBeDisabled();
    expect(refresh).toHaveFocus();
    fireEvent.click(refresh); fireEvent.click(refresh);
    expect(fetch.mock.calls).toHaveLength(2);
    expect(signal.aborted).toBe(false);
    model.focus();
    await act(async () => { settle(); });
    await waitFor(() => expect(refresh).toHaveAttribute('aria-disabled', 'false'));
    expect(refresh).toHaveAttribute('aria-busy', 'false');
    expect(model).toHaveFocus();
    expect(model).toHaveValue('later-status-draft');
    expect(fetch.mock.calls).toHaveLength(2);
    if (failure) expect(screen.getByRole('alert')).toHaveTextContent('Status connection lost');
  });

  it('retains each profile draft result when testing the other profile', async () => {
    setup();
    render(<AISettingsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Test AI Enrichment configuration' }));
    await screen.findByText('Configuration test passed');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Test Companies configuration' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Test Companies configuration' }));
    await screen.findByText('Configuration test passed with warnings');
    expect(within(screen.getByLabelText('AI Enrichment draft test')).getByText('Configuration test passed')).toBeInTheDocument();
    expect(screen.getByLabelText('Companies draft test')).toHaveTextContent('Search is unsupported.');
  });

  it('marks failed status rereads unavailable and recovers without replaying the probe', async () => {
    const state = setup();
    render(<AISettingsPage />);
    await screen.findByText('Saved runtime ready');
    state.readFailure = true;
    fireEvent.click(screen.getByRole('button', { name: 'Test AI Enrichment configuration' }));
    await screen.findByText('Configuration test passed');
    await waitFor(() => expect(screen.queryByText('Saved runtime ready')).not.toBeInTheDocument());
    expect(screen.getByRole('region', { name: 'AI Enrichment saved runtime' })).toHaveTextContent('Last known');
    state.readFailure = false;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh saved status' }));
    await screen.findByText('Saved runtime ready');
    expect(fetch.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1);
  });

  it('keeps missing readiness neutral while still showing the known saved provider', async () => {
    const state = setup();
    delete state.payload.runtime_status;
    render(<AISettingsPage />);
    const jobs = await screen.findByRole('region', { name: 'AI Enrichment saved runtime' });
    expect(jobs).toHaveTextContent('Gemini');
    expect(jobs).toHaveTextContent('Unavailable');
    expect(jobs).not.toHaveTextContent('Blocked');
    expect(screen.queryByText('Saved runtime ready')).not.toBeInTheDocument();
  });

  it('bounds a hanging provider test, refreshes status and permits an explicit later action', async () => {
    setup();
    const originalFetch = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn((url, options = {}) => {
      if (options.method === 'POST') return new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      });
      return originalFetch(url, options);
    }));
    const nativeSetTimeout = globalThis.setTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation((callback, delay, ...args) => nativeSetTimeout(callback, delay === 660000 ? 0 : delay, ...args));
    render(<AISettingsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Test AI Enrichment configuration' }));
    expect(await screen.findByText('Test result not confirmed')).toBeInTheDocument();
    expect(screen.getByLabelText('AI Enrichment draft test')).toHaveTextContent('Request timed out after 660000 ms');
    expect(screen.getByRole('button', { name: 'Test AI Enrichment configuration' })).toBeEnabled();
    expect(fetch.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1);
    expect(fetch.mock.calls.filter(([url, options]) => url === '/api/settings/ai' && !options.method)).toHaveLength(2);
  });

  it('cancels an owned probe on unmount and ignores its late result without a follow-up read', async () => {
    setup();
    const originalFetch = globalThis.fetch;
    let resolveProbe;
    let probeSignal;
    vi.stubGlobal('fetch', vi.fn((url, options = {}) => {
      if (options.method === 'POST') {
        probeSignal = options.signal;
        return new Promise(resolve => { resolveProbe = resolve; });
      }
      return originalFetch(url, options);
    }));
    const view = render(<AISettingsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Test AI Enrichment configuration' }));
    await waitFor(() => expect(resolveProbe).toBeTypeOf('function'));
    view.unmount();
    expect(probeSignal.aborted).toBe(true);
    await act(async () => { resolveProbe(response({ ok: true, latency_ms: 1 })); });
    expect(fetch.mock.calls.filter(([url, options]) => url === '/api/settings/ai' && !options.method)).toHaveLength(1);
  });

  it('does not claim a successful test when its successful HTTP body is missing', async () => {
    setup();
    const originalFetch = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn((url, options = {}) => options.method === 'POST' ? response(null) : originalFetch(url, options)));
    render(<AISettingsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Test AI Enrichment configuration' }));
    await screen.findByText('Test result not confirmed');
    expect(screen.queryByText('Configuration test passed')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Test AI Enrichment configuration' })).toBeEnabled());
    expect(fetch.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1);
  });

  it('rejects an incomplete status response without losing visible editable fields', async () => {
    setup();
    const originalFetch = globalThis.fetch;
    let incomplete = false;
    vi.stubGlobal('fetch', vi.fn((url, options = {}) => incomplete && !options.method ? response({}) : originalFetch(url, options)));
    render(<AISettingsPage />);
    const model = await screen.findByLabelText('AI Enrichment Model');
    fireEvent.change(model, { target: { value: 'retained-draft' } });
    incomplete = true;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh saved status' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Saved runtime response is incomplete');
    expect(model).toHaveValue('retained-draft');
    expect(screen.getByRole('region', { name: 'AI Enrichment saved runtime' })).toHaveTextContent('Last known');
    expect(screen.getByRole('group', { name: 'AI Enrichment provider' })).toBeInTheDocument();
  });

  it('keeps the draft and credential input when a save response is incomplete', async () => {
    setup();
    const originalFetch = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn((url, options = {}) => options.method === 'PUT' ? response({}) : originalFetch(url, options)));
    render(<AISettingsPage />);
    const model = await screen.findByLabelText('AI Enrichment Model');
    const secret = screen.getByLabelText('AI Enrichment API key', { selector: 'input' });
    fireEvent.change(model, { target: { value: 'save-unconfirmed-draft' } });
    fireEvent.change(secret, { target: { value: 'save-unconfirmed-key' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await screen.findByText('Save not confirmed');
    expect(model).toHaveValue('save-unconfirmed-draft');
    expect(secret).toHaveValue('save-unconfirmed-key');
    expect(fetch.mock.calls.filter(([, options]) => options?.method === 'PUT')).toHaveLength(1);
  });
});
