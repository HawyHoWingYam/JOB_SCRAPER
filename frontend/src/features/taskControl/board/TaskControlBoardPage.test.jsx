import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  cancelCrawlJob: vi.fn(),
  dismissFailedRunAttention: vi.fn(),
  getTaskControlBoard: vi.fn(),
  permanentlyDeleteAutomation: vi.fn(),
  resetBrowserProfile: vi.fn(),
  resumeManualTask: vi.fn(),
  reviewAutomationDelete: vi.fn(),
  transitionAutomation: vi.fn(),
}));
vi.mock('./boardApi', () => api);

import TaskControlBoardPage from './TaskControlBoardPage';
import { ApiRequestError } from '../../../api/client';

const action = (name, enabled = true) => ({ action: name, enabled, reasonCode: enabled ? null : 'BLOCKED' });
const automation = {
  id: 'automation-1', lifecycleState: 'active', name: 'Morning listings',
  sourceSite: 'jobsdb', phase: 'listing', mode: 'headless',
  authoredScope: { mode: 'all', classification_ids: [] },
  schedule: { cronExpression: '0 4 * * *', timezone: 'Asia/Hong_Kong', humanSummary: 'Daily at 04:00 · Asia/Hong_Kong', nextRunAt: '2099-07-21T00:00:00Z' },
  latestOutcome: null,
  resolvedScopeSummary: { query_target_count: 25 }, currentRun: null, scopeReviewReason: null,
  actions: [action('edit'), action('run_now'), action('pause'), action('resume', false), action('archive')],
  createdAt: '2026-07-21T00:00:00Z', updatedAt: '2026-07-21T00:00:00Z', lastRunAt: null,
};
const board = {
  selectedSource: 'jobsdb',
  sourceSummaries: [
    { sourceSite: 'jobsdb', state: 'running', attentionCount: 0, activeRunCount: 1, upcomingCount: 1 },
    { sourceSite: 'ctgoodjobs', state: 'attention', attentionCount: 2, activeRunCount: 0, upcomingCount: 0 },
    { sourceSite: 'offertoday', state: 'all_clear', attentionCount: 0, activeRunCount: 0, upcomingCount: 0 },
  ],
  needsAttention: [],
  activeRuns: [{
    run: { id: 'task-1', sourceSite: 'jobsdb', phase: 'listing', mode: 'headless', status: 'running', listingWorkload: { query_target_count: 25, pages_requested: 2, run_page_cap: 25, page_depth: 1 }, detailSnapshot: null },
    issue: null, manualActionGuidance: null, actions: [action('view_task'), action('view_logs'), action('cancel')],
  }],
  upcoming: [automation], archivedAutomations: [], allClear: false, refreshedAt: '2026-07-21T00:00:00Z',
};

describe('TaskControlBoardPage', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.getTaskControlBoard.mockResolvedValue(board);
    api.transitionAutomation.mockResolvedValue({});
    window.location.hash = '#scheduler?source=jobsdb';
  });

  describe('Source tabs', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('moves focus without activating, wraps and leaves a single selected Tab entry', async () => {
      const user = userEvent.setup();
      render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />);
      const jobs = await screen.findByRole('tab', { name: /JobsDB/ });
      const ct = screen.getByRole('tab', { name: /CTgoodjobs/ });
      const offer = screen.getByRole('tab', { name: /OfferToday/ });
      expect(ct).toHaveAttribute('tabindex', '-1');
      act(() => jobs.focus());
      await user.keyboard('{ArrowRight}');
      expect(ct).toHaveFocus();
      expect(jobs).toHaveAttribute('aria-selected', 'true');
      expect(window.location.hash).toBe('#scheduler?source=jobsdb');
      await user.keyboard('{End}{ArrowRight}');
      expect(jobs).toHaveFocus();
      await user.keyboard('{ArrowLeft}');
      expect(offer).toHaveFocus();
      await user.keyboard('{Home}');
      expect(jobs).toHaveFocus();
      await user.keyboard('{ArrowRight}');
      await user.tab();
      expect(screen.getByRole('tabpanel', { name: /JobsDB/ })).toHaveFocus();
      await user.tab({ shift: true });
      expect(jobs).toHaveFocus();
      expect(api.getTaskControlBoard).toHaveBeenCalledTimes(1);
      for (const tab of [jobs, ct, offer]) {
        const panel = document.getElementById(tab.getAttribute('aria-controls'));
        expect(panel).toHaveAttribute('role', 'tabpanel');
        expect(panel).toHaveAttribute('aria-labelledby', tab.id);
        expect(panel.hidden).toBe(tab !== jobs);
      }
    });

    it.each(['success', 'failure'])('preserves the activated Source node/focus through pending and %s', async outcome => {
      let resolve, reject;
      api.getTaskControlBoard.mockResolvedValueOnce(board).mockImplementationOnce(() => new Promise((yes, no) => { resolve = yes; reject = no; }));
      const user = userEvent.setup();
      const view = render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />);
      const ct = await screen.findByRole('tab', { name: /CTgoodjobs/ });
      await user.click(ct);
      expect(window.location.hash).toBe('#scheduler?source=ctgoodjobs');
      view.rerender(<TaskControlBoardPage hash={window.location.hash} />);
      await waitFor(() => expect(api.getTaskControlBoard).toHaveBeenCalledTimes(2));
      expect(ct).toBeInTheDocument();
      expect(ct).toHaveFocus();
      expect(ct).toHaveAttribute('aria-selected', 'true');
      expect(ct).toHaveTextContent('Summary unavailable');
      expect(screen.queryByText('Morning listings')).not.toBeInTheDocument();
      await user.keyboard('{Enter} ');
      expect(api.getTaskControlBoard).toHaveBeenCalledTimes(2);
      await act(async () => {
        if (outcome === 'success') resolve({ ...board, selectedSource: 'ctgoodjobs', activeRuns: [], upcoming: [], allClear: true });
        else reject(new Error('CT read unavailable'));
      });
      expect(ct).toHaveFocus();
      if (outcome === 'failure') {
        expect(screen.getByRole('alert', { name: 'Scheduler read' })).toHaveTextContent('CT read unavailable');
        api.getTaskControlBoard.mockResolvedValue({ ...board, selectedSource: 'ctgoodjobs', activeRuns: [], upcoming: [], allClear: true });
        await user.click(screen.getByRole('button', { name: 'Retry', exact: true }));
        await screen.findByRole('button', { name: 'Refresh schedules' });
      }
      expect(screen.getByRole('tab', { name: /CTgoodjobs/ })).toBe(ct);
      expect(api.transitionAutomation).not.toHaveBeenCalled();
    });

    it('updates stacked orientation without moving focus and preserves native/composition keys', async () => {
      let changed;
      const media = { matches: false, addEventListener: vi.fn((_, fn) => { changed = fn; }), removeEventListener: vi.fn() };
      vi.stubGlobal('matchMedia', vi.fn(() => media));
      const user = userEvent.setup();
      const view = render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />);
      const jobs = await screen.findByRole('tab', { name: /JobsDB/ });
      const ct = screen.getByRole('tab', { name: /CTgoodjobs/ });
      act(() => jobs.focus());
      const native = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
      fireEvent(jobs, native);
      expect(native.defaultPrevented).toBe(false);
      act(() => changed({ matches: true }));
      expect(screen.getByRole('tablist')).toHaveAttribute('aria-orientation', 'vertical');
      expect(jobs).toHaveFocus();
      for (const properties of [{ isComposing: true }, { keyCode: 229 }, { ctrlKey: true }, { altKey: true }, { metaKey: true }, { shiftKey: true }]) {
        const event = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true, ...properties });
        fireEvent(jobs, event);
        expect(event.defaultPrevented).toBe(false);
        expect(jobs).toHaveFocus();
      }
      await user.keyboard('{ArrowDown}');
      expect(ct).toHaveFocus();
      await user.keyboard('{ArrowUp}');
      expect(jobs).toHaveFocus();
      await user.keyboard('{ArrowUp}');
      expect(screen.getByRole('tab', { name: /OfferToday/ })).toHaveFocus();
      await user.keyboard('{Home}{End}');
      expect(screen.getByRole('tab', { name: /OfferToday/ })).toHaveFocus();
      act(() => changed({ matches: false }));
      expect(screen.getByRole('tablist')).toHaveAttribute('aria-orientation', 'horizontal');
      expect(screen.getByRole('tab', { name: /OfferToday/ })).toHaveFocus();
      expect(api.getTaskControlBoard).toHaveBeenCalledTimes(1);
      view.unmount();
      expect(media.removeEventListener).toHaveBeenCalledWith('change', changed);
    });

    it.each(['success', 'failure'])('does not reclaim focus after departure while the new Source settles with %s', async outcome => {
      let resolve, reject;
      api.getTaskControlBoard.mockResolvedValueOnce(board).mockImplementationOnce(() => new Promise((yes, no) => { resolve = yes; reject = no; }));
      const user = userEvent.setup();
      const view = render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />);
      const ct = await screen.findByRole('tab', { name: /CTgoodjobs/ });
      await user.click(ct);
      view.rerender(<TaskControlBoardPage hash={window.location.hash} />);
      await waitFor(() => expect(api.getTaskControlBoard).toHaveBeenCalledTimes(2));
      await user.tab();
      const chosen = document.activeElement;
      expect(chosen).not.toBe(document.body);
      await act(async () => outcome === 'success'
        ? resolve({ ...board, selectedSource: 'ctgoodjobs', activeRuns: [], upcoming: [], allClear: true })
        : reject(new Error('CT unavailable')));
      expect(chosen).toHaveFocus();
      expect(screen.getByRole('tab', { name: /CTgoodjobs/ })).toHaveAttribute('tabindex', '0');
    });
  });

  it.each(['initial', 'refresh'])('diagnostics: copies a %s read ID without rereading and clears it on recovery', async phase => {
    const user = userEvent.setup(), copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    const error = new ApiRequestError('Schedules unavailable.', { status: 503, requestId: 'scheduler-' + phase });
    if (phase === 'initial') api.getTaskControlBoard.mockRejectedValueOnce(error);
    else api.getTaskControlBoard.mockResolvedValueOnce(board).mockRejectedValueOnce(error);
    render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />);
    if (phase === 'refresh') {
      await screen.findByRole('heading', { name: 'Morning listings' });
      await user.click(screen.getByRole('button', { name: 'Refresh schedules' }));
    }
    await screen.findByText(error.requestId);
    const alert = screen.getByRole('alert', { name: 'Scheduler read' });
    expect(alert).toHaveTextContent(error.message);
    if (phase === 'refresh') {
      expect(alert).toHaveTextContent('Refresh failed. Showing the last successful update.');
      expect(screen.getByRole('heading', { name: 'Morning listings' })).toBeInTheDocument();
    }
    const count = api.getTaskControlBoard.mock.calls.length;
    await user.click(within(alert).getByRole('button', { name: 'Copy diagnostic ID' }));
    expect(copy).toHaveBeenCalledWith(error.requestId);
    expect(api.getTaskControlBoard).toHaveBeenCalledTimes(count);
    expect(api.transitionAutomation).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: phase === 'initial' ? 'Retry' : 'Retry refresh' }));
    await screen.findByRole('button', { name: 'Refresh schedules' });
    expect(screen.queryByText(error.requestId)).not.toBeInTheDocument();
    expect(screen.queryByText('Copied')).not.toBeInTheDocument();
  });

  it('diagnostics: GET recovery preserves a coexisting operation diagnostic and copy feedback', async () => {
    const user = userEvent.setup(), copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    api.getTaskControlBoard.mockResolvedValueOnce(board).mockRejectedValueOnce(
      new ApiRequestError('Read unavailable.', { status: 503, requestId: 'scheduler-read' })).mockResolvedValue(board);
    api.transitionAutomation.mockRejectedValueOnce(
      new ApiRequestError('State changed; refresh operations.', { status: 409, requestId: 'scheduler-operation' }));
    render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />);
    await user.click(await screen.findByRole('button', { name: 'Pause' }));
    await screen.findByText('scheduler-operation');
    await user.click(screen.getByRole('button', { name: 'Refresh schedules' }));
    await screen.findByText('scheduler-read');
    const read = screen.getByRole('alert', { name: 'Scheduler read' });
    const operation = screen.getByRole('alert', { name: 'Scheduler operation' });
    await user.click(within(read).getByRole('button', { name: 'Copy diagnostic ID' }));
    await user.click(within(operation).getByRole('button', { name: 'Copy diagnostic ID' }));
    expect(copy.mock.calls.map(([id]) => id)).toEqual(['scheduler-read', 'scheduler-operation']);
    expect(api.getTaskControlBoard).toHaveBeenCalledTimes(2);
    expect(api.transitionAutomation).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Retry refresh' }));
    await screen.findByRole('button', { name: 'Refresh schedules' });
    expect(screen.queryByText('scheduler-read')).not.toBeInTheDocument();
    expect(within(operation).getByText('scheduler-operation')).toBeInTheDocument();
    expect(within(operation).getByText('Copied')).toBeInTheDocument();
    expect(api.transitionAutomation).toHaveBeenCalledTimes(1);
  });

  it('diagnostics: an explicitly replaced operation ID resets previous copy feedback', async () => {
    const user = userEvent.setup(), copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    api.transitionAutomation.mockRejectedValueOnce(new ApiRequestError('First conflict.', { status: 409, requestId: 'operation-first' }))
      .mockRejectedValueOnce(new ApiRequestError('Second conflict.', { status: 409, requestId: 'operation-second' }));
    render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />);
    await user.click(await screen.findByRole('button', { name: 'Pause' }));
    await screen.findByText('operation-first');
    await user.click(screen.getByRole('button', { name: 'Copy diagnostic ID' }));
    await screen.findByText('Copied');
    await user.click(screen.getByRole('button', { name: 'Pause' }));
    await screen.findByText('operation-second');
    expect(screen.queryByText('operation-first')).not.toBeInTheDocument();
    expect(screen.queryByText('Copied')).not.toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Copy diagnostic ID' });
    button.focus(); await user.keyboard('{Enter}');
    expect(copy.mock.calls.map(([id]) => id)).toEqual(['operation-first', 'operation-second']);
    expect(api.transitionAutomation).toHaveBeenCalledTimes(2);
    expect(api.getTaskControlBoard).toHaveBeenCalledTimes(1);
  });

  it('diagnostics: old Source failure cannot replace the current Source diagnostic', async () => {
    let rejectOld;
    const user = userEvent.setup(), copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    api.getTaskControlBoard.mockImplementationOnce(() => new Promise((_, reject) => { rejectOld = reject; }))
      .mockRejectedValueOnce(new ApiRequestError('Current Source unavailable.', { status: 503, requestId: 'current-source' }));
    const view = render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />);
    const signal = api.getTaskControlBoard.mock.calls[0][1].signal;
    view.rerender(<TaskControlBoardPage hash="#scheduler?source=ctgoodjobs" />);
    await screen.findByText('current-source');
    await act(async () => rejectOld(new ApiRequestError('Obsolete Source unavailable.', { status: 503, requestId: 'old-source' })));
    expect(signal.aborted).toBe(true);
    expect(screen.queryByText('old-source')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Copy diagnostic ID' }));
    expect(copy).toHaveBeenCalledWith('current-source');
    expect(api.getTaskControlBoard).toHaveBeenCalledTimes(2);
  });

  it('diagnostics: confirmation copy is inside its dialog and does not repeat archive', async () => {
    const user = userEvent.setup(), copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    api.transitionAutomation.mockRejectedValueOnce(new ApiRequestError('Archive conflict.', { status: 409, requestId: 'archive-dialog' }));
    render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />);
    const opener = await screen.findByRole('button', { name: 'Archive', exact: true });
    await user.click(opener);
    await user.click(screen.getByRole('button', { name: 'Archive Automation' }));
    const dialog = screen.getByRole('dialog');
    await within(dialog).findByText('archive-dialog');
    const button = within(dialog).getByRole('button', { name: 'Copy diagnostic ID' });
    button.focus(); await user.keyboard('{Enter}');
    expect(copy).toHaveBeenCalledWith('archive-dialog');
    expect(dialog).toBeInTheDocument();
    expect(api.transitionAutomation).toHaveBeenCalledTimes(1);
    expect(api.transitionAutomation).toHaveBeenCalledWith('automation-1', 'archive');
    expect(api.getTaskControlBoard).toHaveBeenCalledTimes(1);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('diagnostics: plain read and operation errors invent no diagnostic action', async () => {
    const user = userEvent.setup();
    api.getTaskControlBoard.mockResolvedValueOnce(board).mockRejectedValueOnce(new Error('Plain read error.'));
    api.transitionAutomation.mockRejectedValueOnce(new Error('Plain operation error.'));
    render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />);
    await user.click(await screen.findByRole('button', { name: 'Pause' }));
    await screen.findByText('Plain operation error.');
    await user.click(screen.getByRole('button', { name: 'Refresh schedules' }));
    await screen.findByText('Plain read error.', { exact: false });
    expect(screen.queryByText(/Diagnostic ID:/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy diagnostic ID' })).not.toBeInTheDocument();
  });

  it('does not stack slow cancellation polls and aborts the current request on exit', async () => {
    vi.useFakeTimers();
    const cancellingBoard = { ...board, activeRuns: [{ ...board.activeRuns[0], run: { ...board.activeRuns[0].run, status: 'cancelling' } }] };
    api.getTaskControlBoard.mockResolvedValue(cancellingBoard);
    let view;
    try {
      await act(async () => { view = render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />); });
      const initialCalls = api.getTaskControlBoard.mock.calls.length;
      let resolvePoll;
      api.getTaskControlBoard.mockImplementation(() => new Promise((resolve) => { resolvePoll = resolve; }));
      await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
      expect(api.getTaskControlBoard).toHaveBeenCalledTimes(initialCalls + 1);
      await act(async () => { resolvePoll(cancellingBoard); });
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      expect(api.getTaskControlBoard).toHaveBeenCalledTimes(initialCalls + 2);
      const signal = api.getTaskControlBoard.mock.calls.at(-1)[1].signal;
      view.unmount();
      expect(signal.aborted).toBe(true);
    } finally {
      view?.unmount();
      vi.useRealTimers();
    }
  });

  it('renders backend-owned sections/source state and preserves Automation order in a semantic list', async () => {
    api.getTaskControlBoard.mockResolvedValue({ ...board, activeRuns: [{
      ...board.activeRuns[0],
      issue: { issueClass: 'infrastructure_failure', code: null, summary: 'Retained executor diagnostic.' },
    }] });
    render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />);
    expect(await screen.findByRole('heading', { name: 'Active runs' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Upcoming Automation operations' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Morning listings' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open CTgoodjobs (2)' })).toBeInTheDocument();
    expect(api.getTaskControlBoard).toHaveBeenCalledWith('jobsdb', expect.any(Object));
    expect(screen.getByText('Execution issue: Retained executor diagnostic.')).toBeInTheDocument();
  });

  it('applies lifecycle actions to the current row and refetches', async () => {
    const user = userEvent.setup();
    render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />);
    await user.click(await screen.findByRole('button', { name: 'Pause' }));
    await waitFor(() => expect(api.transitionAutomation).toHaveBeenCalledWith('automation-1', 'pause'));
    await waitFor(() => expect(api.getTaskControlBoard.mock.calls.length).toBeGreaterThan(1));
  });

  it('queues one post-action refresh behind a slow poll', async () => {
    const interval = vi.spyOn(window, 'setInterval');
    const user = userEvent.setup();
    let resolvePoll;
    api.getTaskControlBoard.mockResolvedValueOnce(board)
      .mockImplementationOnce(() => new Promise((resolve) => { resolvePoll = resolve; }))
      .mockResolvedValue({ ...board, activeRuns: [] });
    render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />);
    await screen.findByRole('heading', { name: 'Active runs' });
    act(() => { interval.mock.calls[0][0](); });
    await user.click(screen.getByRole('button', { name: 'Pause' }));
    await waitFor(() => expect(api.transitionAutomation).toHaveBeenCalledWith('automation-1', 'pause'));
    expect(api.getTaskControlBoard).toHaveBeenCalledTimes(2);
    await act(async () => { resolvePoll(board); });
    await waitFor(() => expect(api.getTaskControlBoard).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Active runs' })).not.toBeInTheDocument());
    interval.mockRestore();
  });

  it('renders repeated action descriptors without duplicate React keys', async () => {
    api.getTaskControlBoard.mockResolvedValue({
      ...board,
      activeRuns: [{
        ...board.activeRuns[0],
        actions: [action('view_task'), action('view_task')],
      }],
    });
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />);

    await screen.findByRole('heading', { name: 'Active runs' });
    expect(consoleError).not.toHaveBeenCalledWith(
      expect.stringContaining('Encountered two children with the same key'),
    );
    consoleError.mockRestore();
  });

  it('routes safe profile reset actions to the crawl-task recovery endpoint', async () => {
    const user = userEvent.setup();
    api.getTaskControlBoard.mockResolvedValue({
      ...board,
      activeRuns: [{
        ...board.activeRuns[0],
        actions: [action('reset_browser_profile')],
      }],
    });
    api.resetBrowserProfile.mockResolvedValue({ status: 'reset' });

    render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />);
    await user.click(await screen.findByRole('button', { name: 'Reset browser profile' }));

    await waitFor(() => expect(api.resetBrowserProfile).toHaveBeenCalledWith('task-1'));
    await waitFor(() => expect(api.getTaskControlBoard.mock.calls.length).toBeGreaterThan(1));
  });

  it('dismisses only the displayed failed event immediately and refetches', async () => {
    const user = userEvent.setup();
    api.getTaskControlBoard.mockResolvedValue({
      ...board,
      needsAttention: [{
        id: 'run:failed-task:failed_run', kind: 'failed_run', priority: 40,
        sourceSite: 'jobsdb', code: 'RUN_FAILED', title: 'Run failed', summary: 'Old failure',
        entityKind: 'run', entityId: 'failed-task', failureEventSequence: 7,
        primaryAction: action('view_task'),
        secondaryActions: [action('view_task'), action('view_logs'), action('dismiss_failed_run')],
      }],
    });
    api.dismissFailedRunAttention.mockResolvedValue({ replayed: false });

    render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />);
    await screen.findByRole('button', { name: 'Dismiss' });
    const failureCard = within(screen.getByRole('button', { name: 'Dismiss' }).closest('article'));
    expect(failureCard.getAllByRole('button', { name: 'View task', exact: true })).toHaveLength(1);
    expect(failureCard.getByRole('button', { name: 'View logs' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Dismiss' }));

    await waitFor(() => expect(api.dismissFailedRunAttention).toHaveBeenCalledWith('failed-task', 7));
    await waitFor(() => expect(api.getTaskControlBoard.mock.calls.length).toBeGreaterThan(1));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps a failed-run dismissal error visible', async () => {
    const user = userEvent.setup();
    api.getTaskControlBoard.mockResolvedValue({
      ...board,
      needsAttention: [{
        id: 'run:failed-task:failed_run', kind: 'failed_run', priority: 40,
        sourceSite: 'jobsdb', code: 'RUN_FAILED', title: 'Run failed', summary: 'Old failure',
        entityKind: 'run', entityId: 'failed-task', failureEventSequence: 7,
        primaryAction: action('view_task'),
        secondaryActions: [action('dismiss_failed_run')],
      }],
    });
    api.dismissFailedRunAttention.mockRejectedValue(new Error('Dismiss was stale'));

    render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />);
    await user.click(await screen.findByRole('button', { name: 'Dismiss' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Dismiss was stale');
  });
  it('opens editing at configuration and exposes disabled reasons without hover', async () => {
    const user = userEvent.setup();
    render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />);
    const resume = await screen.findByRole('button', { name: 'Resume', exact: true });
    expect(resume).toBeDisabled();
    expect(resume).toHaveAccessibleDescription(/Unavailable in the current state/);
    await user.click(screen.getByRole('button', { name: 'Edit', exact: true }));
    expect(window.location.hash).toContain('source=jobsdb');
    expect(window.location.hash).toContain('step=execution');
  });

  it('keeps prior board data visible when a post-action refresh fails and allows retry', async () => {
    api.getTaskControlBoard.mockResolvedValueOnce(board).mockRejectedValueOnce(new Error('Board offline')).mockResolvedValue(board);
    const user = userEvent.setup();
    render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />);
    await user.click(await screen.findByRole('button', { name: 'Pause' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Showing the last successful update');
    expect(screen.getByRole('heading', { name: 'Morning listings' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry refresh' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('confirms cancellation and reports only the request acknowledgement', async () => {
    api.cancelCrawlJob.mockResolvedValue({ status: 'cancellation_requested' });
    const user = userEvent.setup();
    render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />);
    await user.click(await screen.findByRole('button', { name: 'Cancel', exact: true }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(api.cancelCrawlJob).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Request cancellation' }));
    expect(api.cancelCrawlJob).toHaveBeenCalledWith('task-1');
    expect(await screen.findByText('Cancellation requested; waiting for acknowledgement.')).toBeInTheDocument();
  });

  it('retains the initial retry button and focus through loading, failure and success', async () => {
    let resolveRead;
    api.getTaskControlBoard.mockRejectedValueOnce(new Error('Initial Board offline'))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveRead = resolve; }));
    const user = userEvent.setup();
    render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />);
    const retry = await screen.findByRole('button', { name: 'Retry', exact: true });
    await user.click(retry);
    expect(retry).toBeInTheDocument();
    expect(retry).toHaveFocus();
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    expect(retry).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('status', { name: 'Loading schedules and runs…' })).toBeInTheDocument();
    await act(async () => { resolveRead(board); });
    expect(screen.getByRole('button', { name: 'Refresh schedules' })).toBe(retry);
    expect(retry).toHaveFocus();
    expect(screen.getByRole('heading', { name: 'Morning listings' })).toBeInTheDocument();
  });

  it('keeps retained refresh recovery mounted and prevents synchronous duplicate GETs', async () => {
    let resolveRead;
    api.getTaskControlBoard.mockResolvedValueOnce(board)
      .mockRejectedValueOnce(new Error('Board offline'))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveRead = resolve; }));
    const user = userEvent.setup();
    render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />);
    await user.click(await screen.findByRole('button', { name: 'Refresh schedules' }));
    const retry = await screen.findByRole('button', { name: 'Retry refresh' });
    retry.focus();
    act(() => { retry.click(); retry.click(); });
    expect(api.getTaskControlBoard).toHaveBeenCalledTimes(3);
    expect(retry).toHaveFocus();
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    expect(retry).not.toBeDisabled();
    expect(screen.getByRole('status', { name: 'Refreshing schedules and runs. Previous operations remain visible.' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Morning listings' })).toBeInTheDocument();
    expect(screen.getByText(/Updated/)).toBeInTheDocument();
    await user.keyboard('{Enter} ');
    expect(api.getTaskControlBoard).toHaveBeenCalledTimes(3);
    await act(async () => { resolveRead(board); });
    expect(api.getTaskControlBoard).toHaveBeenCalledTimes(3);
    expect(screen.getByRole('button', { name: 'Refresh schedules' })).toBe(retry);
    expect(retry).toHaveFocus();
  });

  it.each(['success', 'failure'])('respects deliberate Tab while a retained retry settles with %s', async (outcome) => {
    let resolveRead, rejectRead;
    api.getTaskControlBoard.mockResolvedValueOnce(board)
      .mockRejectedValueOnce(new Error('Board offline'))
      .mockImplementationOnce(() => new Promise((resolve, reject) => { resolveRead = resolve; rejectRead = reject; }));
    const user = userEvent.setup();
    render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />);
    await user.click(await screen.findByRole('button', { name: 'Refresh schedules' }));
    const retry = await screen.findByRole('button', { name: 'Retry refresh' });
    await user.click(retry);
    await user.tab();
    const chosen = document.activeElement;
    expect(chosen).not.toBe(retry);
    expect(chosen).not.toBe(document.body);
    await act(async () => {
      if (outcome === 'success') resolveRead(board);
      else rejectRead(new Error('Still offline'));
    });
    expect(chosen).toHaveFocus();
    expect(screen.getByRole('button', { name: outcome === 'success' ? 'Refresh schedules' : 'Retry refresh' })).toBe(retry);
    if (outcome === 'failure') expect(screen.getByRole('alert')).toHaveTextContent('Still offline');
  });

  it('aborts an old-source read and ignores its finally while the new source is pending', async () => {
    let resolveOld, resolveNew;
    api.getTaskControlBoard.mockResolvedValueOnce(board)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveNew = resolve; }));
    const user = userEvent.setup();
    const view = render(<TaskControlBoardPage hash="#scheduler?source=jobsdb" />);
    await user.click(await screen.findByRole('button', { name: 'Refresh schedules' }));
    const oldSignal = api.getTaskControlBoard.mock.calls.at(-1)[1].signal;
    view.rerender(<TaskControlBoardPage hash="#scheduler?source=ctgoodjobs" />);
    await waitFor(() => expect(api.getTaskControlBoard).toHaveBeenCalledTimes(3));
    expect(oldSignal.aborted).toBe(true);
    await act(async () => { resolveOld(board); });
    const pending = screen.getByRole('button', { name: 'Loading schedules…' });
    expect(pending).toHaveAttribute('aria-busy', 'true');
    await user.click(pending);
    expect(api.getTaskControlBoard).toHaveBeenCalledTimes(3);
    await act(async () => { resolveNew({ ...board, selectedSource: 'ctgoodjobs', upcoming: [], activeRuns: [], allClear: true }); });
    expect(screen.getByRole('heading', { name: 'All clear' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Morning listings' })).not.toBeInTheDocument();
  });

});
