import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiFetchJson } from '../../api/client';
import AIEnrichmentHistory from './AIEnrichmentHistory';

vi.mock('../../api/client', () => ({ apiFetchJson: vi.fn() }));
const run = { id: 'paged-run', status: 'completed_with_failures', total_items: 120,
  failed_items: 120, completed_items: 0, cancelled_items: 0, excluded_items: 0,
  created_at: '2026-10-09T00:00:00Z' };
const props = { revision: 0, busy: false, hasActiveRun: false, onRetry: vi.fn(), onStop: vi.fn() };
function pageResult(url, total = 120) {
  const page = Number(new URL(url, 'http://test').searchParams.get('page'));
  const start = (page - 1) * 50;
  return { page, page_size: 50, total, total_pages: Math.ceil(total / 50),
    items: Array.from({ length: Math.max(0, Math.min(50, total - start)) }, (_, index) => ({
      id: `item-${start + index}`, run_id: run.id, job_id: `job-${start + index}`, status: 'failed', attempt_count: 2,
    })) };
}
function read(url) {
  return url.includes('/items') ? pageResult(url) : url.includes('?limit=') ? { runs: [run] } : run;
}
beforeEach(() => {
  window.history.replaceState(null, '', '#ai?run=paged-run');
  apiFetchJson.mockImplementation(async url => read(url));
});
afterEach(() => { cleanup(); vi.clearAllMocks(); window.history.replaceState(null, '', '#ai'); });

it('requests bounded pages and keeps their server total, without other reads on page change', async () => {
  render(<AIEnrichmentHistory {...props} />);
  expect(await screen.findByText('Job job-0')).toBeInTheDocument();
  expect(apiFetchJson).toHaveBeenCalledWith('/api/ai/runs/paged-run/items?page=1&page_size=50&status=failed', expect.anything());
  expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
  const nonItemReads = apiFetchJson.mock.calls.filter(([url]) => !url.includes('/items')).length;
  await userEvent.click(screen.getByRole('button', { name: 'Next items' }));
  expect(await screen.findByText('Job job-50')).toBeInTheDocument();
  expect(screen.queryByText('Job job-0')).not.toBeInTheDocument();
  expect(screen.getByText('Page 2 of 3')).toBeInTheDocument();
  expect(apiFetchJson.mock.calls.filter(([url]) => !url.includes('/items'))).toHaveLength(nonItemReads);
});

it('keeps accepted page during a failed next-page request and retries only that requested page', async () => {
  let rejectPage;
  apiFetchJson.mockImplementation(url => url.includes('page=2')
    ? new Promise((_, reject) => { rejectPage = reject; }) : Promise.resolve(read(url)));
  render(<AIEnrichmentHistory {...props} />);
  await screen.findByText('Job job-0');
  await userEvent.click(screen.getByRole('button', { name: 'Next items' }));
  expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
  expect(screen.getByText('Job job-0')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Next items' })).toBeDisabled();
  await act(async () => rejectPage(Object.assign(new Error('Page delivery unavailable'), { requestId: 'page-diagnostic' })));
  expect(await screen.findByText('page-diagnostic')).toBeInTheDocument();
  const nonItemReads = apiFetchJson.mock.calls.filter(([url]) => !url.includes('/items')).length;
  apiFetchJson.mockImplementation(async url => read(url));
  await userEvent.click(screen.getByRole('button', { name: 'Retry run items' }));
  await screen.findByText('Job job-50');
  expect(screen.queryByText('page-diagnostic')).not.toBeInTheDocument();
  expect(apiFetchJson.mock.calls.at(-1)[0]).toContain('page=2&page_size=50');
  expect(apiFetchJson.mock.calls.filter(([url]) => !url.includes('/items'))).toHaveLength(nonItemReads);
  expect(props.onRetry).not.toHaveBeenCalled(); expect(props.onStop).not.toHaveBeenCalled();
});

it('recovers a shrinking page before accepting zero or new first-page rows', async () => {
  let total = 120;
  apiFetchJson.mockImplementation(async url => url.includes('/items') ? pageResult(url, total) : read(url));
  const view = render(<AIEnrichmentHistory {...props} />);
  await userEvent.click(await screen.findByRole('button', { name: 'Next items' }));
  await screen.findByText('Job job-50');
  total = 3;
  view.rerender(<AIEnrichmentHistory {...props} revision={1} />);
  await screen.findByText('Job job-0');
  expect(screen.getByText('Job job-2')).toBeInTheDocument();
  expect(apiFetchJson.mock.calls.at(-1)[0]).toContain('page=1&page_size=50');
  total = 0;
  view.rerender(<AIEnrichmentHistory {...props} revision={2} />);
  expect(await screen.findByText('No items match this outcome.')).toBeInTheDocument();
});

it.each([
  { items: [] },
  { ...pageResult('/items?page=1'), total: null },
  { ...pageResult('/items?page=1'), page: 2 },
  { ...pageResult('/items?page=1'), total_pages: 9 },
])('treats malformed pagination metadata as unavailable rather than zero', async payload => {
  apiFetchJson.mockImplementation(async url => url.includes('/items') ? payload : read(url));
  render(<AIEnrichmentHistory {...props} />);
  expect(await screen.findByRole('button', { name: 'Retry run items' })).toBeInTheDocument();
  expect(screen.queryByText('No items match this outcome.')).not.toBeInTheDocument();
});

it('isolates an obsolete pending page when the outcome changes', async () => {
  let finish;
  apiFetchJson.mockImplementation(url => url.includes('page=2')
    ? new Promise(resolve => { finish = resolve; }) : Promise.resolve(read(url)));
  render(<AIEnrichmentHistory {...props} />);
  await userEvent.click(await screen.findByRole('button', { name: 'Next items' }));
  const pending = apiFetchJson.mock.calls.find(([url]) => url.includes('page=2'));
  await userEvent.selectOptions(screen.getByLabelText('Item outcome'), 'excluded');
  await waitFor(() => expect(pending[1].signal.aborted).toBe(true));
  await act(async () => finish(pageResult('/items?page=2')));
  expect(screen.queryByText('Job job-50')).not.toBeInTheDocument();
  expect(apiFetchJson.mock.calls.at(-1)[0]).toContain('page=1&page_size=50&status=excluded');
});
