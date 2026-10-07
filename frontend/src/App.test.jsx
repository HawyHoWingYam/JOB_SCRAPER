import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from './App';

vi.mock('./components/Dashboard', () => ({ default: () => <h2>Dashboard view</h2> }));
vi.mock('./components/JobBrowser', () => ({ default: ({ routeHash }) => <h2>Jobs view {routeHash}</h2> }));

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '#add-job');
  globalThis.fetch = vi.fn(() => Promise.resolve({ ok: true, json: async () => ({ employment_types: [], items: [] }) }));
});
afterEach(() => vi.restoreAllMocks());

it('keeps the draft and accepted URL on refused Sidebar/hash navigation and asks only once on acceptance', async () => {
  const user = userEvent.setup();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  render(<App />);
  const title = await screen.findByLabelText('Job Title *');
  await user.type(title, 'Do not lose');
  await user.click(screen.getByRole('button', { name: 'Dashboard', exact: true }));
  expect(title).toHaveValue('Do not lose');
  expect(window.location.hash).toBe('#add-job');
  expect(confirm).toHaveBeenCalledOnce();
  await act(async () => {
    window.history.replaceState(null, '', '#jobs?source_site=manual');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  expect(title).toHaveValue('Do not lose');
  expect(window.location.hash).toBe('#add-job');
  expect(screen.queryByText(/^Jobs view/)).not.toBeInTheDocument();
  confirm.mockReturnValue(true);
  await user.click(screen.getByRole('button', { name: 'Dashboard', exact: true }));
  await screen.findByRole('heading', { name: 'Dashboard view' });
  await waitFor(() => expect(window.location.hash).toBe('#dashboard'));
  expect(confirm).toHaveBeenCalledTimes(3);
  await user.click(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('button', { name: 'Add Job', exact: true }));
  expect(await screen.findByLabelText('Job Title *')).toHaveValue('');
  await user.type(screen.getByLabelText('Job Title *'), 'Hash draft');
  await act(async () => {
    window.history.replaceState(null, '', '#jobs?source_site=manual');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  expect(await screen.findByText('Jobs view #jobs?source_site=manual')).toBeInTheDocument();
  expect(confirm).toHaveBeenCalledTimes(4);
  expect(globalThis.fetch.mock.calls.every(([, init]) => !init?.method)).toBe(true);
});

it('does not prompt for same-view selection, untouched or reverted input', async () => {
  const user = userEvent.setup();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  render(<App />);
  await user.type(await screen.findByLabelText('Job Title *'), 'Draft');
  await user.click(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('button', { name: 'Add Job', exact: true }));
  expect(confirm).not.toHaveBeenCalled();
  await user.clear(screen.getByLabelText('Job Title *'));
  await user.click(screen.getByRole('button', { name: 'Dashboard', exact: true }));
  await screen.findByRole('heading', { name: 'Dashboard view' });
  expect(confirm).not.toHaveBeenCalled();
});

it('offers main content before repeated navigation and continues into the actual form', async () => {
  const user = userEvent.setup();
  render(<App />);
  const title = await screen.findByLabelText('Job Title *');
  const skip = screen.getByRole('link', { name: 'Skip to main content' });
  expect(skip).toHaveAttribute('href', '#main-content');
  await user.tab();
  expect(skip).toHaveFocus();
  const hash = window.location.hash;
  const historyLength = window.history.length;
  await user.keyboard('{Enter}');
  expect(screen.getByRole('main')).toHaveFocus();
  expect(window.location.hash).toBe(hash);
  expect(window.history.length).toBe(historyLength);
  await user.tab();
  expect(title).toHaveFocus();
});

it('retains a dirty Manual draft and its exit guard while skipping within the view', async () => {
  const user = userEvent.setup();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  render(<App />);
  const title = await screen.findByLabelText('Job Title *');
  await user.type(title, '中文 retained unsent draft');
  const before = globalThis.fetch.mock.calls.length;
  const main = screen.getByRole('main');
  main.scrollTop = 400;
  await user.click(screen.getByRole('link', { name: 'Skip to main content' }));
  expect(main).toHaveFocus();
  expect(main.scrollTop).toBe(0);
  expect(title).toHaveValue('中文 retained unsent draft');
  expect(window.location.hash).toBe('#add-job');
  expect(confirm).not.toHaveBeenCalled();
  expect(globalThis.fetch.mock.calls).toHaveLength(before);
  await user.click(screen.getByRole('button', { name: 'Dashboard', exact: true }));
  expect(confirm).toHaveBeenCalledOnce();
  expect(title).toHaveValue('中文 retained unsent draft');
  expect(window.location.hash).toBe('#add-job');
});

it('targets the stable current main after navigation without changing the accepted route', async () => {
  const user = userEvent.setup();
  window.history.replaceState(null, '', '#jobs?source_site=manual');
  render(<App />);
  await screen.findByText('Jobs view #jobs?source_site=manual');
  const main = screen.getByRole('main');
  await user.click(screen.getByRole('link', { name: 'Skip to main content' }));
  expect(main).toHaveFocus();
  expect(window.location.hash).toBe('#jobs?source_site=manual');
  await user.click(screen.getByRole('button', { name: 'Dashboard', exact: true }));
  await screen.findByRole('heading', { name: 'Dashboard view' });
  await user.click(screen.getByRole('link', { name: 'Skip to main content' }));
  expect(screen.getByRole('main')).toBe(main);
  expect(main).toHaveFocus();
  expect(window.location.hash).toBe('#dashboard');
});
