import { StrictMode } from 'react';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import RequestDiagnostic from './RequestDiagnostic';

let originalClipboard;
beforeEach(() => {
  originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  cleanup();
  if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
  else delete navigator.clipboard;
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});
const clipboard = value => Object.defineProperty(navigator, 'clipboard', { configurable: true, value });
const button = () => screen.getByRole('button', { name: 'Copy diagnostic ID', exact: true });
const status = id => screen.getByRole('status', { name: `Diagnostic ID copy ${id}`, exact: true });

it('renders no absent diagnostic without touching a throwing Clipboard getter', () => {
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  let reads = 0;
  try {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, get() { reads += 1; throw Error('Private getter'); } });
    const view = render(<RequestDiagnostic />);
    expect(view.container).toBeEmptyDOMElement(); expect(reads).toBe(0);
  } finally {
    if (descriptor) Object.defineProperty(navigator, 'clipboard', descriptor);
    else delete navigator.clipboard;
  }
});

it.each(['missing', 'method', 'noncallable', 'getter', 'method getter'])('renders a readable ID safely with %s Clipboard capability', kind => {
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  try {
    if (kind === 'getter') Object.defineProperty(navigator, 'clipboard', { configurable: true, get() { throw Error('Private getter'); } });
    else clipboard(kind === 'missing' ? undefined : kind === 'method' ? {}
      : kind === 'noncallable' ? { writeText: 1 } : { get writeText() { throw Error('Private method getter'); } });
    expect(() => render(<RequestDiagnostic requestId="readable-diagnostic" />)).not.toThrow();
    expect(screen.getByText('readable-diagnostic')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Copy diagnostic ID' })).not.toBeInTheDocument();
    expect(screen.queryByText('Copied')).not.toBeInTheDocument(); expect(fetch).not.toHaveBeenCalled();
  } finally {
    if (descriptor) Object.defineProperty(navigator, 'clipboard', descriptor);
    else delete navigator.clipboard;
  }
});

it('acknowledges the exact ID only after a receiver-bound write succeeds', async () => {
  const user = userEvent.setup();
  const supported = { writeText: vi.fn(function (id) {
    expect(this).toBe(supported); expect(id).toBe('opaque/diagnostic+ID'); return Promise.resolve();
  }) };
  clipboard(supported); render(<RequestDiagnostic requestId="opaque/diagnostic+ID" />);
  await user.click(button());
  expect(status('opaque/diagnostic+ID')).toHaveTextContent('Copied');
  expect(button()).toHaveFocus(); expect(supported.writeText).toHaveBeenCalledOnce();
  expect(fetch).not.toHaveBeenCalled();
});

it('excludes pending mouse, keyboard and direct duplicates while respecting later focus', async () => {
  const user = userEvent.setup(); let release;
  const writeText = vi.fn(() => new Promise(resolve => { release = resolve; }));
  clipboard({ writeText });
  render(<><RequestDiagnostic requestId="pending-ID" /><button>Later intentional focus</button></>);
  const copy = button(); copy.focus(); act(() => { copy.click(); copy.click(); });
  expect(writeText).toHaveBeenCalledOnce(); expect(copy).not.toBeDisabled();
  expect(copy).toHaveAttribute('aria-busy', 'true'); expect(copy).toHaveAttribute('aria-disabled', 'true');
  expect(copy).toHaveFocus(); expect(status('pending-ID')).toHaveTextContent('Copying');
  await user.keyboard('{Enter} '); expect(writeText).toHaveBeenCalledOnce();
  const later = screen.getByRole('button', { name: 'Later intentional focus' }); later.focus();
  await act(async () => { release(); });
  expect(later).toHaveFocus(); expect(status('pending-ID')).toHaveTextContent('Copied');
  expect(copy).toHaveAttribute('aria-busy', 'false'); expect(fetch).not.toHaveBeenCalled();
});

it('keeps rejected copying readable and permits an explicit retry without requests', async () => {
  const user = userEvent.setup();
  const writeText = vi.fn().mockRejectedValueOnce(Error('Private denial')).mockResolvedValueOnce();
  clipboard({ writeText }); render(<RequestDiagnostic requestId="retry-ID" />);
  await user.click(button());
  expect(status('retry-ID')).toHaveTextContent('Copy unavailable');
  expect(status('retry-ID')).toHaveTextContent('Select and copy the diagnostic ID shown above.');
  expect(status('retry-ID')).not.toHaveTextContent('Private');
  expect(status('retry-ID')).toHaveAttribute('data-copy-state', 'failed');
  await user.click(button()); expect(status('retry-ID')).toHaveTextContent('Copied');
  expect(writeText).toHaveBeenCalledTimes(2); expect(fetch).not.toHaveBeenCalled();
});

it.each(['resolve', 'reject'])('ignores old %s feedback without releasing a new identity pending write', async outcome => {
  const user = userEvent.setup(); const flights = [];
  const writeText = vi.fn(() => new Promise((resolve, reject) => { flights.push({ resolve, reject }); }));
  clipboard({ writeText });
  const view = render(<RequestDiagnostic requestId="old-ID" />);
  await user.click(button());
  view.rerender(<RequestDiagnostic requestId="new-ID" />);
  expect(screen.queryByRole('status')).not.toBeInTheDocument(); await user.click(button());
  const current = button();
  await act(async () => { if (outcome === 'resolve') flights[0].resolve(); else flights[0].reject(Error('Private old denial')); });
  expect(status('new-ID')).toHaveTextContent('Copying'); expect(current).toHaveAttribute('aria-busy', 'true');
  expect(current).toHaveFocus(); expect(screen.queryByText('Copied')).not.toBeInTheDocument();
  await act(async () => { flights[1].resolve(); });
  expect(status('new-ID')).toHaveTextContent('Copied'); expect(writeText.mock.calls.map(([id]) => id)).toEqual(['old-ID', 'new-ID']);
});

it('resets completed copy feedback when an unkeyed caller replaces its ID', async () => {
  const user = userEvent.setup(); clipboard({ writeText: vi.fn().mockResolvedValue() });
  const view = render(<RequestDiagnostic requestId="first-ID" />);
  await user.click(button()); expect(await screen.findByText('Copied')).toBeVisible();
  view.rerender(<RequestDiagnostic requestId="second-ID" />);
  expect(screen.queryByText('Copied')).not.toBeInTheDocument(); expect(screen.getByText('second-ID')).toBeVisible();
  view.rerender(<RequestDiagnostic requestId={null} />); expect(view.container).toBeEmptyDOMElement();
});

it('keeps two diagnostic owners independent', async () => {
  const user = userEvent.setup(); clipboard({ writeText: vi.fn().mockResolvedValue() });
  render(<><section aria-label="First diagnostic"><RequestDiagnostic requestId="one" /></section>
    <section aria-label="Second diagnostic"><RequestDiagnostic requestId="two" /></section></>);
  const first = screen.getByRole('region', { name: 'First diagnostic' });
  await user.click(within(first).getByRole('button', { name: 'Copy diagnostic ID' }));
  expect(status('one')).toHaveTextContent('Copied');
  expect(within(screen.getByRole('region', { name: 'Second diagnostic' })).queryByRole('status')).not.toBeInTheDocument();
});

it('suppresses a removed StrictMode owner when the same ID remounts', async () => {
  const user = userEvent.setup(); let release;
  clipboard({ writeText: vi.fn(() => new Promise(resolve => { release = resolve; })) });
  const view = render(<StrictMode><RequestDiagnostic requestId="same-ID" /></StrictMode>);
  await user.click(button()); view.unmount();
  render(<StrictMode><RequestDiagnostic requestId="same-ID" /></StrictMode>);
  await act(async () => { release(); });
  expect(screen.queryByRole('status')).not.toBeInTheDocument(); expect(button()).toHaveAttribute('aria-busy', 'false');
});
