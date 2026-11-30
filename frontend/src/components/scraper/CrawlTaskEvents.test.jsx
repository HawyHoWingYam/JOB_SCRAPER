/** @vitest-environment jsdom */

import React, { Component } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { apiFetchJson } from '../../api/client';
import CrawlTaskEvents from './CrawlTaskEvents';

vi.mock('../../api/client', () => ({ apiFetchJson: vi.fn() }));

const taskId = '00000000-0000-0000-0000-00000000000c';
const event = {
  id: 7, crawl_job_id: taskId, sequence_no: 7, event_type: 'crawl_failed',
  payload: { reason: 'Original recorded evidence' }, emitted_by: null,
  created_at: '2026-10-10T00:00:00Z',
};
const snapshot = { events: [event], total: 12 };
const invalidMessage = /audit events.*invalid response/i;

class RenderBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <p role="alert" aria-label="Render failure">Render failed</p> : this.props.children;
  }
}

function mount(props = {}) {
  const caught = vi.fn();
  const view = render(<RenderBoundary><CrawlTaskEvents taskId={taskId} onBack={vi.fn()} {...props} /></RenderBoundary>, { onCaughtError: caught });
  return { ...view, caught };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

beforeEach(() => apiFetchJson.mockReset());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('Crawl audit response acceptance', () => {
  it('rejects a null initial response and recovers by the same GET to a real empty snapshot', async () => {
    apiFetchJson.mockResolvedValueOnce(null).mockResolvedValueOnce({ events: [], total: 0 });
    const { caught } = mount();
    expect(await screen.findByRole('alert', { name: 'Task audit events read' })).toHaveTextContent(invalidMessage);
    expect(screen.queryByText(/No audit events/)).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByText(/Request ID/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry events' }));
    expect(await screen.findByText('No audit events have been recorded for this task.')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Showing 0 of 0');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(caught).not.toHaveBeenCalled();
    expect(apiFetchJson).toHaveBeenCalledTimes(2);
    for (const [url, options] of apiFetchJson.mock.calls) {
      expect(String(url)).toMatch(new RegExp(`/crawl-jobs/${taskId}/events\\?limit=100$`));
      expect(options.signal).toBeInstanceOf(AbortSignal);
      expect(options.method).toBeUndefined();
    }
  });

  it('retains the complete accepted snapshot through a null refresh and replaces it only after a successful retry', async () => {
    const pending = deferred();
    apiFetchJson.mockResolvedValueOnce(snapshot).mockResolvedValueOnce(null).mockReturnValueOnce(pending.promise);
    const { caught } = mount();
    expect(await screen.findByText('crawl failed')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh events' }));
    const alert = await screen.findByRole('alert', { name: 'Task audit events read' });
    expect(alert).toHaveTextContent('previously loaded events remain visible');
    expect(alert).toHaveTextContent(invalidMessage);
    expect(screen.getByRole('status')).toHaveTextContent('Showing 1 of 12');
    expect(screen.getByText(/Original recorded evidence/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry events' }));
    expect(screen.getByRole('button', { name: 'Loading events…' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('crawl failed')).toBeInTheDocument();
    await act(async () => pending.resolve({ events: [{ ...event, id: 8, event_type: 'future_event', payload: { next: 'New evidence' }, emitted_by: 'operator' }], total: 13 }));
    expect(await screen.findByText('future event')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Showing 1 of 13');
    expect(screen.queryByText('crawl failed')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(caught).not.toHaveBeenCalled();
    expect(apiFetchJson).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['missing list', {}], ['non-array list', { events: {}, total: 1 }],
    ['invalid count', { events: [], total: '1' }],
    ['null row', { events: [null], total: 1 }],
    ['duplicate event ID', { events: [event, { ...event, sequence_no: 8 }], total: 2 }],
    ['duplicate event sequence', { events: [event, { ...event, id: 8 }], total: 2 }],
    ['invalid event type', { events: [{ ...event, event_type: {} }], total: 1 }],
    ['invalid sequence', { events: [{ ...event, sequence_no: {} }], total: 1 }],
    ['invalid emitter', { events: [{ ...event, emitted_by: {} }], total: 1 }],
    ['mixed complete and invalid rows', { events: [{ ...event, id: 8, event_type: 'replacement' }, { ...event, id: 9, payload: null }], total: 2 }],
  ])('rejects %s atomically without replacing prior evidence or reaching a render failure', async (_label, malformed) => {
    apiFetchJson.mockResolvedValueOnce(snapshot).mockResolvedValueOnce(malformed).mockResolvedValueOnce(snapshot);
    const { caught } = mount();
    expect(await screen.findByText('crawl failed')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh events' }));
    expect(await screen.findByRole('alert', { name: 'Task audit events read' })).toHaveTextContent(invalidMessage);
    expect(screen.getByRole('status')).toHaveTextContent('Showing 1 of 12');
    expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText('crawl failed')).toBeInTheDocument();
    expect(screen.queryByText('replacement')).not.toBeInTheDocument();
    expect(caught).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Retry events' }));
    await screen.findByRole('button', { name: 'Refresh events' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('ignores an obsolete malformed success after a task change and preserves the newer pending read', async () => {
    const obsolete = deferred();
    const current = deferred();
    apiFetchJson.mockReturnValueOnce(obsolete.promise).mockReturnValueOnce(current.promise);
    const { rerender, caught } = mount();
    const oldSignal = apiFetchJson.mock.calls[0][1].signal;
    rerender(<RenderBoundary><CrawlTaskEvents taskId="new-task" onBack={vi.fn()} /></RenderBoundary>);
    expect(oldSignal.aborted).toBe(true);
    await act(async () => obsolete.resolve({ events: [null], total: 1 }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Loading events…' })).toHaveAttribute('aria-disabled', 'true');
    await act(async () => current.resolve({ events: [], total: 0 }));
    expect(await screen.findByText('No audit events have been recorded for this task.')).toBeInTheDocument();
    expect(caught).not.toHaveBeenCalled();
  });

  it('aborts a pending audit read on Back/unmount and ignores its malformed completion', async () => {
    const pending = deferred();
    const onBack = vi.fn();
    apiFetchJson.mockReturnValueOnce(pending.promise);
    const { unmount, caught } = mount({ onBack });
    fireEvent.click(screen.getByRole('button', { name: 'Back to task details' }));
    expect(onBack).toHaveBeenCalledTimes(1);
    const signal = apiFetchJson.mock.calls[0][1].signal;
    unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => pending.resolve(null));
    expect(caught).not.toHaveBeenCalled();
  });
});

describe('Crawl audit pending interaction', () => {
  it('names initial loading without claiming an empty snapshot', async () => {
    const pending = deferred();
    apiFetchJson.mockReturnValueOnce(pending.promise);
    mount();
    expect(screen.getByRole('status', { name: 'Loading audit events…' })).toBeVisible();
    const button = screen.getByRole('button', { name: 'Loading events…' });
    expect(button).not.toBeDisabled();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAttribute('aria-busy', 'true');
    button.focus(); expect(button).toHaveFocus();
    fireEvent.click(button);
    expect(apiFetchJson).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/No audit events/)).not.toBeInTheDocument();
    await act(async () => pending.resolve({ events: [], total: 0 }));
    expect(screen.getByRole('status')).toHaveTextContent('Showing 0 of 0');
    expect(screen.getByRole('button', { name: 'Refresh events' })).toHaveFocus();
  });

  it('locks repeated refresh before render and preserves the accepted events and focus through success', async () => {
    const pending = deferred();
    apiFetchJson.mockResolvedValueOnce(snapshot).mockReturnValueOnce(pending.promise);
    mount(); await screen.findByText('crawl failed');
    const refresh = screen.getByRole('button', { name: 'Refresh events' });
    refresh.focus();
    act(() => { refresh.click(); refresh.click(); refresh.click(); });
    const loading = screen.getByRole('button', { name: 'Loading events…' });
    expect(loading).toHaveFocus();
    expect(loading).not.toBeDisabled();
    expect(loading).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('status', { name: 'Refreshing audit events. Previously loaded events remain visible.' })).toBeVisible();
    expect(screen.getByText(/Original recorded evidence/)).toBeInTheDocument();
    expect(screen.getByText('Showing 1 of 12 recorded events (latest 100).')).toBeInTheDocument();
    fireEvent.click(loading);
    expect(apiFetchJson).toHaveBeenCalledTimes(2);
    expect(apiFetchJson.mock.calls[1][1].signal.aborted).toBe(false);
    await act(async () => pending.resolve(snapshot));
    expect(screen.getByRole('button', { name: 'Refresh events' })).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent('Showing 1 of 12');
  });

  it('preserves deliberate focus movement on late failure and guards a focused retry until a true empty success', async () => {
    const failed = deferred(), retry = deferred();
    apiFetchJson.mockResolvedValueOnce(snapshot).mockReturnValueOnce(failed.promise).mockReturnValueOnce(retry.promise);
    mount(); await screen.findByText('crawl failed');
    screen.getByRole('button', { name: 'Refresh events' }).focus();
    fireEvent.click(document.activeElement);
    const back = screen.getByRole('button', { name: 'Back to task details' });
    back.focus();
    await act(async () => failed.reject(new Error('Audit read timed out.')));
    expect(back).toHaveFocus();
    expect(screen.getByRole('alert', { name: 'Task audit events read' })).toHaveTextContent('Audit read timed out.');
    const button = screen.getByRole('button', { name: 'Retry events' });
    button.focus();
    act(() => { button.click(); button.click(); });
    expect(screen.getByRole('button', { name: 'Loading events…' })).toHaveFocus();
    expect(screen.getByRole('status', { name: 'Refreshing audit events. Previously loaded events remain visible.' })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(apiFetchJson).toHaveBeenCalledTimes(3);
    await act(async () => retry.resolve({ events: [], total: 0 }));
    expect(screen.getByRole('button', { name: 'Refresh events' })).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent('Showing 0 of 0');
    expect(screen.getByText('No audit events have been recorded for this task.')).toBeInTheDocument();
  });

  it('does not pull focus back after a deliberate move and a late successful refresh', async () => {
    const pending = deferred();
    apiFetchJson.mockResolvedValueOnce(snapshot).mockReturnValueOnce(pending.promise);
    mount(); await screen.findByText('crawl failed');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh events' }));
    const back = screen.getByRole('button', { name: 'Back to task details' });
    back.focus();
    await act(async () => pending.resolve(snapshot));
    expect(back).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Refresh events' })).toHaveAttribute('aria-disabled', 'false');
  });

  it('ignores an aborted old finally without releasing the newer pending interaction', async () => {
    const old = deferred(), current = deferred();
    apiFetchJson.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise).mockResolvedValueOnce(snapshot);
    const { rerender } = mount();
    rerender(<RenderBoundary><CrawlTaskEvents taskId="current-task" onBack={vi.fn()} /></RenderBoundary>);
    expect(apiFetchJson.mock.calls[0][1].signal.aborted).toBe(true);
    await act(async () => old.resolve(snapshot));
    const loading = screen.getByRole('button', { name: 'Loading events…' });
    expect(loading).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(loading);
    expect(apiFetchJson).toHaveBeenCalledTimes(2);
    await act(async () => current.resolve(snapshot));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh events' }));
    await screen.findByRole('button', { name: 'Refresh events' });
    expect(apiFetchJson).toHaveBeenCalledTimes(3);
  });
});
