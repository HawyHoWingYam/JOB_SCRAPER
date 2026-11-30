/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { apiFetchJson } from "../../api/client";
import CrawlTasksPage, {
  AUTO_REFRESH_MS,
  CANCELLATION_REFRESH_MS,
} from "./CrawlTasksPage";
import { DRAFT_PREFIX } from "../../features/taskControl/wizard/wizardDraft";

vi.mock("../../api/client", () => ({
  apiFetchJson: vi.fn(),
}));

const listingTask = {
  crawl_job_id: "listing-task",
  status: "running",
  trigger_type: "manual",
  source_site: "jobsdb",
  crawl_mode: "headless",
  crawl_phase: "listing",
  phase: 1,
  job_ids_collected: 87,
  raw_job_ids_collected: 96,
  listings_staged: 87,
  detail_target_rows: 87,
  current_page: 2,
  total_pages: 10,
  updated_at: "2026-07-15T12:00:00Z",
};

function normalizedTaskDetail({
  id = "listing-task",
  status = "running",
  phase = "listing",
  sourceSite = "jobsdb",
  operatorState,
  actions,
} = {}) {
  return {
    run: {
      crawl_job_id: id,
      source_site: sourceSite,
      crawl_phase: phase,
      crawl_mode: sourceSite === "ctgoodjobs" ? "headed" : "headless",
      trigger_kind: "one_off",
      status,
      queued_at: "2026-07-15T12:00:00Z",
      started_at: "2026-07-15T12:01:00Z",
      completed_at: null,
      updated_at: "2026-07-15T12:02:00Z",
      authority: {
        authority_kind: "dispatch_plan",
        dispatch_plan_id: "10000000-0000-0000-0000-000000000001",
        dispatch_plan_fingerprint: "a".repeat(64),
        plan_state: "consumed",
        automation_id: null,
        authored_scope: {
          source_site: sourceSite,
          mode: "all",
          classification_ids: [],
        },
        resolved_scope: {
          source_site: sourceSite,
          authored_scope: {
            source_site: sourceSite,
            mode: "all",
            classification_ids: [],
          },
          selected_classifications: [],
          query_targets: [],
          query_target_count: 0,
        },
        readiness: { status: "ready", reasons: [] },
      },
      listing_workload: phase === "listing" ? {
        query_target_count: 2,
        page_depth: 5,
        estimated_max_pages: 10,
        run_page_cap: 10,
        pages_requested: 2,
      } : null,
      detail_snapshot: phase === "detail" ? {
        backlog_scope: { kind: "global" },
        cutoff_at: "2026-07-15T12:00:00Z",
        target_count: 4,
        fetched_count: 3,
        saved_count: 2,
        failed_count: 1,
        unavailable_count: 1,
        manual_action_count: 0,
        remaining_count: 1,
        future_eligible_count: 7,
        detail_run_cap: 5000,
      } : null,
      recovery_attempt: null,
    },
    persisted_status: status,
    operator_state: operatorState ?? (status === "cancelling" ? "cancellation_pending" : null),
    queued_at: "2026-07-15T12:00:00Z",
    started_at: "2026-07-15T12:01:00Z",
    completed_at: null,
    updated_at: "2026-07-15T12:02:00Z",
    detail_pacing: phase === "detail" ? {
      interval_min_seconds: 1,
      interval_max_seconds: 3,
      burst_size: 20,
      burst_pause_seconds: 30,
    } : null,
    issue: null,
    manual_action_guidance: null,
    recovery_attempt: null,
    actions: actions ?? (status === "running" ? [
      { action: "cancel", enabled: true, reason_code: null },
    ] : []),
  };
}

function listPayload(items = [listingTask]) {
  return {
    items,
    total: items.length,
    page: 1,
    page_size: 10,
    refreshed_at: "2026-07-15T12:00:00Z",
  };
}

function isDetailRequest(url) {
  return /\/crawl-jobs\/tasks\/[^/?]+(?:\?.*)?$/.test(String(url));
}

function detailId(url) {
  const match = String(url).match(/\/crawl-jobs\/tasks\/([^/?]+)(?:\?.*)?$/);
  return match ? decodeURIComponent(match[1]) : null;
}

function isQualityReadRequest(url) {
  return /\/crawl-jobs\/tasks\/[^/?]+\/quality(?:\?.*)?$/.test(String(url));
}

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  window.history.replaceState(null, "", "#crawl-tasks");
});

beforeEach(() => {
  window.history.replaceState(null, "", "#crawl-tasks");
  apiFetchJson.mockImplementation(async (url) => {
    if (isDetailRequest(url)) {
      return normalizedTaskDetail({ id: detailId(url) });
    }
    if (isQualityReadRequest(url)) {
      return { enabled: false, maximum_limit: 20, latest: null };
    }
    return listPayload();
  });
});

function diagnosticFailure(message, requestId) {
  return Object.assign(new Error(message), { requestId });
}

describe('Crawl read diagnostics', () => {
  it('shows Crawl freshness timestamps with explicit HKT evidence', async () => {
    render(<CrawlTasksPage />);
    const row = await screen.findByTestId('crawl-task-row-listing-task');
    const refreshed = screen.getByText(/Last refreshed/).closest('.crawl-tasks-refreshed').querySelector('time');
    const updated = row.querySelector('time');
    expect(refreshed).toHaveAttribute('dateTime', '2026-07-15T12:00:00Z');
    expect(refreshed).toHaveTextContent('HKT');
    expect(updated).toHaveAttribute('dateTime', '2026-07-15T12:00:00Z');
    expect(updated).toHaveTextContent('HKT');
  });

  it('preserves an initial missing-task ID until a different selected task succeeds', async () => {
    const original = apiFetchJson.getMockImplementation();
    window.history.replaceState(null, '', '#crawl-tasks?task=missing-task');
    apiFetchJson.mockImplementation((url, options) => detailId(url) === 'missing-task'
      ? Promise.reject(diagnosticFailure('Task not found', 'missing-task-id')) : original(url, options));
    render(<CrawlTasksPage />);
    await screen.findByText('missing-task-id');
    expect(screen.getByRole('alert', { name: 'Task details read' })).toHaveTextContent('Task not found');
    await userEvent.click(screen.getByTestId('crawl-task-row-listing-task'));
    expect(await screen.findByRole('heading', { name: 'Task Details', exact: true })).toBeInTheDocument();
    expect(screen.queryByText('missing-task-id')).not.toBeInTheDocument();
    expect(window.location.hash).toContain('task=listing-task');
  });

  it('keeps list/detail IDs independent, copies without reads and clears successful recovery', async () => {
    const original = apiFetchJson.getMockImplementation();
    render(<CrawlTasksPage />);
    const row = await screen.findByTestId('crawl-task-row-listing-task');
    await screen.findByRole('heading', { name: 'Task Details', exact: true });
    const clipboard = vi.fn().mockResolvedValue();
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: clipboard } });
    let failList = true, failDetail = true;
    apiFetchJson.mockImplementation((url, options) => {
      if (String(url).includes('/crawl-jobs/tasks?') && failList)
        return Promise.reject(diagnosticFailure('List unavailable', 'crawl-list-id'));
      if (isDetailRequest(url) && failDetail)
        return Promise.reject(diagnosticFailure('Details unavailable', 'crawl-detail-id'));
      return original(url, options);
    });
    await userEvent.click(screen.getByRole('button', { name: 'Refresh', exact: true }));
    expect(await screen.findByText('crawl-list-id')).toBeInTheDocument();
    expect(await screen.findByText('crawl-detail-id')).toBeInTheDocument();
    const listAlert = screen.getByRole('alert', { name: 'Task list read' });
    const detailAlert = screen.getByRole('alert', { name: 'Task details read' });
    expect(listAlert).not.toHaveTextContent('crawl-detail-id');
    expect(detailAlert).not.toHaveTextContent('crawl-list-id');
    expect(screen.getByTestId('crawl-task-row-listing-task')).toBe(row);
    const beforeCopy = apiFetchJson.mock.calls.length;
    await userEvent.click(within(listAlert).getByRole('button', { name: 'Copy diagnostic ID' }));
    await userEvent.click(within(detailAlert).getByRole('button', { name: 'Copy diagnostic ID' }));
    expect(clipboard.mock.calls).toEqual([['crawl-list-id'], ['crawl-detail-id']]);
    expect(apiFetchJson.mock.calls).toHaveLength(beforeCopy);
    failList = false;
    await userEvent.click(screen.getByRole('button', { name: 'Refresh', exact: true }));
    await waitFor(() => expect(screen.queryByText('crawl-list-id')).not.toBeInTheDocument());
    expect(screen.getByText('crawl-detail-id')).toBeInTheDocument();
    failDetail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Refresh', exact: true }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(screen.getByRole('heading', { name: 'Task Details', exact: true })).toBeInTheDocument();
  });

  it('replaces list ID and resets copy feedback, preserving plain-message failures', async () => {
    const original = apiFetchJson.getMockImplementation();
    let error = diagnosticFailure('First list failure', 'first-list-id');
    apiFetchJson.mockImplementation((url, options) => String(url).includes('/crawl-jobs/tasks?')
      ? Promise.reject(error) : original(url, options));
    const clipboard = vi.fn().mockResolvedValue();
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: clipboard } });
    render(<CrawlTasksPage />);
    await screen.findByText('first-list-id');
    await userEvent.click(screen.getByRole('button', { name: 'Copy diagnostic ID' }));
    expect(await screen.findByText('Copied')).toBeInTheDocument();
    error = diagnosticFailure('Replacement failure', 'second-list-id');
    await userEvent.click(screen.getByRole('button', { name: 'Refresh', exact: true }));
    await screen.findByText('second-list-id');
    expect(screen.queryByText('Copied')).not.toBeInTheDocument();
    expect(screen.queryByText('first-list-id')).not.toBeInTheDocument();
    error = new Error('No ID provided');
    await userEvent.click(screen.getByRole('button', { name: 'Refresh', exact: true }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No ID provided');
    expect(screen.queryByText(/Diagnostic ID:/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy diagnostic ID' })).not.toBeInTheDocument();
  });

  it('ignores obsolete list and detail IDs after newer filter/task reads', async () => {
    const original = apiFetchJson.getMockImplementation();
    const nextTask = { ...listingTask, crawl_job_id: 'next-task' };
    let rejectList, rejectDetail, oldListSignal, oldDetailSignal, hold = false;
    apiFetchJson.mockImplementation((url, options) => {
      if (String(url).includes('/crawl-jobs/tasks?')) {
        if (hold && !String(url).includes('status=failed')) {
          oldListSignal = options.signal;
          return new Promise((_resolve, reject) => { rejectList = reject; });
        }
        return Promise.resolve(listPayload([listingTask, nextTask]));
      }
      if (hold && detailId(url) === 'listing-task') {
        oldDetailSignal = options.signal;
        return new Promise((_resolve, reject) => { rejectDetail = reject; });
      }
      return original(url, options);
    });
    render(<CrawlTasksPage />);
    await screen.findByRole('heading', { name: 'Task Details', exact: true });
    hold = true;
    await userEvent.click(screen.getByRole('button', { name: 'Refresh', exact: true }));
    await waitFor(() => expect(rejectDetail).toBeTypeOf('function'));
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'failed');
    await userEvent.click(screen.getByTestId('crawl-task-row-next-task'));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Task Details', exact: true }).parentElement).toHaveTextContent('next-task'));
    await act(async () => {
      rejectList(diagnosticFailure('Old list failure', 'obsolete-list-id'));
      rejectDetail(diagnosticFailure('Old details failure', 'obsolete-detail-id'));
    });
    expect(oldListSignal.aborted).toBe(true); expect(oldDetailSignal.aborted).toBe(true);
    expect(screen.queryByText('obsolete-list-id')).not.toBeInTheDocument();
    expect(screen.queryByText('obsolete-detail-id')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Status')).toHaveValue('failed');
    expect(window.location.hash).toContain('task=next-task');
  });

  it('keeps retained audit events, copies replacement IDs and clears only successful audit reads', async () => {
    const original = apiFetchJson.getMockImplementation();
    let failure = null;
    window.history.replaceState(null, '', '#crawl-tasks?task=listing-task&view=events');
    const events = { events: [{ id: 1, sequence_no: 7, event_type: 'crawl_failed',
      payload: { reason: 'Retained audit evidence' }, created_at: '2026-09-23T00:00:00Z' }], total: 1 };
    apiFetchJson.mockImplementation((url, options) => String(url).includes('/events?')
      ? failure ? Promise.reject(failure) : Promise.resolve(events) : original(url, options));
    const clipboard = vi.fn().mockResolvedValue();
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: clipboard } });
    render(<CrawlTasksPage />);
    await screen.findByText('crawl failed');
    failure = diagnosticFailure('Events unavailable', 'audit-first-id');
    await userEvent.click(screen.getByRole('button', { name: 'Refresh events' }));
    await screen.findByText('audit-first-id');
    expect(screen.getByText('crawl failed')).toBeInTheDocument();
    const alert = screen.getByRole('alert', { name: 'Task audit events read' });
    const beforeCopy = apiFetchJson.mock.calls.length;
    await userEvent.click(within(alert).getByRole('button', { name: 'Copy diagnostic ID' }));
    expect(clipboard).toHaveBeenCalledWith('audit-first-id');
    expect(apiFetchJson.mock.calls).toHaveLength(beforeCopy);
    failure = diagnosticFailure('Events still unavailable', 'audit-replacement-id');
    await userEvent.click(screen.getByRole('button', { name: 'Retry events' }));
    await screen.findByText('audit-replacement-id');
    expect(screen.queryByText('audit-first-id')).not.toBeInTheDocument();
    expect(screen.queryByText('Copied')).not.toBeInTheDocument();
    failure = null;
    await userEvent.click(screen.getByRole('button', { name: 'Retry events' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(screen.getByText('crawl failed')).toBeInTheDocument();
    expect(window.location.hash).toContain('task=listing-task');
    await userEvent.click(screen.getByRole('button', { name: 'Back to task details' }));
    expect(await screen.findByRole('heading', { name: 'Task Details', exact: true })).toBeInTheDocument();
  });

  it('ignores an old audit failure after leaving and reopening the audit view', async () => {
    const original = apiFetchJson.getMockImplementation();
    let rejectOld, signal, hold = true;
    window.history.replaceState(null, '', '#crawl-tasks?task=listing-task&view=events');
    apiFetchJson.mockImplementation((url, options) => {
      if (String(url).includes('/events?')) {
        if (hold) {
          signal = options.signal;
          return new Promise((_resolve, reject) => { rejectOld = reject; });
        }
        return Promise.reject(diagnosticFailure('Current audit failure', 'current-audit-id'));
      }
      return original(url, options);
    });
    render(<CrawlTasksPage />);
    await waitFor(() => expect(rejectOld).toBeTypeOf('function'));
    await userEvent.click(screen.getByRole('button', { name: 'Back to task details' }));
    await screen.findByRole('heading', { name: 'Task Details', exact: true });
    expect(signal.aborted).toBe(true);
    hold = false;
    await userEvent.click(screen.getByRole('button', { name: 'Audit events', exact: true }));
    await screen.findByText('current-audit-id');
    await act(async () => { rejectOld(diagnosticFailure('Obsolete audit failure', 'obsolete-audit-id')); });
    expect(screen.getByText('current-audit-id')).toBeInTheDocument();
    expect(screen.queryByText('obsolete-audit-id')).not.toBeInTheDocument();
  });
});

describe("CrawlTasksPage list projections", () => {
  it("does not claim an empty list in the first render before read effects start", () => {
    const markup = renderToString(<CrawlTasksPage />);
    expect(markup).toContain('Tasks not loaded');
    expect(markup).toContain('Page not loaded');
    expect(markup).toContain('Loading crawl tasks...');
    expect(markup).not.toContain('No tasks match these filters.');
    expect(markup).not.toContain('0 tasks');
    expect(apiFetchJson).not.toHaveBeenCalled();
  });

  it("distinguishes initial unavailable counts from a successful empty snapshot", async () => {
    window.history.replaceState(null, "", "#crawl-tasks?task=linked-task");
    let rejectList;
    const originalFetch = apiFetchJson.getMockImplementation();
    apiFetchJson.mockImplementation((url, options) => {
      if (String(url).includes('/crawl-jobs/tasks?'))
        return new Promise((_resolve, reject) => { rejectList = reject; });
      return originalFetch(url, options);
    });
    render(<CrawlTasksPage />);
    await screen.findByText('Loading crawl tasks...');
    expect(screen.queryByText('0 tasks')).not.toBeInTheDocument();
    expect(screen.queryByText('Page 1 of 1')).not.toBeInTheDocument();
    await act(async () => { rejectList(new Error('Controlled list unavailable')); });
    expect(await screen.findByRole('alert')).toHaveTextContent('Controlled list unavailable');
    expect(screen.getByText('Tasks unavailable')).toBeInTheDocument();
    expect(screen.queryByText(/outside the.*list/)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Task Details', exact: true })).toBeInTheDocument();
    apiFetchJson.mockImplementation((url, options) => String(url).includes('/crawl-jobs/tasks?')
      ? Promise.resolve(listPayload([])) : originalFetch(url, options));
    await userEvent.click(screen.getByRole('button', { name: 'Refresh', exact: true }));
    expect(await screen.findByText('No tasks match these filters.')).toBeInTheDocument();
    expect(screen.getByText('0 tasks')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 1')).toBeInTheDocument();
    expect(window.location.hash).toContain('task=linked-task');
  });

  it("keeps the accepted row and shown scope through a malformed changed-filter read", async () => {
    render(<CrawlTasksPage />);
    const row = await screen.findByTestId('crawl-task-row-listing-task');
    const originalFetch = apiFetchJson.getMockImplementation();
    let resolveList;
    apiFetchJson.mockImplementation((url, options) => String(url).includes('/crawl-jobs/tasks?')
      ? new Promise(resolve => { resolveList = resolve; }) : originalFetch(url, options));
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'failed');
    await waitFor(() => expect(resolveList).toBeTypeOf('function'));
    expect(screen.getByTestId('crawl-task-row-listing-task')).toBe(row);
    expect(screen.getByRole('status', { name: 'Task list status' })).toHaveTextContent('All statuses');
    expect(screen.getByLabelText('Status')).toHaveValue('failed');
    await act(async () => { resolveList({}); });
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be confirmed');
    expect(screen.getByTestId('crawl-task-row-listing-task')).toBe(row);
    expect(screen.getByText('1 task')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 1')).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Task list status' })).toHaveTextContent('All statuses');
    expect(window.location.hash).toContain('status=failed');
    apiFetchJson.mockImplementation((url, options) => String(url).includes('/crawl-jobs/tasks?')
      ? Promise.resolve(listPayload([{ ...listingTask, crawl_job_id: 'failed-task', status: 'failed' }]))
      : originalFetch(url, options));
    await userEvent.click(screen.getByRole('button', { name: 'Refresh', exact: true }));
    await screen.findByTestId('crawl-task-row-failed-task');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Task list status' })).not.toHaveTextContent('All statuses');
    expect(window.location.hash).toContain('task=listing-task');
  });

  it("retains a known empty snapshot when its refresh fails", async () => {
    const originalFetch = apiFetchJson.getMockImplementation();
    apiFetchJson.mockImplementation((url, options) => String(url).includes('/crawl-jobs/tasks?')
      ? Promise.resolve(listPayload([])) : originalFetch(url, options));
    render(<CrawlTasksPage />);
    await screen.findByText('No tasks match these filters.');
    apiFetchJson.mockImplementation((url, options) => String(url).includes('/crawl-jobs/tasks?')
      ? Promise.reject(new Error('Empty snapshot refresh unavailable')) : originalFetch(url, options));
    await userEvent.click(screen.getByRole('button', { name: 'Refresh', exact: true }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Empty snapshot refresh unavailable');
    expect(screen.getByText('0 tasks')).toBeInTheDocument();
    expect(screen.getByText('The last successful snapshot contained no matching tasks.')).toBeInTheDocument();
    expect(screen.queryByText('Task list unavailable. Use Refresh to try again.')).not.toBeInTheDocument();
  });

  it.each([
    ['invalid count', { ...listPayload(), total: 'unconfirmed' }],
    ['missing rows', { ...listPayload(), items: null }],
    ['missing identity', { ...listPayload(), items: [{ ...listingTask, crawl_job_id: null }] }],
  ])('retains a valid snapshot after a %s response', async (_name, badPayload) => {
    render(<CrawlTasksPage />);
    const row = await screen.findByTestId('crawl-task-row-listing-task');
    const originalFetch = apiFetchJson.getMockImplementation();
    apiFetchJson.mockImplementation((url, options) => String(url).includes('/crawl-jobs/tasks?')
      ? Promise.resolve(badPayload) : originalFetch(url, options));
    await userEvent.click(screen.getByRole('button', { name: 'Refresh', exact: true }));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be confirmed');
    expect(screen.getByTestId('crawl-task-row-listing-task')).toBe(row);
    expect(screen.getByText('1 task')).toBeInTheDocument();
  });

  it.each([false, true])('keeps Refresh focusable and both reads single-flight until detail settles (failure=%s)', async failure => {
    render(<CrawlTasksPage />);
    await screen.findByTestId('crawl-task-row-listing-task');
    await screen.findByRole('heading', { name: 'Listing workload', exact: true });
    const originalFetch = apiFetchJson.getMockImplementation();
    let resolveList, settleDetail, listSignal, detailSignal;
    apiFetchJson.mockImplementation((url, options) => {
      if (isDetailRequest(url)) {
        detailSignal = options.signal;
        return new Promise((resolve, reject) => {
          settleDetail = () => failure ? reject(new Error('Detail read unavailable'))
            : resolve(normalizedTaskDetail({ id: detailId(url) }));
        });
      }
      if (String(url).includes('/crawl-jobs/tasks?')) {
        listSignal = options.signal;
        return new Promise(resolve => { resolveList = resolve; });
      }
      return originalFetch(url, options);
    });
    const listCount = () => apiFetchJson.mock.calls.filter(([url]) => String(url).includes('/crawl-jobs/tasks?')).length;
    const detailCount = () => apiFetchJson.mock.calls.filter(([url]) => isDetailRequest(url)).length;
    const beforeList = listCount(), beforeDetail = detailCount();
    const refresh = screen.getByRole('button', { name: 'Refresh', exact: true });
    refresh.focus(); fireEvent.click(refresh);
    await waitFor(() => expect(settleDetail).toBeTypeOf('function'));
    expect(refresh).toHaveAttribute('aria-disabled', 'true');
    expect(refresh).toHaveAttribute('aria-busy', 'true');
    expect(refresh).not.toBeDisabled();
    expect(refresh).toHaveFocus();
    fireEvent.click(refresh); fireEvent.click(refresh);
    expect(listCount()).toBe(beforeList + 1); expect(detailCount()).toBe(beforeDetail + 1);
    expect(listSignal.aborted).toBe(false); expect(detailSignal.aborted).toBe(false);
    await act(async () => { resolveList(listPayload()); });
    expect(refresh).toHaveAttribute('aria-disabled', 'true');
    expect(refresh).toHaveFocus();
    fireEvent.click(refresh);
    expect(listCount()).toBe(beforeList + 1); expect(detailCount()).toBe(beforeDetail + 1);
    const source = screen.getByLabelText('Source Site'); source.focus();
    await act(async () => { settleDetail(); });
    await waitFor(() => expect(refresh).toHaveAttribute('aria-disabled', 'false'));
    expect(refresh).toHaveAttribute('aria-busy', 'false');
    expect(source).toHaveFocus();
    expect(listCount()).toBe(beforeList + 1); expect(detailCount()).toBe(beforeDetail + 1);
  });

  it("recovers a shrinking result page and keeps the selected task and filters", async () => {
    window.history.replaceState(null, "", "#crawl-tasks?task=linked-task&status=running&source=jobsdb&page=3");
    apiFetchJson.mockImplementation(async (url) => {
      if (isDetailRequest(url)) return normalizedTaskDetail({ id: detailId(url) });
      const requestedPage = Number(new URL(url, "http://localhost").searchParams.get("page"));
      return { ...listPayload(requestedPage === 2 ? [listingTask] : []), total: 20, page: requestedPage };
    });
    render(<CrawlTasksPage />);
    expect(await screen.findByText("Page 2 of 2")).toBeInTheDocument();
    expect(window.location.hash).toContain("page=2");
    expect(window.location.hash).toContain("task=linked-task");
    expect(window.location.hash).toContain("status=running");
    expect(window.location.hash).toContain("source=jobsdb");
    expect(screen.queryByText("No tasks match these filters.")).not.toBeInTheDocument();
    expect(await screen.findByText("linked-task")).toBeInTheDocument();
    expect(apiFetchJson.mock.calls.some(([url]) => String(url).includes("page=2"))).toBe(true);
  });

  it("canonicalizes an empty result to page one and preserves the audit view", async () => {
    window.history.replaceState(null, "", "#crawl-tasks?task=linked-task&view=events&status=failed&page=99");
    apiFetchJson.mockImplementation(async (url) => {
      if (String(url).includes("/events?")) return { events: [], total: 0 };
      if (isDetailRequest(url)) return normalizedTaskDetail({ id: detailId(url) });
      return { ...listPayload([]), page: Number(new URL(url, "http://localhost").searchParams.get("page")) };
    });
    const historySize = window.history.length;
    render(<CrawlTasksPage />);
    expect(await screen.findByText("No tasks match these filters.")).toBeInTheDocument();
    expect(screen.getByText("Page 1 of 1")).toBeInTheDocument();
    expect(window.location.hash).toContain("task=linked-task");
    expect(window.location.hash).toContain("view=events");
    expect(window.location.hash).toContain("status=failed");
    expect(window.location.hash).not.toContain("page=");
    expect(window.history.length).toBe(historySize);
    expect(screen.getByRole("heading", { name: "Audit events" })).toBeInTheDocument();
  });

  it("ignores a late shrinking response after navigating to a different scope", async () => {
    window.history.replaceState(null, "", "#crawl-tasks?task=linked-task&page=3");
    let resolveOld;
    let oldSignal;
    apiFetchJson.mockImplementation((url, options) => {
      if (isDetailRequest(url)) return Promise.resolve(normalizedTaskDetail({ id: detailId(url) }));
      const requestedPage = Number(new URL(url, "http://localhost").searchParams.get("page"));
      if (requestedPage === 3) {
        oldSignal = options.signal;
        return new Promise(resolve => { resolveOld = resolve; });
      }
      return Promise.resolve({ ...listPayload([listingTask]), total: 20, page: requestedPage });
    });
    render(<CrawlTasksPage />);
    await waitFor(() => expect(resolveOld).toBeDefined());
    await act(async () => {
      window.history.replaceState(null, "", "#crawl-tasks?task=linked-task&status=running&page=2");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(await screen.findByText("Page 2 of 2")).toBeInTheDocument();
    expect(oldSignal.aborted).toBe(true);
    await act(async () => { resolveOld({ ...listPayload([]), total: 0, page: 3 }); });
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    expect(window.location.hash).toContain("page=2");
    expect(window.location.hash).toContain("status=running");
    expect(screen.queryByText("No tasks match these filters.")).not.toBeInTheDocument();
  });

  it("invalidates the old list synchronously at the hashchange boundary", async () => {
    window.history.replaceState(null, "", "#crawl-tasks?task=linked-task&page=3");
    let resolveOld;
    let oldSignal;
    apiFetchJson.mockImplementation((url, options) => {
      if (isDetailRequest(url)) return Promise.resolve(normalizedTaskDetail({ id: detailId(url) }));
      const requestedPage = Number(new URL(url, "http://localhost").searchParams.get("page"));
      if (requestedPage === 3) {
        oldSignal = options.signal;
        return new Promise(resolve => { resolveOld = resolve; });
      }
      return Promise.resolve({ ...listPayload([listingTask]), total: 20, page: requestedPage });
    });
    render(<CrawlTasksPage />);
    await waitFor(() => expect(resolveOld).toBeDefined());
    await act(async () => {
      window.history.replaceState(null, "", "#crawl-tasks?task=linked-task&status=running&page=2");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
      // Resolve in the same turn, before React commits the replacement scope.
      expect(oldSignal.aborted).toBe(true);
      resolveOld({ ...listPayload([]), total: 0, page: 3 });
    });
    expect(await screen.findByText("Page 2 of 2")).toBeInTheDocument();
    expect(window.location.hash).toContain("status=running");
    expect(window.location.hash).toContain("page=2");
  });

  it("does not let a pending list correction reopen Crawl Tasks after leaving", async () => {
    window.history.replaceState(null, "", "#crawl-tasks?page=3");
    let resolveOld;
    let oldSignal;
    apiFetchJson.mockImplementation((_url, options) => {
      oldSignal = options.signal;
      return new Promise(resolve => { resolveOld = resolve; });
    });
    render(<CrawlTasksPage />);
    await waitFor(() => expect(resolveOld).toBeDefined());
    await act(async () => {
      window.history.replaceState(null, "", "#companies");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
      expect(oldSignal.aborted).toBe(true);
      resolveOld({ ...listPayload([]), total: 0, page: 3 });
    });
    expect(window.location.hash).toBe("#companies");
  });

  it("retains a task and audit view opened immediately before a shrinking response", async () => {
    window.history.replaceState(null, "", "#crawl-tasks?task=linked-task&page=3");
    let resolveOld;
    let oldSignal;
    apiFetchJson.mockImplementation((url, options) => {
      if (String(url).includes("/events?")) return Promise.resolve({ events: [], total: 0 });
      if (isDetailRequest(url)) return Promise.resolve(normalizedTaskDetail({ id: detailId(url) }));
      const requestedPage = Number(new URL(url, "http://localhost").searchParams.get("page"));
      if (requestedPage === 3) {
        oldSignal = options.signal;
        return new Promise(resolve => { resolveOld = resolve; });
      }
      return Promise.resolve({ ...listPayload([listingTask]), total: 20, page: requestedPage });
    });
    render(<CrawlTasksPage />);
    await waitFor(() => expect(resolveOld).toBeDefined());
    await act(async () => {
      window.history.replaceState(null, "", "#crawl-tasks?task=new-task&view=events&page=3");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
      expect(oldSignal.aborted).toBe(false);
      resolveOld({ ...listPayload([]), total: 20, page: 3 });
      await Promise.resolve();
    });
    expect(await screen.findByRole("heading", { name: "Audit events" })).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).toContain("page=2"));
    expect(window.location.hash).toContain("task=new-task");
    expect(window.location.hash).toContain("view=events");
  });

  it("keeps slow cancelling list and detail polls single-flight and cancels both on exit", async () => {
    vi.useFakeTimers();
    const cancellingList = listPayload([{ ...listingTask, status: "cancelling" }]);
    const cancellingDetail = normalizedTaskDetail({ status: "cancelling" });
    apiFetchJson.mockImplementation(async (url) => isDetailRequest(url) ? cancellingDetail : cancellingList);
    let view;
    try {
      await act(async () => { view = render(<CrawlTasksPage />); });
      const listCalls = () => apiFetchJson.mock.calls.filter(([url]) => String(url).includes('/crawl-jobs/tasks?'));
      const detailCalls = () => apiFetchJson.mock.calls.filter(([url]) => isDetailRequest(url));
      const initialListCalls = listCalls().length;
      const initialDetailCalls = detailCalls().length;
      const resolvers = [];
      apiFetchJson.mockImplementation((url) => new Promise((resolve) => {
        resolvers.push(() => resolve(isDetailRequest(url) ? cancellingDetail : cancellingList));
      }));
      await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
      expect(listCalls()).toHaveLength(initialListCalls + 1);
      expect(detailCalls()).toHaveLength(initialDetailCalls + 1);
      await act(async () => { resolvers.forEach((resolve) => resolve()); });
      expect(screen.getByRole('button', { name: 'Refresh', exact: true })).toBeEnabled();
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      expect(listCalls()).toHaveLength(initialListCalls + 2);
      expect(detailCalls()).toHaveLength(initialDetailCalls + 2);
      const signals = [listCalls().at(-1)[1].signal, detailCalls().at(-1)[1].signal];
      view.unmount();
      expect(signals.every((signal) => signal.aborted)).toBe(true);
    } finally {
      view?.unmount();
      vi.useRealTimers();
    }
  });

  it("uses a one-minute refresh interval and keeps manual refresh", async () => {
    expect(AUTO_REFRESH_MS).toBe(60_000);
    const setIntervalSpy = vi.spyOn(window, "setInterval");
    render(<CrawlTasksPage />);

    const refreshButton = await screen.findByRole("button", { name: "Refresh" });
    expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), AUTO_REFRESH_MS);
    await userEvent.setup().click(refreshButton);
    await waitFor(() => {
      const listRequests = apiFetchJson.mock.calls.filter(([url]) =>
        `${url}`.includes("/crawl-jobs/tasks?"),
      );
      expect(listRequests).toHaveLength(2);
    });
  });

  it("shows raw IDs only when the list snapshot contains the optional field", async () => {
    const { unmount } = render(<CrawlTasksPage />);
    expect(await screen.findByText("Raw IDs 96")).toBeInTheDocument();
    unmount();

    apiFetchJson.mockImplementation(async (url) => {
      if (isDetailRequest(url)) return normalizedTaskDetail({ id: detailId(url) });
      return listPayload([{ ...listingTask, raw_job_ids_collected: null }]);
    });
    render(<CrawlTasksPage />);
    await screen.findByTestId("crawl-task-row-listing-task");
    expect(screen.queryByText(/Raw IDs/)).not.toBeInTheDocument();
  });

  it("keeps list metrics while rendering normalized detail data separately", async () => {
    const task = {
      ...listingTask,
      crawl_job_id: "detail-task",
      crawl_phase: "detail",
      phase: 2,
      detail_target_count: 4,
      detail_fetched_count: 3,
      detail_saved_count: 2,
      detail_failed_count: 1,
      detail_remaining_count: 0,
      detail_unavailable_count: 1,
      detail_manual_action_count: 1,
    };
    apiFetchJson.mockImplementation(async (url) => {
      if (isDetailRequest(url)) {
        return normalizedTaskDetail({ id: "detail-task", phase: "detail" });
      }
      return listPayload([task]);
    });
    render(<CrawlTasksPage />);

    expect(await screen.findByText("Detail targets 4")).toBeInTheDocument();
    expect(screen.getByText("Manual action 1")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Immutable detail pacing" })).toBeInTheDocument();
    expect(screen.getByText(/1–3 seconds · 20 attempts · 30 seconds pause/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Finite detail snapshot" })).toBeInTheDocument();
  });

  it("renders observed zero values for common detail list metrics", async () => {
    const task = {
      ...listingTask,
      crawl_job_id: "zero-detail-task",
      source_site: "ctgoodjobs",
      crawl_mode: "headed",
      crawl_phase: "detail",
      detail_target_count: 0,
      detail_fetched_count: 0,
      detail_saved_count: 0,
      detail_failed_count: 0,
      detail_remaining_count: 0,
    };
    apiFetchJson.mockImplementation(async (url) => {
      if (isDetailRequest(url)) return normalizedTaskDetail({ id: "zero-detail-task", phase: "detail", sourceSite: "ctgoodjobs" });
      return listPayload([task]);
    });
    render(<CrawlTasksPage />);

    expect(await screen.findByText("Detail targets 0")).toBeInTheDocument();
    expect(screen.getByText("Fetched 0")).toBeInTheDocument();
    expect(screen.getByText("Saved 0")).toBeInTheDocument();
    expect(screen.getByText("Failed 0")).toBeInTheDocument();
    expect(screen.getByText("Remaining 0")).toBeInTheDocument();
  });

  it("separates an OfferToday segment from the remaining global backlog", async () => {
    const task = {
      ...listingTask,
      crawl_job_id: "offertoday-detail-task",
      status: "running",
      source_site: "offertoday",
      crawl_phase: "detail",
      detail_scope: "global",
      detail_segment_index: 2,
      detail_segment_target_rows: 5000,
      detail_backlog_remaining: 7431,
      detail_backlog_failed: 20,
      detail_backlog_manual_action_required: 11,
      detail_continuation_state: "continuing",
    };
    apiFetchJson.mockImplementation(async (url) => {
      if (isDetailRequest(url)) return normalizedTaskDetail({ id: task.crawl_job_id, phase: "detail", sourceSite: "offertoday" });
      return listPayload([task]);
    });
    render(<CrawlTasksPage />);

    expect(await screen.findByText("Segment 2 targets 5,000")).toBeInTheDocument();
    expect(screen.getByText("Backlog remaining 7,431")).toBeInTheDocument();
    expect(screen.getByText("Backlog failed 20")).toBeInTheDocument();
    expect(screen.getByText("Manual review 11")).toBeInTheDocument();
  });

  it("distinguishes a completed partial listing from a complete crawl", async () => {
    const task = {
      ...listingTask,
      crawl_job_id: "partial-listing-task",
      status: "completed",
      source_site: "offertoday",
      listing_completed: true,
      listing_partial: true,
      listing_condition_count: 23,
      listing_capped_condition_count: 5,
      listing_workload: {
        query_target_count: 23,
        page_depth: 40,
        estimated_max_pages: 920,
        run_page_cap: 1000,
        pages_requested: 408,
      },
    };
    apiFetchJson.mockImplementation(async (url) => {
      if (isDetailRequest(url)) return normalizedTaskDetail({ id: task.crawl_job_id, status: "completed", sourceSite: "offertoday" });
      return listPayload([task]);
    });
    render(<CrawlTasksPage />);

    expect(await screen.findByText("Completed with partial listing")).toBeInTheDocument();
    expect(screen.getByText("5 of 23 query targets reached the page-depth limit.")).toBeInTheDocument();
    expect(screen.getByText("Pages requested 408/920")).toBeInTheDocument();
    expect(screen.getByText("Run page cap 1,000")).toBeInTheDocument();
    expect(screen.queryByText("Listing Complete")).not.toBeInTheDocument();
  });

  it("keeps cancelled partial listings labelled by their terminal status", async () => {
    const task = {
      ...listingTask,
      crawl_job_id: "cancelled-partial-listing-task",
      status: "cancelled",
      listing_completed: false,
      listing_partial: true,
      listing_condition_count: 23,
      listing_capped_condition_count: 5,
    };
    apiFetchJson.mockImplementation(async (url) => {
      if (!isDetailRequest(url)) return listPayload([task]);
      const detail = normalizedTaskDetail({
        id: task.crawl_job_id,
        status: "cancelled",
        sourceSite: "offertoday",
        actions: [],
      });
      detail.listing_recovery = {
            listing_partial: true,
        query_target_count: 23,
        capped_query_target_count: 5,
        page_depth: 40,
        pages_requested: 408,
        capped_classification_ids: ["offertoday:100001"],
        continuation_supported: false,
      };
      return detail;
    });
    render(<CrawlTasksPage />);

    expect(await screen.findByText("cancelled")).toBeInTheDocument();
    expect(screen.queryByText("Completed with partial listing")).not.toBeInTheDocument();
    expect(screen.queryByText(/reached the page-depth limit/)).not.toBeInTheDocument();
  });
});

describe("CrawlTasksPage normalized Task Details", () => {
  it("labels terminal detail backlog without offering a recovery run", async () => {
    const backlogTask = {
      ...listingTask,
      crawl_job_id: "backlog-task",
      status: "completed",
      crawl_phase: "detail",
      phase: 2,
      operator_state: "completed_with_downstream_backlog",
      detail_target_count: 3906,
      detail_fetched_count: 1,
      detail_saved_count: 1,
      detail_remaining_count: 3905,
    };
    apiFetchJson.mockImplementation(async (url) => {
      if (!isDetailRequest(url)) return listPayload([backlogTask]);
      return normalizedTaskDetail({
        id: "backlog-task",
        status: "completed",
        phase: "detail",
        operatorState: "completed_with_downstream_backlog",
      });
    });
    const detail = normalizedTaskDetail({
      id: "backlog-task",
      status: "completed",
      phase: "detail",
      operatorState: "completed_with_downstream_backlog",
    });
    detail.run.authority = {
      authority_kind: "dispatch_plan",
      authored_scope: {
        mode: "selected",
        classification_ids: ["jobsdb:6281"],
      },
    };
    detail.run.detail_snapshot = {
      backlog_scope: { kind: "crawl_scope" },
      target_count: 3906,
      fetched_count: 1,
      saved_count: 1,
      failed_count: 0,
      unavailable_count: 0,
      manual_action_count: 0,
      remaining_count: 3905,
      future_eligible_count: 0,
      detail_run_cap: 5000,
    };
    apiFetchJson.mockImplementation(async (url) => {
      if (!isDetailRequest(url)) return listPayload([backlogTask]);
      return detail;
    });

    render(<CrawlTasksPage />);

    expect(await screen.findByText("Completed with downstream backlog")).toBeInTheDocument();
    expect(await screen.findByTestId("crawl-task-downstream-backlog")).toHaveTextContent(
      "3,905 detail targets remain in the frozen snapshot",
    );
    expect(
      screen.queryByRole("button", { name: "Start detail recovery run" }),
    ).not.toBeInTheDocument();
    expect(window.location.hash).toBe("#crawl-tasks");
  });

  it("loads a deep-linked task directly even when it is absent from the list", async () => {
    window.history.replaceState(null, "", "#crawl-tasks?task=deep%2Flink%20task");
    apiFetchJson.mockImplementation(async (url) => {
      if (isDetailRequest(url)) return normalizedTaskDetail({ id: "deep/link task" });
      return listPayload([]);
    });
    render(<CrawlTasksPage />);

    expect(await screen.findByText("deep/link task")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Task Details" })).toBeInTheDocument();
    expect(apiFetchJson).toHaveBeenCalledWith(
      "/api/crawl-jobs/tasks/deep%2Flink%20task",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("shows a structured error for an unknown deep-linked task", async () => {
    window.history.replaceState(null, "", "#crawl-tasks?task=missing-task");
    apiFetchJson.mockImplementation(async (url) => {
      if (isDetailRequest(url)) throw new Error("Task not found");
      return listPayload([]);
    });
    render(<CrawlTasksPage />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Task not found");
  });

  it("renders only safe normalized issue and manual-action guidance", async () => {
    apiFetchJson.mockImplementation(async (url) => {
      if (!isDetailRequest(url)) return listPayload();
      const detail = normalizedTaskDetail({
        id: "listing-task",
        status: "manual_action_required",
        actions: [{ action: "resume_manual_action", enabled: true, reason_code: null }],
      });
      detail.issue = {
        issue_class: "source_access",
        code: "HUMAN_VERIFICATION_REQUIRED",
        stage: "listing",
        summary: "Source verification is required.",
      };
      detail.manual_action_guidance = {
        message: "Open the source in the managed browser, then resume.",
        instructions: ["Complete the verification challenge."],
      };
      return detail;
    });
    render(<CrawlTasksPage />);

    const issueSection = (await screen.findByRole("heading", { name: "Issue" })).closest("section");
    expect(issueSection).toHaveTextContent("Source verification is required.");
    expect(issueSection).toHaveTextContent("HUMAN_VERIFICATION_REQUIRED");
    expect(screen.getByText("Complete the verification challenge.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Resume manual action" })).toBeEnabled();
    expect(screen.queryByText(/request_payload|manual_action\s*:/i)).not.toBeInTheDocument();
  });

  it.each(["jobsdb", "ctgoodjobs"])("refreshes the list and normalized %s details after explicit recovery", async (sourceSite) => {
    const user = userEvent.setup();
    const recoveryDetail = normalizedTaskDetail({
      id: "listing-task",
      status: "manual_action_required",
      sourceSite,
      actions: [],
    });
    recoveryDetail.manual_action_guidance = {
      source_site: sourceSite,
      message: "Complete the challenge, then resume.",
      instructions: ["Complete the challenge."],
      resume_supported: true,
      resume_strategies: ["fresh_profile"],
    };
    apiFetchJson.mockImplementation(async (url, options = {}) => {
      if (isDetailRequest(url)) return recoveryDetail;
      if (`${url}`.endsWith("/crawl-jobs/listing-task/resume")) {
        expect(options.method).toBe("POST");
        return { status: "queued" };
      }
      return listPayload();
    });
    render(<CrawlTasksPage />);

    const resumeButton = await screen.findByRole("button", {
      name: "Resume with Fresh Profile",
    });
    const detailRequestsBefore = apiFetchJson.mock.calls.filter(([url]) =>
      isDetailRequest(url),
    ).length;
    const listRequestsBefore = apiFetchJson.mock.calls.filter(([url]) =>
      `${url}`.includes("/crawl-jobs/tasks?"),
    ).length;

    await user.click(resumeButton);

    await waitFor(() => {
      expect(
        apiFetchJson.mock.calls.filter(([url]) => isDetailRequest(url)).length,
      ).toBeGreaterThan(detailRequestsBefore);
      expect(
        apiFetchJson.mock.calls.filter(([url]) =>
          `${url}`.includes("/crawl-jobs/tasks?"),
        ).length,
      ).toBeGreaterThan(listRequestsBefore);
    });
  });

  it("shows the fail-closed Reset diagnostic when profile liveness is unknown", async () => {
    apiFetchJson.mockImplementation(async (url) => {
      if (!isDetailRequest(url)) return listPayload();
      const detail = normalizedTaskDetail({
        id: "listing-task",
        status: "manual_action_required",
        actions: [],
      });
      detail.manual_action_guidance = {
        source_site: "jobsdb",
        stage: "browser_profile_in_use",
        message: "The worker profile needs operator review.",
        resume_supported: true,
        resume_strategies: ["fresh_profile"],
        reset_supported: false,
        reset_reason: "browser_session_reachability_unknown",
      };
      return detail;
    });
    render(<CrawlTasksPage />);

    expect(await screen.findByTestId("crawl-task-reset-unavailable")).toHaveTextContent(
      "Browser profile reset is unavailable: browser session reachability unknown.",
    );
    expect(screen.queryByRole("button", { name: "Reset Browser Profile" })).not.toBeInTheDocument();
  });

  it("offers a reviewed one-off run for capped Query Targets", async () => {
    const user = userEvent.setup();
    apiFetchJson.mockImplementation(async (url) => {
      if (!isDetailRequest(url)) {
        return listPayload([{ ...listingTask, status: "completed", listing_completed: true, listing_partial: true }]);
      }
      const detail = normalizedTaskDetail({ id: "listing-task", status: "completed", sourceSite: "offertoday" });
      detail.listing_recovery = {
            listing_partial: true,
        query_target_count: 23,
        capped_query_target_count: 5,
        page_depth: 40,
        pages_requested: 408,
        capped_classification_ids: ["offertoday:100001", "offertoday:100002"],
        continuation_supported: true,
      };
      return detail;
    });
    render(<CrawlTasksPage />);

    const continueButton = await screen.findByRole("button", { name: "Continue capped query targets" });
    await user.click(continueButton);

    expect(window.location.hash).toMatch(/^#scheduler\/one-off\/new\?/);
    const draftKey = Object.keys(window.sessionStorage).find((key) => key.startsWith(DRAFT_PREFIX));
    expect(draftKey).toBeTruthy();
    const draft = JSON.parse(window.sessionStorage.getItem(draftKey));
    expect(draft).toMatchObject({
      intent: "listing",
      scope: { mode: "selected" },
      execution: { page_depth: 40, run_page_cap: 200 },
    });
    expect(draft.scope.classification_ids).toEqual([
      "offertoday:100001",
      "offertoday:100002",
    ]);
  });

  it("uses an accessible cancellation dialog and restores focus", async () => {
    const user = userEvent.setup();
    render(<CrawlTasksPage />);
    const cancelButton = await screen.findByRole("button", { name: "Cancel Crawl Job" });

    await user.click(cancelButton);
    const dialog = screen.getByRole("dialog", { name: "Cancel this crawl?" });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(cancelButton).toHaveFocus();

    await user.click(cancelButton);
    await user.click(screen.getByRole("button", { name: "Request cancellation" }));
    await waitFor(() => {
      expect(apiFetchJson.mock.calls.some(([url, options]) =>
        `${url}`.endsWith("/crawl-jobs/listing-task/cancel") && options?.method === "POST",
      )).toBe(true);
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("polls cancelling details every second and cleans the interval on unmount", async () => {
    window.history.replaceState(null, "", "#crawl-tasks?task=cancelling-task");
    const setIntervalSpy = vi.spyOn(window, "setInterval");
    const clearIntervalSpy = vi.spyOn(window, "clearInterval");
    apiFetchJson.mockImplementation(async (url) => {
      if (isDetailRequest(url)) return normalizedTaskDetail({ id: "cancelling-task", status: "cancelling" });
      return listPayload([]);
    });
    const { unmount } = render(<CrawlTasksPage />);

    expect(await screen.findByText(/Waiting for backend/)).toBeInTheDocument();
    await waitFor(() => {
      expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), CANCELLATION_REFRESH_MS);
    });
    const cancellationInterval = setIntervalSpy.mock.results.find((result, index) =>
      setIntervalSpy.mock.calls[index][1] === CANCELLATION_REFRESH_MS && result.value,
    )?.value;
    unmount();
    expect(clearIntervalSpy).toHaveBeenCalledWith(cancellationInterval);
  });
});

describe('Crawl Tasks navigation continuity', () => {
  it('opens Scheduler event links in app and returns with the same list context', async () => {
    window.history.replaceState(null, '', '#crawl-tasks?task=linked-task&view=events&status=failed&source=jobsdb&page=2');
    apiFetchJson.mockImplementation(async (url) => {
      if (String(url).includes('/events?')) return { events: [{ id: 1, sequence_no: 7, event_type: 'crawl_failed', payload: { reason: 'Source unavailable' }, created_at: '2026-09-23T00:00:00Z' }], total: 1 };
      if (isDetailRequest(url)) return normalizedTaskDetail({ id: detailId(url) });
      return { ...listPayload([]), total: 20, page: 2 };
    });
    render(<CrawlTasksPage />);
    expect(await screen.findByText('crawl failed')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Status' })).toHaveValue('failed');
    expect(apiFetchJson).toHaveBeenCalledWith(expect.stringContaining('page=2'), expect.anything());
    await userEvent.click(screen.getByRole('button', { name: 'Back to task details' }));
    expect(await screen.findByRole('heading', { name: 'Task Details' })).toBeInTheDocument();
    expect(window.location.hash).toContain('task=linked-task');
    expect(window.location.hash).toContain('status=failed');
    expect(window.location.hash).toContain('page=2');
    expect(window.location.hash).not.toContain('view=events');
  });

  it('recovers an event request failure without leaving the selected task', async () => {
    window.history.replaceState(null, '', '#crawl-tasks?task=linked-task&view=events');
    let failures = 1;
    apiFetchJson.mockImplementation(async (url) => {
      if (String(url).includes('/events?')) {
        if (failures-- > 0) throw new Error('Events temporarily unavailable');
        return { events: [], total: 0 };
      }
      if (isDetailRequest(url)) return normalizedTaskDetail({ id: detailId(url) });
      return listPayload([]);
    });
    render(<CrawlTasksPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Events temporarily unavailable');
    await userEvent.click(screen.getByRole('button', { name: 'Retry events' }));
    expect(await screen.findByText('No audit events have been recorded for this task.')).toBeInTheDocument();
    expect(window.location.hash).toContain('task=linked-task');
  });
});

it('shows an accepted recovery attempt and prevents duplicate resume while pending', async () => {
  const detail = normalizedTaskDetail({ status: 'manual_action_required', actions: [] });
  detail.manual_action_guidance = {
    source_site: 'jobsdb', message: 'Complete the challenge.', resume_supported: true,
    resume_strategies: ['fresh_profile'], stage: 'listing',
  };
  detail.recovery_attempt = {
    request_event_sequence: 12, requested_at: '2026-09-23T08:00:00Z', strategy: 'fresh_profile', outcome: 'pending',
  };
  apiFetchJson.mockImplementation(async (url) => isDetailRequest(url) ? detail : listPayload());
  render(<CrawlTasksPage />);
  const recovery = await screen.findByTestId('crawl-task-recovery-attempt');
  expect(recovery).toHaveTextContent('Resume #12');
  expect(recovery).toHaveTextContent('HKT');
  expect(screen.getByRole('button', { name: 'Resume with Fresh Profile' })).toBeDisabled();
});
