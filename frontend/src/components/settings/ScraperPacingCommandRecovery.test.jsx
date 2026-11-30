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
const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
function setup() {
  const state = { read: () => response(payload()), command: () => response(null) };
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  vi.stubGlobal('fetch', vi.fn((url, options = {}) => {
    expect(String(url)).toMatch(/^\/api\/settings\/scraper-pacing/);
    return Promise.resolve((options.method || 'GET') === 'GET' ? state.read(options) : state.command(options));
  }));
  return state;
}
async function open() {
  const view = render(<ScraperPacingSettings />);
  const burst = await screen.findByLabelText('JobsDB Burst size');
  return { ...view, burst, card: burst.closest('article') };
}
const change = (field, value) => fireEvent.change(field, { target: { value: String(value) } });
const commandCalls = () => fetch.mock.calls.filter(([, options]) => ['PUT', 'POST'].includes(options.method));
const checkButton = card => within(card).getByRole('button', { name: 'Check saved JobsDB settings', exact: true });
afterEach(() => {
  vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks();
  if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard); else delete navigator.clipboard;
});

const invalidReceipts = [
  ['null', () => null], ['array', () => []],
  ['missing source', item => { delete item.source_site; return item; }],
  ['wrong source', item => ({ ...item, source_site: 'ctgoodjobs' })],
  ['missing field', item => { delete item.burst_pause_seconds; return item; }],
  ['numeric string', item => ({ ...item, burst_size: '44' })],
  ['invalid interval order', item => ({ ...item, interval_min_seconds: 4 })],
  ['fractional burst', item => ({ ...item, burst_size: 1.5 })],
];

describe('Scraper Pacing command outcome reconciliation', () => {
  for (const action of ['Save JobsDB', 'Reset defaults']) {
    it.each(invalidReceipts)(`${action}: retains edits after %s and checks only by GET`, async (_label, transform) => {
      const state = setup();
      state.command = () => response(transform(structuredClone(items[0])));
      const { burst, card } = await open();
      change(burst, 44); change(screen.getByLabelText('CTGoodJobs Burst size'), 55);
      fireEvent.click(within(card).getByRole('button', { name: action, exact: true }));
      expect(await within(card).findByRole('alert')).toHaveTextContent('outcome is unconfirmed');
      expect(burst).toHaveValue(44);
      expect(within(card).getByText('Unconfirmed', { exact: true })).toBeInTheDocument();
      expect(within(card).queryByText('Saved', { exact: true })).not.toBeInTheDocument();
      expect(within(card).queryByText(/Settings saved\.|Defaults restored\./)).not.toBeInTheDocument();
      for (const name of ['Save JobsDB', 'Reset defaults', 'Discard JobsDB changes'])
        expect(within(card).getByRole('button', { name, exact: true })).toBeDisabled();
      expect(screen.getByLabelText('CTGoodJobs Burst size')).toHaveValue(55);
      expect(commandCalls()).toHaveLength(1);
      const saved = payload(); saved.items[0].burst_size = 25; saved.active_detail_task_count = 1;
      state.read = () => response(saved);
      fireEvent.click(checkButton(card));
      await waitFor(() => expect(within(card).getByRole('status')).toHaveTextContent('Saved settings checked. Your edits are retained; save them to apply changes.'));
      expect(burst).toHaveValue(44);
      expect(screen.getByText('1 active manual detail task')).toBeInTheDocument();
      expect(screen.getByLabelText('CTGoodJobs Burst size')).toHaveValue(55);
      expect(commandCalls()).toHaveLength(1); expect(fetch).toHaveBeenCalledTimes(3);
      fireEvent.click(within(card).getByRole('button', { name: 'Discard JobsDB changes', exact: true }));
      expect(burst).toHaveValue(25);
    });
  }

  it('adopts a complete same-source normalized receipt as authoritative', async () => {
    const state = setup(); state.command = () => response({ ...items[0], burst_size: 43, metadata: 'accepted' });
    const { burst, card } = await open(); change(burst, 44);
    fireEvent.click(within(card).getByRole('button', { name: 'Save JobsDB', exact: true }));
    expect(await within(card).findByRole('status')).toHaveTextContent('Settings saved.');
    expect(burst).toHaveValue(43); expect(within(card).getByText('Saved', { exact: true })).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Check saved JobsDB settings' })).not.toBeInTheDocument();
  });

  it('retains and copies known422 diagnostics without requiring reconciliation', async () => {
    const state = setup(); state.command = () => response({ detail: 'Pacing rejected' }, 422, 'pacing-rejection');
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const { burst, card } = await open(); change(burst, 44);
    fireEvent.click(within(card).getByRole('button', { name: 'Save JobsDB', exact: true }));
    const alert = await within(card).findByRole('alert');
    expect(alert).toHaveTextContent('Pacing rejected'); expect(alert).toHaveTextContent('Diagnostic ID: pacing-rejection');
    expect(within(card).getByRole('button', { name: 'Save JobsDB', exact: true })).toBeEnabled();
    expect(within(card).queryByRole('button', { name: 'Check saved JobsDB settings' })).not.toBeInTheDocument();
    fireEvent.click(within(alert).getByRole('button', { name: 'Copy diagnostic ID' }));
    expect(await within(alert).findByRole('status')).toHaveTextContent('Copied');
    expect(writeText).toHaveBeenCalledWith('pacing-rejection'); expect(commandCalls()).toHaveLength(1);
  });

  it.each(['server', 'transport'])('marks %s failures unconfirmed without retrying the command', async kind => {
    const state = setup(); state.command = () => {
      if (kind === 'transport') throw new TypeError('Response lost');
      return response({ detail: 'Save result unavailable' }, 503, 'command-unavailable');
    };
    const { burst, card } = await open(); change(burst, 44);
    fireEvent.click(within(card).getByRole('button', { name: 'Save JobsDB', exact: true }));
    const alert = await within(card).findByRole('alert');
    expect(alert).toHaveTextContent('outcome is unconfirmed'); expect(alert).toHaveTextContent('Diagnostic ID:');
    expect(commandCalls()).toHaveLength(1); expect(checkButton(card)).toBeEnabled(); expect(burst).toHaveValue(44);
  });

  it('retains uncertainty across failed checks and later edits, then confirms a matching baseline', async () => {
    const state = setup(); const { burst, card } = await open(); change(burst, 44);
    fireEvent.click(within(card).getByRole('button', { name: 'Save JobsDB', exact: true }));
    await within(card).findByRole('alert');
    for (const result of [response({ detail: 'Check unavailable' }, 503, 'check-id'), response(null)]) {
      state.read = () => result; fireEvent.click(checkButton(card));
      expect(await within(card).findByRole('alert')).toHaveTextContent('Saved settings remain unconfirmed.');
      expect(burst).toHaveValue(44); expect(checkButton(card)).toBeEnabled();
    }
    let settle; state.read = () => new Promise(resolve => { settle = resolve; });
    fireEvent.click(checkButton(card)); fireEvent.click(checkButton(card));
    expect(within(card).getByRole('status', { name: 'Checking saved JobsDB settings' })).toBeInTheDocument();
    expect(burst).toBeEnabled(); change(burst, 46);
    const saved = payload(); saved.items[0].burst_size = 46;
    await act(async () => settle(response(saved)));
    expect(within(card).getByRole('status')).toHaveTextContent('Your values match the saved settings.');
    expect(burst).toHaveValue(46); expect(within(card).getByText('Saved', { exact: true })).toBeInTheDocument();
    expect(within(card).queryByText(/Diagnostic ID:/)).not.toBeInTheDocument();
    expect(commandCalls()).toHaveLength(1); expect(fetch).toHaveBeenCalledTimes(5);
  });

  it('guards duplicate commands before render and leaves another source usable', async () => {
    const state = setup(); let settle;
    state.command = () => new Promise(resolve => { settle = resolve; });
    const { burst, card } = await open(); change(burst, 44);
    const button = within(card).getByRole('button', { name: 'Save JobsDB', exact: true });
    act(() => { button.click(); button.click(); });
    expect(commandCalls()).toHaveLength(1); expect(burst).toBeDisabled();
    expect(screen.getByLabelText('CTGoodJobs Burst size')).toBeEnabled();
    await act(async () => settle(response({ ...items[0], burst_size: 44 })));
    expect(within(card).getByRole('status')).toHaveTextContent('Settings saved.');
  });

  it('releases the actual command deadline as unconfirmed, then checks without replay', async () => {
    const state = setup();
    state.command = options => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    });
    const { burst, card } = await open(); change(burst, 44); vi.useFakeTimers();
    fireEvent.click(within(card).getByRole('button', { name: 'Save JobsDB', exact: true }));
    const id = commandCalls()[0][1].headers.get('X-Request-ID');
    await act(async () => vi.advanceTimersByTimeAsync(15000));
    expect(within(card).getByRole('alert')).toHaveTextContent('Request timed out after 15000 ms');
    expect(within(card).getByRole('alert')).toHaveTextContent(`Diagnostic ID: ${id}`);
    expect(within(card).getByRole('alert')).toHaveTextContent('outcome is unconfirmed');
    vi.useRealTimers(); fireEvent.click(checkButton(card));
    await waitFor(() => expect(within(card).getByRole('status')).toHaveTextContent('Saved settings checked.'));
    expect(commandCalls()).toHaveLength(1);
  });

  it('aborts a held check on unmount and ignores late results in a replacement form', async () => {
    const state = setup(); const { burst, card, unmount } = await open(); change(burst, 44);
    fireEvent.click(within(card).getByRole('button', { name: 'Save JobsDB', exact: true }));
    await within(card).findByRole('alert');
    let settle, signal; state.read = options => {
      signal = options.signal; return new Promise(resolve => { settle = resolve; });
    };
    fireEvent.click(checkButton(card)); unmount(); expect(signal.aborted).toBe(true);
    state.read = () => response(payload()); const replacement = await open(); change(replacement.burst, 47);
    await act(async () => settle(response(null)));
    expect(replacement.burst).toHaveValue(47); expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('releases the check deadline while keeping the baseline unconfirmed and edits usable', async () => {
    const state = setup(); const { burst, card } = await open(); change(burst, 44);
    fireEvent.click(within(card).getByRole('button', { name: 'Save JobsDB', exact: true }));
    await within(card).findByRole('alert');
    state.read = options => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    });
    vi.useFakeTimers(); fireEvent.click(checkButton(card)); change(burst, 48);
    await act(async () => vi.advanceTimersByTimeAsync(15000));
    expect(within(card).getByRole('alert')).toHaveTextContent('Request timed out after 15000 ms');
    expect(within(card).getByRole('alert')).toHaveTextContent('Saved settings remain unconfirmed.');
    expect(burst).toHaveValue(48); expect(burst).toBeEnabled();
    expect(checkButton(card)).toHaveAttribute('aria-disabled', 'false');
    expect(within(card).getByRole('button', { name: 'Save JobsDB', exact: true })).toBeDisabled();
    expect(commandCalls()).toHaveLength(1);
  });

  it('moves focus from the disappearing check to its source heading only while owned', async () => {
    const state = setup(); const { burst, card } = await open(); change(burst, 44);
    fireEvent.click(within(card).getByRole('button', { name: 'Save JobsDB', exact: true }));
    await within(card).findByRole('alert');
    const check = checkButton(card); check.focus(); fireEvent.click(check);
    await waitFor(() => expect(within(card).getByRole('heading', { name: 'JobsDB', exact: true })).toHaveFocus());
    expect(burst).toHaveValue(44);
    state.command = () => response(null);
    fireEvent.click(within(card).getByRole('button', { name: 'Save JobsDB', exact: true }));
    await within(card).findByRole('alert');
    let settle; state.read = () => new Promise(resolve => { settle = resolve; });
    checkButton(card).focus(); fireEvent.click(checkButton(card)); burst.focus(); change(burst, 49);
    await act(async () => settle(response(payload())));
    expect(burst).toHaveFocus(); expect(burst).toHaveValue(49);
  });
});
