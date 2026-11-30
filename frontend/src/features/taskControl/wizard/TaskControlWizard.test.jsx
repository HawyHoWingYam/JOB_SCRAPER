import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  cancelCrawlJob: vi.fn(),
  createAutomation: vi.fn(),
  dispatchPlan: vi.fn(),
  getAutomation: vi.fn(),
  getCrawlJob: vi.fn(),
  getSourceClassifications: vi.fn(),
  prepareDispatchPlan: vi.fn(),
  reviewAutomation: vi.fn(),
  updateAutomation: vi.fn(),
}));

vi.mock('../shared/controlApi', async importOriginal => ({ ...await importOriginal(), ...api }));

import TaskControlWizard from './TaskControlWizard';
import { DRAFT_PREFIX } from './wizardDraft';
import { ApiRequestError } from '../../../api/client';
import { ControlPayloadError } from '../shared/controlDecoders';

const classifications = {
  sourceSite: 'jobsdb',
  classifications: [],
};

const offertodayClassifications = {
  sourceSite: 'offertoday',
  classifications: [{
    id: 'offertoday:118000',
    label: 'Information Technology',
    nativeId: '118000',
    active: true,
  }, {
    id: 'offertoday:119000',
    label: 'Sales',
    nativeId: '119000',
    active: true,
  }],
};

function draft({ flow = 'automation', sourceSite = 'jobsdb', step = 'review' } = {}) {
  return {
    updated_at: '2026-07-21T00:00:00Z',
    flow,
    mode: 'create',
    automation_id: null,
    source_site: sourceSite,
    step,
    intent: 'listing',
    scope: { mode: 'all', classification_ids: [] },
    execution: { page_depth: 2, run_page_cap: 20, crawl_mode: 'headless' },
    schedule: {
      name: 'Morning listings',
      description: '',
      cron_expression: '0 4 * * *',
      timezone: 'Asia/Hong_Kong',
      initial_state: 'paused',
    },
  };
}

function review(inputFingerprint = 'review-fingerprint') {
  return {
    inputFingerprint,
    automationId: null,
    authoredScope: { mode: 'all' },
    resolvedScope: { query_target_count: 3 },
    listingWorkload: {
      query_target_count: 3,
      page_depth: 2,
      estimated_max_pages: 6,
      run_page_cap: 20,
      system_run_page_cap: 5000,
    },
    detailPreview: null,
    scheduleSummary: {
      human_summary: 'Daily at 04:00 Asia/Hong_Kong',
      next_run_at: '2026-07-22T20:00:00Z',
      timezone: 'Asia/Hong_Kong',
    },
    readiness: { status: 'ready', blockingErrors: [], capabilities: {} },
    warnings: [],
    before: null,
  };
}

function plan() {
  return {
    planId: 'plan-1',
    state: 'prepared',
    planFingerprint: 'plan-fingerprint',
    confirmationToken: 'one-time-token',
    expiresAt: '2099-07-21T00:00:00Z',
    detailTargetCount: 0,
    content: {
      resolved_scope: { query_target_count: 3 },
      listing_settings: { page_depth: 2, run_page_cap: 20 },
      detail_settings: null,
    },
    readiness: { status: 'ready', blockingErrors: [], capabilities: {} },
    targets: [],
  };
}

function automation() {
  return {
    id: 'automation-1',
    lifecycleState: 'paused',
    sourceSite: 'jobsdb',
    configuration: {
      name: 'Saved Automation',
      description: null,
      cron_expression: '0 4 * * *',
      timezone: 'Asia/Hong_Kong',
      scope: {
        source_site: 'jobsdb',
        mode: 'all',
        classification_ids: [],
      },
      listing_settings: { crawl_mode: 'headless', page_depth: 2, run_page_cap: 20 },
      detail_settings: null,
    },
  };
}

function storeDraft(id, value) {
  globalThis.sessionStorage.setItem(`${DRAFT_PREFIX}${id}`, JSON.stringify(value));
}

async function startCancellingConflict(id, interval) {
  storeDraft(id, { ...draft({ flow: 'one_off' }), intent: 'detail', execution: {
    backlog_kind: 'crawl_scope', limit_kind: 'stop_after', detail_run_cap: 10, crawl_mode: 'headless',
  } });
  api.prepareDispatchPlan.mockResolvedValueOnce({ ...plan(), readiness: {
    status: 'blocked', capabilities: {}, blockingErrors: [{ code: 'DETAIL_RUN_CONFLICT',
      message: 'A detail run is active.', context: { crawl_job_id: 'conflicting-task' } }],
  } }).mockResolvedValue(plan());
  api.cancelCrawlJob.mockResolvedValue({ status: 'cancelling' });
  const user = userEvent.setup();
  const view = render(<TaskControlWizard hash={`#scheduler/one-off/new?draft=${id}&source=jobsdb&step=review`} />);
  await user.click(await screen.findByRole('button', { name: 'Cancel conflicting run' }));
  await user.click(screen.getByRole('button', { name: 'Request cancellation' }));
  await screen.findByText(/is cancelling/);
  const scheduled = interval.mock.calls.filter(([callback, delay]) => delay === 1000 && callback.constructor.name === 'AsyncFunction');
  expect(scheduled).toHaveLength(1);
  return { user, view, poll: scheduled[0][0] };
}

describe('TaskControlWizard', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    globalThis.sessionStorage.clear();
    api.getSourceClassifications.mockResolvedValue(classifications);
  });

  it('reloads a successful empty catalog once and preserves the complete draft', async () => {
    const local = { ...draft({ sourceSite: 'offertoday', step: 'scope' }),
      scope: { mode: 'selected', classification_ids: ['offertoday:118000'] } };
    storeDraft('empty-reload', local);
    let resolve;
    api.getSourceClassifications.mockResolvedValueOnce({ sourceSite: 'offertoday', classifications: [] })
      .mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    render(<TaskControlWizard hash="#scheduler/automation/new?draft=empty-reload&source=offertoday&step=scope" />);
    await screen.findByText('No active major categories are available for this Source.');
    const reload = screen.getByRole('button', { name: 'Reload categories' });
    reload.focus();
    act(() => { reload.click(); reload.click(); });
    await waitFor(() => expect(api.getSourceClassifications).toHaveBeenCalledTimes(2));
    expect(reload).toHaveFocus(); expect(reload).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('status', { name: 'Source categories' })).toHaveTextContent('Refreshing major categories. Previous categories remain visible.');
    act(() => reload.click()); expect(api.getSourceClassifications).toHaveBeenCalledTimes(2);
    await act(async () => resolve(offertodayClassifications));
    expect(screen.getByRole('radio', { name: 'Information Technology' })).toBeChecked();
    expect(reload).toHaveAttribute('aria-disabled', 'false');
    expect(JSON.parse(sessionStorage.getItem(DRAFT_PREFIX + 'empty-reload'))).toMatchObject({
      scope: local.scope, execution: local.execution, schedule: local.schedule,
    });
    expect(api.reviewAutomation).not.toHaveBeenCalled(); expect(api.prepareDispatchPlan).not.toHaveBeenCalled();
    expect(api.createAutomation).not.toHaveBeenCalled(); expect(api.dispatchPlan).not.toHaveBeenCalled();
  });

  it('rejects duplicate category identities atomically and recovers through GET retry', async () => {
    const local = { ...draft({ sourceSite: 'offertoday', step: 'scope' }),
      scope: { mode: 'selected', classification_ids: ['offertoday:118000'] } };
    storeDraft('duplicate-catalog', local);
    api.getSourceClassifications.mockRejectedValueOnce(
      new ControlPayloadError('$.classifications[1].id', 'duplicate Source classification ID'),
    ).mockResolvedValueOnce(offertodayClassifications);

    render(<TaskControlWizard hash="#scheduler/automation/new?draft=duplicate-catalog&source=offertoday&step=scope" />);
    const alert = await screen.findByRole('alert', { name: 'Source category read' });
    expect(alert).toHaveTextContent('duplicate Source classification ID');
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(api.reviewAutomation).not.toHaveBeenCalled();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry loading categories' }));
    expect(await screen.findByRole('radio', { name: 'Information Technology' })).toBeChecked();
    expect(screen.queryByRole('alert', { name: 'Source category read' })).not.toBeInTheDocument();
    expect(api.getSourceClassifications).toHaveBeenCalledTimes(2);
    expect(api.reviewAutomation).not.toHaveBeenCalled();
    expect(api.prepareDispatchPlan).not.toHaveBeenCalled();
  });

  it('rejects malformed category active flags and recovers through GET retry', async () => {
    const local = { ...draft({ sourceSite: 'offertoday', step: 'scope' }),
      scope: { mode: 'selected', classification_ids: ['offertoday:118000'] } };
    storeDraft('malformed-active-catalog', local);
    api.getSourceClassifications.mockRejectedValueOnce(
      new ControlPayloadError('$.classifications[1].active', 'expected boolean'),
    ).mockResolvedValueOnce(offertodayClassifications);

    render(<TaskControlWizard hash="#scheduler/automation/new?draft=malformed-active-catalog&source=offertoday&step=scope" />);
    const alert = await screen.findByRole('alert', { name: 'Source category read' });
    expect(alert).toHaveTextContent('expected boolean');
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(api.reviewAutomation).not.toHaveBeenCalled();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry loading categories' }));
    expect(await screen.findByRole('radio', { name: 'Information Technology' })).toBeChecked();
    expect(screen.queryByRole('alert', { name: 'Source category read' })).not.toBeInTheDocument();
    expect(api.getSourceClassifications).toHaveBeenCalledTimes(2);
    expect(api.reviewAutomation).not.toHaveBeenCalled();
  });

  it('retains the accepted category snapshot when a refresh contains malformed active flags', async () => {
    const user = userEvent.setup();
    const local = { ...draft({ sourceSite: 'offertoday', step: 'scope' }),
      scope: { mode: 'selected', classification_ids: ['offertoday:118000'] } };
    storeDraft('malformed-active-refresh', local);
    api.getSourceClassifications.mockResolvedValueOnce(offertodayClassifications)
      .mockRejectedValueOnce(
        new ControlPayloadError('$.classifications[1].active', 'expected boolean'),
      ).mockResolvedValueOnce(offertodayClassifications);

    render(<TaskControlWizard hash="#scheduler/automation/new?draft=malformed-active-refresh&source=offertoday&step=scope" />);
    const original = await screen.findByRole('radio', { name: 'Information Technology' });
    expect(original).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Reload categories' }));
    await screen.findByRole('alert', { name: 'Source category read' });
    expect(screen.getByRole('radio', { name: 'Information Technology' })).toBeChecked();
    expect(screen.queryByRole('radio', { name: 'Conflicting malformed category' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Retry loading categories' }));
    await waitFor(() => expect(screen.queryByRole('alert', { name: 'Source category read' })).not.toBeInTheDocument());
    expect(screen.getByRole('radio', { name: 'Information Technology' })).toBeChecked();
    expect(api.getSourceClassifications).toHaveBeenCalledTimes(3);
    expect(api.reviewAutomation).not.toHaveBeenCalled();
  });

  it('retains the accepted category snapshot when a refresh contains duplicate IDs', async () => {
    const user = userEvent.setup();
    const local = { ...draft({ sourceSite: 'offertoday', step: 'scope' }),
      scope: { mode: 'selected', classification_ids: ['offertoday:118000'] } };
    storeDraft('duplicate-refresh', local);
    api.getSourceClassifications.mockResolvedValueOnce(offertodayClassifications)
      .mockRejectedValueOnce(
        new ControlPayloadError('$.classifications[1].id', 'duplicate Source classification ID'),
      ).mockResolvedValueOnce(offertodayClassifications);

    render(<TaskControlWizard hash="#scheduler/automation/new?draft=duplicate-refresh&source=offertoday&step=scope" />);
    const original = await screen.findByRole('radio', { name: 'Information Technology' });
    expect(original).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Reload categories' }));
    await screen.findByRole('alert', { name: 'Source category read' });
    expect(screen.getByRole('radio', { name: 'Information Technology' })).toBeChecked();
    expect(screen.queryByRole('radio', { name: 'Conflicting duplicate' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Retry loading categories' }));
    await waitFor(() => expect(screen.queryByRole('alert', { name: 'Source category read' })).not.toBeInTheDocument());
    expect(screen.getByRole('radio', { name: 'Information Technology' })).toBeChecked();
    expect(api.getSourceClassifications).toHaveBeenCalledTimes(3);
    expect(api.reviewAutomation).not.toHaveBeenCalled();
  });

  it('retains local search, selected categories and configuration after a failed refresh and retries only GET', async () => {
    const user = userEvent.setup();
    const local = { ...draft({ sourceSite: 'offertoday', step: 'scope' }),
      scope: { mode: 'selected', classification_ids: ['offertoday:118000'] } };
    storeDraft('retained-reload', local);
    api.getSourceClassifications.mockResolvedValueOnce(offertodayClassifications)
      .mockRejectedValueOnce(new ApiRequestError('Category refresh unavailable.', { status: 503, requestId: 'refresh-category-id' }))
      .mockResolvedValueOnce(offertodayClassifications);
    render(<TaskControlWizard hash="#scheduler/automation/new?draft=retained-reload&source=offertoday&step=scope" />);
    await screen.findByRole('radio', { name: 'Information Technology' });
    await user.type(screen.getByRole('textbox', { name: 'Search categories' }), 'Information');
    await user.click(screen.getByRole('button', { name: 'Reload categories' }));
    await screen.findByText('refresh-category-id');
    expect(screen.getByRole('status', { name: 'Source categories' })).toHaveTextContent('Previous major categories are still shown. Retry loading categories to check for updates.');
    expect(screen.getByRole('radio', { name: 'Information Technology' })).toBeChecked();
    expect(screen.getByRole('textbox', { name: 'Search categories' })).toHaveValue('Information');
    await user.click(screen.getByRole('button', { name: 'Retry loading categories' }));
    await waitFor(() => expect(screen.queryByRole('alert', { name: 'Source category read' })).not.toBeInTheDocument());
    expect(api.getSourceClassifications).toHaveBeenCalledTimes(3);
    expect(screen.getByRole('textbox', { name: 'Search categories' })).toHaveValue('Information');
    expect(JSON.parse(sessionStorage.getItem(DRAFT_PREFIX + 'retained-reload'))).toMatchObject({
      scope: local.scope, execution: local.execution, schedule: local.schedule,
    });
    expect(api.reviewAutomation).not.toHaveBeenCalled(); expect(api.updateAutomation).not.toHaveBeenCalled();
  });

  it.each(['resolve', 'reject'])('ignores old draft %s and finally while a newer category read is pending', async outcome => {
    const local = { ...draft({ sourceSite: 'offertoday', step: 'scope' }),
      scope: { mode: 'selected', classification_ids: ['offertoday:118000'] } };
    storeDraft('read-old', local); storeDraft('read-new', { ...local, schedule: { ...local.schedule, name: 'New draft' } });
    let oldResolve, oldReject, newResolve;
    api.getSourceClassifications.mockImplementationOnce(() => new Promise((resolve, reject) => { oldResolve = resolve; oldReject = reject; }))
      .mockImplementationOnce(() => new Promise(resolve => { newResolve = resolve; }));
    const view = render(<TaskControlWizard hash="#scheduler/automation/new?draft=read-old&source=offertoday&step=scope" />);
    await waitFor(() => expect(api.getSourceClassifications).toHaveBeenCalledTimes(1));
    const oldSignal = api.getSourceClassifications.mock.calls[0][1].signal;
    view.rerender(<TaskControlWizard hash="#scheduler/automation/new?draft=read-new&source=offertoday&step=scope" />);
    await waitFor(() => expect(api.getSourceClassifications).toHaveBeenCalledTimes(2));
    expect(oldSignal.aborted).toBe(true);
    await act(async () => outcome === 'resolve' ? oldResolve(offertodayClassifications) : oldReject(new Error('Obsolete catalog failure')));
    expect(screen.getByRole('status', { name: 'Source categories' })).toHaveTextContent('Loading major categories…');
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.queryByText('Obsolete catalog failure')).not.toBeInTheDocument();
    act(() => screen.getByRole('button', { name: 'Reload categories' }).click());
    expect(api.getSourceClassifications).toHaveBeenCalledTimes(2);
    await act(async () => newResolve(offertodayClassifications));
    expect(screen.getByRole('radio', { name: 'Information Technology' })).toBeChecked();
    expect(JSON.parse(sessionStorage.getItem(DRAFT_PREFIX + 'read-new')).schedule.name).toBe('New draft');
  });

  it('diagnostics: category read copy preserves the scope draft and its explicit GET retry clears the ID', async () => {
    const user = userEvent.setup(), copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    const saved = draft({ step: 'scope' }); storeDraft('category-diagnostic', saved);
    api.getSourceClassifications.mockRejectedValueOnce(new ApiRequestError('Categories unavailable.', { status: 503, requestId: 'category-id' }));
    render(<TaskControlWizard hash="#scheduler/automation/new?draft=category-diagnostic&source=jobsdb&step=scope" />);
    await screen.findByText('category-id');
    const alert = screen.getByRole('alert', { name: 'Source category read' });
    await user.click(within(alert).getByRole('button', { name: 'Copy diagnostic ID' }));
    expect(copy).toHaveBeenCalledWith('category-id');
    expect(api.getSourceClassifications).toHaveBeenCalledTimes(1);
    expect(api.reviewAutomation).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Retry loading categories' }));
    await screen.findByRole('button', { name: 'All major categories' });
    expect(screen.queryByText('category-id')).not.toBeInTheDocument();
    expect(JSON.parse(sessionStorage.getItem(DRAFT_PREFIX + 'category-diagnostic'))).toMatchObject({ scope: saved.scope, execution: saved.execution });
  });

  it('diagnostics: independent Automation/category reads keep the other diagnostic and restore the exact local edit', async () => {
    const user = userEvent.setup(), copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    const local = { ...draft({ step: 'scope' }), mode: 'edit', automation_id: 'automation-1' };
    local.schedule.name = 'Unsaved schedule 中文'; storeDraft('edit-diagnostics', local);
    api.getSourceClassifications.mockRejectedValueOnce(new ApiRequestError('Category read unavailable.', { status: 503, requestId: 'category-independent' }));
    api.getAutomation.mockRejectedValueOnce(new ApiRequestError('Automation read unavailable.', { status: 503, requestId: 'automation-independent' })).mockResolvedValue(automation());
    render(<TaskControlWizard hash="#scheduler/automation/automation-1/edit?draft=edit-diagnostics&source=jobsdb&step=scope" />);
    await screen.findByText('automation-independent'); await screen.findByText('category-independent');
    const categories = screen.getByRole('alert', { name: 'Source category read' });
    const saved = screen.getByRole('alert', { name: 'Saved Automation read' });
    await user.click(within(categories).getByRole('button', { name: 'Copy diagnostic ID' }));
    await user.click(within(saved).getByRole('button', { name: 'Copy diagnostic ID' }));
    expect(copy.mock.calls.map(([id]) => id)).toEqual(['category-independent', 'automation-independent']);
    expect(api.getSourceClassifications).toHaveBeenCalledTimes(1); expect(api.getAutomation).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Retry loading Automation' }));
    await waitFor(() => expect(screen.queryByText('automation-independent')).not.toBeInTheDocument());
    expect(within(categories).getByText('category-independent')).toBeInTheDocument();
    expect(within(categories).getByText('Copied')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry loading categories' }));
    await screen.findByRole('button', { name: 'All major categories' });
    expect(screen.queryByRole('button', { name: 'Copy diagnostic ID' })).not.toBeInTheDocument();
    expect(JSON.parse(sessionStorage.getItem(DRAFT_PREFIX + 'edit-diagnostics'))).toMatchObject({ schedule: { name: 'Unsaved schedule 中文' }, scope: local.scope });
    expect(api.updateAutomation).not.toHaveBeenCalled();
  });

  it.each(['automation', 'one_off'])('diagnostics: %s authority copy never rereviews and replacement resets feedback', async flow => {
    const user = userEvent.setup(), copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    storeDraft('authority-diagnostic', draft({ flow }));
    const request = flow === 'automation' ? api.reviewAutomation : api.prepareDispatchPlan;
    request.mockRejectedValueOnce(new ApiRequestError('First review failure.', { status: 503, requestId: 'authority-first' }))
      .mockRejectedValueOnce(new ApiRequestError('Second review failure.', { status: 503, requestId: 'authority-second' }))
      .mockResolvedValue(flow === 'automation' ? review() : plan());
    render(<TaskControlWizard hash={'#scheduler/' + (flow === 'automation' ? 'automation' : 'one-off') + '/new?draft=authority-diagnostic&source=jobsdb&step=review'} />);
    await screen.findByText('authority-first');
    const alert = screen.getByRole('alert', { name: flow === 'automation' ? 'Automation review' : 'Dispatch Plan preparation' });
    await user.click(within(alert).getByRole('button', { name: 'Copy diagnostic ID' }));
    expect(request).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Refresh review' }));
    await screen.findByText('authority-second');
    expect(screen.queryByText('authority-first')).not.toBeInTheDocument();
    const replacement = screen.getByRole('alert', { name: flow === 'automation' ? 'Automation review' : 'Dispatch Plan preparation' });
    expect(within(replacement).queryByText('Copied')).not.toBeInTheDocument();
    const button = within(replacement).getByRole('button', { name: 'Copy diagnostic ID' });
    button.focus(); await user.keyboard('{Enter}');
    expect(copy.mock.calls.map(([id]) => id)).toEqual(['authority-first', 'authority-second']);
    expect(request).toHaveBeenCalledTimes(2);
    await user.click(screen.getByRole('button', { name: 'Refresh review' }));
    await waitFor(() => expect(screen.getByRole('button', { name: flow === 'automation' ? 'Save reviewed Automation' : 'Confirm and start' })).toBeEnabled());
    expect(screen.queryByRole('button', { name: 'Copy diagnostic ID' })).not.toBeInTheDocument();
    expect(api.createAutomation).not.toHaveBeenCalled(); expect(api.dispatchPlan).not.toHaveBeenCalled();
  });

  it.each(['create', 'update', 'dispatch'])('diagnostics: %s failure copy preserves authority until explicit refresh and resubmission', async kind => {
    const user = userEvent.setup(), copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    const flow = kind === 'dispatch' ? 'one_off' : 'automation';
    const saved = draft({ flow });
    if (kind === 'update') { saved.mode = 'edit'; saved.automation_id = 'automation-1'; }
    storeDraft('mutation-diagnostic', saved); api.getAutomation.mockResolvedValue(automation());
    api.reviewAutomation.mockResolvedValueOnce(review('old-review')).mockResolvedValue(review('fresh-review'));
    api.prepareDispatchPlan.mockResolvedValueOnce(plan()).mockResolvedValue({ ...plan(), planId: 'fresh-plan', planFingerprint: 'fresh-fingerprint', confirmationToken: 'fresh-token' });
    const request = kind === 'dispatch' ? api.dispatchPlan : kind === 'update' ? api.updateAutomation : api.createAutomation;
    request.mockRejectedValueOnce(new ApiRequestError('Authority changed.', { status: 409, requestId: 'mutation-' + kind,
      code: kind === 'dispatch' ? 'DISPATCH_PLAN_STALE' : 'AUTOMATION_REVIEW_STALE' }))
      .mockResolvedValue(kind === 'dispatch' ? { crawlJobId: 'fresh-task' } : { id: 'automation-1' });
    const hash = kind === 'update' ? '#scheduler/automation/automation-1/edit' : '#scheduler/' + (flow === 'automation' ? 'automation' : 'one-off') + '/new';
    render(<TaskControlWizard hash={hash + '?draft=mutation-diagnostic&source=jobsdb&step=review'} />);
    const action = screen.getByRole('button', { name: kind === 'dispatch' ? 'Confirm and start' : 'Save reviewed Automation' });
    await waitFor(() => expect(action).toBeEnabled()); await user.click(action);
    await screen.findByText('mutation-' + kind);
    const alert = screen.getByRole('alert', { name: 'Task setup operation' });
    expect(alert).toHaveTextContent('Refresh the server review before retrying.');
    await user.click(within(alert).getByRole('button', { name: 'Copy diagnostic ID' }));
    expect(copy).toHaveBeenCalledWith('mutation-' + kind); expect(request).toHaveBeenCalledTimes(1);
    expect(JSON.parse(sessionStorage.getItem(DRAFT_PREFIX + 'mutation-diagnostic'))).toMatchObject({ schedule: { name: 'Morning listings' }, execution: saved.execution });
    await user.click(screen.getByRole('button', { name: 'Refresh review' }));
    await waitFor(() => expect(action).toBeEnabled());
    expect(screen.queryByText('mutation-' + kind)).not.toBeInTheDocument();
    await user.click(action);
    await screen.findByRole('heading', { name: kind === 'dispatch' ? 'Run request accepted.' : 'Automation saved.' });
    expect(request).toHaveBeenCalledTimes(2);
    if (kind === 'dispatch') expect(request).toHaveBeenLastCalledWith('fresh-plan', 'fresh-token', 'fresh-fingerprint');
    else expect(request.mock.calls[1].at(-1)).toMatchObject({ review_fingerprint: 'fresh-review', configuration: { name: 'Morning listings' } });
  });

  it('diagnostics: authority failure after editing cannot publish an obsolete ID or replace later values', async () => {
    let reject;
    const user = userEvent.setup(); storeDraft('obsolete-authority', draft());
    api.reviewAutomation.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
    render(<TaskControlWizard hash="#scheduler/automation/new?draft=obsolete-authority&source=jobsdb&step=review" />);
    await waitFor(() => expect(api.reviewAutomation).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole('button', { name: 'Edit configuration' }));
    fireEvent.change(screen.getByLabelText('Run Page Cap'), { target: { value: '37' } });
    await act(async () => reject(new ApiRequestError('Old review unavailable.', { status: 503, requestId: 'obsolete-authority-id' })));
    expect(screen.queryByText('obsolete-authority-id')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Run Page Cap')).toHaveValue(37);
    expect(api.createAutomation).not.toHaveBeenCalled();
  });

  it('diagnostics: conflict-state read copy never repeats cancellation and clears after acknowledged recovery', async () => {
    const interval = vi.spyOn(window, 'setInterval').mockReturnValue(0);
    const user = userEvent.setup(), copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    storeDraft('conflict-diagnostic', { ...draft({ flow: 'one_off' }), intent: 'detail',
      execution: { backlog_kind: 'crawl_scope', limit_kind: 'stop_after', detail_run_cap: 10, crawl_mode: 'headless' } });
    api.prepareDispatchPlan.mockResolvedValueOnce({ ...plan(), readiness: { status: 'blocked', capabilities: {}, blockingErrors: [
      { code: 'DETAIL_RUN_CONFLICT', message: 'A detail run is active.', context: { crawl_job_id: 'conflicting-task' } }] } })
      .mockResolvedValue(plan());
    api.cancelCrawlJob.mockResolvedValue({ status: 'cancelling' });
    api.getCrawlJob.mockRejectedValueOnce(new ApiRequestError('Conflict status unavailable.', { status: 503, requestId: 'conflict-state-id' }))
      .mockResolvedValueOnce({ id: 'conflicting-task', status: 'cancelled' });
    try {
      render(<TaskControlWizard hash="#scheduler/one-off/new?draft=conflict-diagnostic&source=jobsdb&step=review" />);
      await user.click(await screen.findByRole('button', { name: 'Cancel conflicting run' }));
      await user.click(screen.getByRole('button', { name: 'Request cancellation' }));
      await screen.findByText(/is cancelling/);
      // Own the scheduled clock and poll instead of racing real one-second work.
      const scheduled = interval.mock.calls.map(([callback]) => callback);
      const poll = async () => { for (const callback of scheduled) await callback(); };
      await act(async () => poll()); await screen.findByText('conflict-state-id');
      const alert = screen.getByRole('alert', { name: 'Conflicting run status read' });
      await user.click(within(alert).getByRole('button', { name: 'Copy diagnostic ID' }));
      expect(copy).toHaveBeenCalledWith('conflict-state-id');
      expect(api.getCrawlJob).toHaveBeenCalledTimes(1); expect(api.cancelCrawlJob).toHaveBeenCalledTimes(1);
      expect(api.prepareDispatchPlan).toHaveBeenCalledTimes(1);
      await act(async () => poll());
      await waitFor(() => expect(api.prepareDispatchPlan).toHaveBeenCalledTimes(2));
      expect(screen.queryByText('conflict-state-id')).not.toBeInTheDocument();
      expect(api.cancelCrawlJob).toHaveBeenCalledTimes(1); expect(api.dispatchPlan).not.toHaveBeenCalled();
    } finally { interval.mockRestore(); }
  });

  it('poll ownership: skips pending ticks and releases failed reads for acknowledged recovery', async () => {
    const interval = vi.spyOn(window, 'setInterval').mockReturnValue(0);
    let resolveRead, rejectRead, first, view;
    const held = new Promise((resolve, reject) => { resolveRead = resolve; rejectRead = reject; });
    api.getCrawlJob.mockImplementation(() => held);
    try {
      const started = await startCancellingConflict('slow-conflict', interval); view = started.view;
      act(() => { first = started.poll(); });
      await act(async () => { void started.poll(); void started.poll(); });
      expect(api.getCrawlJob).toHaveBeenCalledTimes(1);
      expect(api.getCrawlJob.mock.calls[0][1].signal.aborted).toBe(false);
      expect(api.cancelCrawlJob).toHaveBeenCalledTimes(1); expect(api.prepareDispatchPlan).toHaveBeenCalledTimes(1);
      await act(async () => { rejectRead(new ApiRequestError('Slow status failed.', { status: 503, requestId: 'slow-status-id' })); await first; });
      await screen.findByText('slow-status-id');
      api.getCrawlJob.mockResolvedValueOnce({ id: 'conflicting-task', status: 'cancelling' })
        .mockResolvedValueOnce({ id: 'conflicting-task', status: 'cancelled' });
      await act(async () => started.poll());
      expect(api.getCrawlJob).toHaveBeenCalledTimes(2); expect(api.prepareDispatchPlan).toHaveBeenCalledTimes(1);
      expect(screen.queryByText('slow-status-id')).not.toBeInTheDocument();
      await act(async () => started.poll());
      await waitFor(() => expect(api.prepareDispatchPlan).toHaveBeenCalledTimes(2));
      expect(api.getCrawlJob).toHaveBeenCalledTimes(3); expect(api.cancelCrawlJob).toHaveBeenCalledTimes(1);
      expect(api.dispatchPlan).not.toHaveBeenCalled();
    } finally {
      resolveRead({ id: 'conflicting-task', status: 'cancelling' });
      if (first) await act(async () => first);
      view?.unmount(); interval.mockRestore();
    }
  });

  it('poll ownership: clears a recovered nonterminal read error without claiming cancellation', async () => {
    const interval = vi.spyOn(window, 'setInterval').mockReturnValue(0);
    let view;
    api.getCrawlJob.mockRejectedValueOnce(new ApiRequestError('Status unavailable.', { status: 503, requestId: 'pending-status-id' }))
      .mockResolvedValueOnce({ id: 'conflicting-task', status: 'running' });
    try {
      const started = await startCancellingConflict('pending-recovery', interval); view = started.view;
      await act(async () => started.poll()); await screen.findByText('pending-status-id');
      await act(async () => started.poll());
      expect(screen.queryByRole('alert', { name: 'Conflicting run status read' })).not.toBeInTheDocument();
      expect(screen.getByText(/is cancelling/)).toBeInTheDocument();
      expect(api.getCrawlJob).toHaveBeenCalledTimes(2); expect(api.cancelCrawlJob).toHaveBeenCalledTimes(1);
      expect(api.prepareDispatchPlan).toHaveBeenCalledTimes(1); expect(api.dispatchPlan).not.toHaveBeenCalled();
    } finally { view?.unmount(); interval.mockRestore(); }
  });

  it.each(['draft edit', 'unmount'])('poll ownership: excludes queued ticks and old cancelled results after %s', async departure => {
    const interval = vi.spyOn(window, 'setInterval').mockReturnValue(0);
    let resolveRead, first, view;
    const held = new Promise(resolve => { resolveRead = resolve; });
    api.getCrawlJob.mockImplementation(() => held);
    try {
      const started = await startCancellingConflict('departed-conflict', interval); view = started.view;
      act(() => { first = started.poll(); });
      const signal = api.getCrawlJob.mock.calls[0][1].signal;
      if (departure === 'unmount') view.unmount();
      else {
        await started.user.click(screen.getByRole('button', { name: 'Edit configuration' }));
        fireEvent.change(screen.getByLabelText('Detail Run Cap'), { target: { value: '17' } });
      }
      expect(signal.aborted).toBe(true);
      await act(async () => { resolveRead({ id: 'conflicting-task', status: 'cancelled' }); await first; });
      await act(async () => started.poll());
      expect(api.getCrawlJob).toHaveBeenCalledTimes(1); expect(api.prepareDispatchPlan).toHaveBeenCalledTimes(1);
      expect(api.cancelCrawlJob).toHaveBeenCalledTimes(1); expect(api.dispatchPlan).not.toHaveBeenCalled();
      if (departure === 'draft edit') expect(screen.getByLabelText('Detail Run Cap')).toHaveValue(17);
    } finally {
      resolveRead({ id: 'conflicting-task', status: 'cancelling' });
      if (first) await act(async () => first);
      view?.unmount(); interval.mockRestore();
    }
  });

  it('poll ownership: replacing a conflict gives the new task its own pending read', async () => {
    const interval = vi.spyOn(window, 'setInterval').mockReturnValue(0);
    let resolveOld, resolveCurrent, oldRead, currentRead, view;
    const oldHeld = new Promise(resolve => { resolveOld = resolve; });
    const currentHeld = new Promise(resolve => { resolveCurrent = resolve; });
    api.getCrawlJob.mockImplementationOnce(() => oldHeld).mockImplementationOnce(() => currentHeld);
    try {
      const started = await startCancellingConflict('replaced-conflict', interval); view = started.view;
      act(() => { oldRead = started.poll(); });
      const oldSignal = api.getCrawlJob.mock.calls[0][1].signal;
      api.prepareDispatchPlan.mockResolvedValueOnce({ ...plan(), readiness: {
        status: 'blocked', capabilities: {}, blockingErrors: [{ code: 'DETAIL_RUN_CONFLICT',
          message: 'Another detail run is active.', context: { crawl_job_id: 'replacement-task' } }],
      } });
      await started.user.click(screen.getByRole('button', { name: 'Refresh review' }));
      await started.user.click(await screen.findByRole('button', { name: 'Cancel conflicting run' }));
      await started.user.click(screen.getByRole('button', { name: 'Request cancellation' }));
      await screen.findByText(/is cancelling/);
      const polls = interval.mock.calls.filter(([callback, delay]) => delay === 1000 && callback.constructor.name === 'AsyncFunction');
      expect(polls).toHaveLength(2); expect(oldSignal.aborted).toBe(true);
      act(() => { currentRead = polls[1][0](); });
      expect(api.getCrawlJob.mock.calls[1][0]).toBe('replacement-task');
      const currentSignal = api.getCrawlJob.mock.calls[1][1].signal;
      expect(currentSignal).not.toBe(oldSignal); expect(currentSignal.aborted).toBe(false);
      await act(async () => { resolveOld({ id: 'conflicting-task', status: 'cancelled' }); await oldRead; });
      await act(async () => { void started.poll(); void polls[1][0](); });
      expect(api.getCrawlJob).toHaveBeenCalledTimes(2); expect(api.prepareDispatchPlan).toHaveBeenCalledTimes(2);
      await act(async () => { resolveCurrent({ id: 'replacement-task', status: 'cancelled' }); await currentRead; });
      await waitFor(() => expect(api.prepareDispatchPlan).toHaveBeenCalledTimes(3));
      expect(api.cancelCrawlJob.mock.calls.map(([id]) => id)).toEqual(['conflicting-task', 'replacement-task']);
      expect(api.dispatchPlan).not.toHaveBeenCalled();
    } finally {
      resolveOld({ id: 'conflicting-task', status: 'cancelling' });
      resolveCurrent({ id: 'replacement-task', status: 'cancelling' });
      if (oldRead) await act(async () => oldRead);
      if (currentRead) await act(async () => currentRead);
      view?.unmount(); interval.mockRestore();
    }
  });

  it('poll ownership: an obsolete failed read cannot publish an error into an edited draft', async () => {
    const interval = vi.spyOn(window, 'setInterval').mockReturnValue(0);
    let rejectRead, first, view;
    const held = new Promise((_, reject) => { rejectRead = reject; });
    api.getCrawlJob.mockImplementation(() => held);
    try {
      const started = await startCancellingConflict('obsolete-status-error', interval); view = started.view;
      act(() => { first = started.poll(); });
      await started.user.click(screen.getByRole('button', { name: 'Edit configuration' }));
      fireEvent.change(screen.getByLabelText('Detail Run Cap'), { target: { value: '23' } });
      await act(async () => { rejectRead(new ApiRequestError('Old read failed.', { status: 503, requestId: 'old-status-id' })); await first; });
      expect(screen.queryByText('old-status-id')).not.toBeInTheDocument();
      expect(screen.getByLabelText('Detail Run Cap')).toHaveValue(23);
      expect(api.prepareDispatchPlan).toHaveBeenCalledTimes(1); expect(api.cancelCrawlJob).toHaveBeenCalledTimes(1);
    } finally { view?.unmount(); interval.mockRestore(); }
  });

  it('diagnostics: errors with no supplied ID keep readable messages without inventing copy actions', async () => {
    const user = userEvent.setup(); storeDraft('plain-diagnostic', draft());
    api.getSourceClassifications.mockRejectedValueOnce(new Error('Plain category failure.'));
    api.reviewAutomation.mockRejectedValue(new Error('Plain review failure.'));
    const view = render(<TaskControlWizard hash="#scheduler/automation/new?draft=plain-diagnostic&source=jobsdb&step=review" />);
    await screen.findByText('Plain category failure.');
    expect(screen.queryByRole('button', { name: 'Copy diagnostic ID' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Edit scope' }));
    view.rerender(<TaskControlWizard hash="#scheduler/automation/new?draft=plain-diagnostic&source=jobsdb&step=scope" />);
    await user.click(screen.getByRole('button', { name: 'Retry loading categories' }));
    await screen.findByRole('button', { name: 'All major categories' });
    expect(screen.queryByText(/Diagnostic ID:/)).not.toBeInTheDocument();
  });

  it('rejects malformed readiness containers and recovers with an explicit review retry', async () => {
    const user = userEvent.setup(); storeDraft('readiness-container', draft());
    api.reviewAutomation.mockRejectedValueOnce(
      new ControlPayloadError('$.readiness.capabilities', 'expected object'),
    ).mockResolvedValueOnce(review());

    render(<TaskControlWizard hash="#scheduler/automation/new?draft=readiness-container&source=jobsdb&step=review" />);
    const alert = await screen.findByRole('alert', { name: 'Automation review' });
    expect(alert).toHaveTextContent('expected object');
    expect(screen.queryByRole('button', { name: 'Save reviewed Automation' })).not.toBeEnabled();
    expect(api.reviewAutomation).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Refresh review', exact: true }));
    expect(await screen.findByRole('heading', { name: 'Work to schedule', exact: true })).toBeInTheDocument();
    expect(screen.queryByRole('alert', { name: 'Automation review' })).not.toBeInTheDocument();
    expect(api.reviewAutomation).toHaveBeenCalledTimes(2);
  });

  it('saves an Automation only with the exact current server review fingerprint', async () => {
    storeDraft('automation-draft', draft());
    api.reviewAutomation.mockResolvedValue(review('server-review-fingerprint'));
    api.createAutomation.mockResolvedValue({ id: 'automation-1' });
    api.getAutomation.mockResolvedValue(automation());
    const user = userEvent.setup();

    render(<TaskControlWizard hash="#scheduler/automation/new?draft=automation-draft&source=jobsdb" />);

    const save = await screen.findByRole('button', { name: 'Save reviewed Automation' });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
    await waitFor(() => expect(api.createAutomation).toHaveBeenCalledTimes(1));
    expect(api.getAutomation).toHaveBeenCalledWith('automation-1');
    expect(api.createAutomation.mock.calls[0][0]).toMatchObject({
      review_fingerprint: 'server-review-fingerprint',
      initial_state: 'paused',
      configuration: {
        name: 'Morning listings',
        scope: { source_site: 'jobsdb', mode: 'all', classification_ids: [] },
      },
    });
  });

  it('dispatches the exact prepared plan authority and suppresses duplicate submit', async () => {
    storeDraft('one-off-draft', draft({ flow: 'one_off' }));
    api.prepareDispatchPlan.mockResolvedValue(plan());
    let finishDispatch;
    api.dispatchPlan.mockImplementation(() => new Promise((resolve) => { finishDispatch = resolve; }));

    render(<TaskControlWizard hash="#scheduler/one-off/new?draft=one-off-draft&source=jobsdb" />);

    const confirm = await screen.findByRole('button', { name: 'Confirm and start' });
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(api.dispatchPlan).toHaveBeenCalledTimes(1);
    expect(api.dispatchPlan).toHaveBeenCalledWith('plan-1', 'one-time-token', 'plan-fingerprint');

    finishDispatch({ crawlJobId: 'crawl-job-1' });
    expect(await screen.findByText('Run request accepted.')).toBeInTheDocument();
  });

  it('allows an explicit headless execution mode for CTgoodjobs', async () => {
    const ctClassifications = {
      sourceSite: 'ctgoodjobs',
      classifications: [],
    };
    api.getSourceClassifications.mockResolvedValue(ctClassifications);
    storeDraft('ct-draft', draft({ sourceSite: 'ctgoodjobs', step: 'execution' }));

    render(<TaskControlWizard hash="#scheduler/automation/new?draft=ct-draft&source=ctgoodjobs" />);

    const mode = await screen.findByLabelText('Crawl mode');
    expect(mode).toHaveValue('headless');
    fireEvent.change(mode, { target: { value: 'headed' } });
    expect(mode).toHaveValue('headed');
    fireEvent.change(mode, { target: { value: 'headless' } });
    expect(mode).toHaveValue('headless');
    expect(screen.getByText(/Headless is supported for automatic runs/)).toBeInTheDocument();
  });

  it('loads OfferToday major categories after the draft URL becomes stable', async () => {
    let resolveClassifications;
    api.getSourceClassifications.mockImplementation(() => new Promise((resolve) => {
      resolveClassifications = resolve;
    }));
    const { rerender } = render(<TaskControlWizard hash="#scheduler/one-off/new?source=offertoday&step=scope" />);

    rerender(<TaskControlWizard hash="#scheduler/one-off/new?source=offertoday&draft=offertoday-draft&step=scope" />);

    await waitFor(() => expect(api.getSourceClassifications).toHaveBeenCalledTimes(1));
    expect(screen.getByText('Loading major categories…')).toBeInTheDocument();
    resolveClassifications(offertodayClassifications);

    expect(screen.queryByRole('button', { name: 'All major categories' })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Choose one major category' }));
    const informationTechnology = screen.getByRole('radio', { name: 'Information Technology' });
    const sales = screen.getByRole('radio', { name: 'Sales' });
    await userEvent.click(informationTechnology);
    expect(informationTechnology).toBeChecked();
    await userEvent.click(sales);
    expect(sales).toBeChecked();
    expect(informationTechnology).not.toBeChecked();
  });

  it('keeps the scope step actionable when the category request fails', async () => {
    api.getSourceClassifications
      .mockRejectedValueOnce(new Error('Categories unavailable'))
      .mockResolvedValueOnce(offertodayClassifications);
    storeDraft('offertoday-error-draft', draft({ flow: 'one_off', sourceSite: 'offertoday', step: 'scope' }));
    const user = userEvent.setup();

    render(<TaskControlWizard hash="#scheduler/one-off/new?source=offertoday&draft=offertoday-error-draft&step=scope" />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Categories unavailable');
    await user.click(screen.getByRole('button', { name: 'Retry loading categories' }));
    expect(await screen.findByRole('button', { name: 'Choose one major category' })).toBeInTheDocument();
  });

  it('shows editable OfferToday limits and delegates adaptive workload to review', async () => {
    const offerDraft = {
      ...draft({ flow: 'one_off', sourceSite: 'offertoday', step: 'execution' }),
      scope: { mode: 'selected', classification_ids: ['offertoday:118000'] },
      execution: { page_depth: 100, run_page_cap: 3600, crawl_mode: 'headless' },
    };
    storeDraft('offertoday-execution', offerDraft);
    api.getSourceClassifications.mockResolvedValue(offertodayClassifications);

    render(<TaskControlWizard hash="#scheduler/one-off/new?source=offertoday&draft=offertoday-execution&step=execution" />);

    const depth = await screen.findByLabelText('Page Depth per Query Target');
    expect(depth).toHaveValue(100);
    expect(depth).not.toHaveAttribute('max');
    expect(screen.getByText(/Server review resolves the current root/)).toBeInTheDocument();
    fireEvent.change(depth, { target: { value: '101' } });
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
  });

  it('keeps the recoverable draft when the server rejects stale review authority', async () => {
    const savedDraft = draft();
    storeDraft('stale-draft', savedDraft);
    api.reviewAutomation.mockRejectedValue(new ApiRequestError('Review is stale', {
      code: 'AUTOMATION_REVIEW_STALE',
    }));

    render(<TaskControlWizard hash="#scheduler/automation/new?draft=stale-draft&source=jobsdb" />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Review is stale');
    expect(screen.getByRole('button', { name: 'Refresh review' })).toBeInTheDocument();
    expect(JSON.parse(globalThis.sessionStorage.getItem(`${DRAFT_PREFIX}stale-draft`))).toMatchObject({
      intent: 'listing',
      scope: { mode: 'all' },
      execution: { page_depth: 2, run_page_cap: 20 },
    });
  });

  it('moves focus into a confirmation dialog and restores it on Escape', async () => {
    storeDraft('focus-draft', draft({ step: 'execution' }));
    const user = userEvent.setup();
    render(<TaskControlWizard hash="#scheduler/automation/new?draft=focus-draft&source=jobsdb&step=execution" />);

    const trigger = screen.getByRole('button', { name: 'Discard draft' });
    await user.click(trigger);
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('opens Run with changes as a separate One-off draft without mutating the Automation', async () => {
    api.getAutomation.mockResolvedValue(automation());
    api.prepareDispatchPlan.mockResolvedValue(plan());
    const user = userEvent.setup();
    render(<TaskControlWizard hash="#scheduler/run/automation-1/review?draft=run-draft&source=jobsdb&step=review" />);

    await user.click(await screen.findByRole('button', { name: /Run with changes/ }));

    const stored = Array.from({ length: globalThis.sessionStorage.length }, (_, index) => globalThis.sessionStorage.key(index))
      .filter((key) => key?.startsWith(DRAFT_PREFIX))
      .map((key) => JSON.parse(globalThis.sessionStorage.getItem(key)))
      .find((value) => value.flow === 'one_off');
    expect(stored).toMatchObject({
      flow: 'one_off',
      mode: 'create',
      automation_id: null,
      source_site: 'jobsdb',
      intent: 'listing',
    });
    expect(api.updateAutomation).not.toHaveBeenCalled();
  });

  it('cancels a conflicting detail run and prepares fresh authority only after cancelled acknowledgement', async () => {
    const detailDraft = {
      ...draft({ flow: 'one_off' }),
      intent: 'detail',
      execution: {
        backlog_kind: 'crawl_scope',
        limit_kind: 'stop_after',
        detail_run_cap: 10,
        crawl_mode: 'headless',
      },
    };
    storeDraft('conflict-draft', detailDraft);
    api.prepareDispatchPlan
      .mockResolvedValueOnce({
        ...plan(),
        readiness: {
          status: 'blocked',
          blockingErrors: [{
            code: 'DETAIL_RUN_CONFLICT',
            message: 'A detail run is active',
            context: { crawl_job_id: 'crawl/job 7' },
          }],
          capabilities: {},
        },
      })
      .mockResolvedValueOnce({
        ...plan(),
        content: {
          resolved_scope: { query_target_count: 0 },
          listing_settings: null,
          detail_settings: { limit: { kind: 'stop_after', detail_run_cap: 10 } },
        },
        detailTargetCount: 10,
      });
    api.cancelCrawlJob.mockResolvedValue({ status: 'cancellation_requested' });
    api.getCrawlJob.mockResolvedValue({ id: 'crawl/job 7', status: 'cancelled', progress: {} });
    const user = userEvent.setup();
    render(<TaskControlWizard hash="#scheduler/one-off/new?draft=conflict-draft&source=jobsdb&step=review" />);

    const conflictLink = await screen.findByRole('link', { name: 'crawl/job 7' });
    expect(conflictLink).toHaveAttribute('href', '#crawl-tasks?task=crawl%2Fjob%207');
    await user.click(screen.getByRole('button', { name: 'Cancel conflicting run' }));
    await user.click(screen.getByRole('button', { name: 'Request cancellation' }));

    expect(api.cancelCrawlJob).toHaveBeenCalledWith('crawl/job 7');
    expect(await screen.findByText(/is cancelling/)).toBeInTheDocument();
    await waitFor(() => expect(api.getCrawlJob).toHaveBeenCalled(), { timeout: 2500 });
    await waitFor(() => expect(api.prepareDispatchPlan).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/Frozen detail snapshot: 10 jobs/)).toBeInTheDocument();
  });
  it('edits existing configuration directly, preserves changes on refresh, and reports saved lifecycle', async () => {
    api.getAutomation.mockResolvedValue(automation());
    api.reviewAutomation.mockResolvedValue(review('updated-review'));
    api.updateAutomation.mockResolvedValue({ id: 'automation-1' });
    const user = userEvent.setup();
    const hash = '#scheduler/automation/automation-1/edit?draft=edit-draft&source=jobsdb&step=execution';
    const view = render(<TaskControlWizard hash={hash} />);
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('Saved Automation'));
    expect(screen.queryByLabelText('Initial state')).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText('Name'));
    await user.type(screen.getByLabelText('Name'), 'Changed schedule');
    view.unmount();
    render(<TaskControlWizard hash={hash} />);
    await waitFor(() => expect(screen.getByLabelText('Name')).toBeEnabled());
    expect(screen.getByLabelText('Name')).toHaveValue('Changed schedule');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save reviewed Automation' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Save reviewed Automation' }));
    expect(api.updateAutomation).toHaveBeenCalledWith('automation-1', expect.objectContaining({ configuration: expect.objectContaining({ name: 'Changed schedule' }), review_fingerprint: 'updated-review' }));
    expect(api.updateAutomation.mock.calls[0][1]).not.toHaveProperty('initial_state');
    expect(await screen.findByText(/Paused — no scheduled runs/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save reviewed Automation' })).not.toBeInTheDocument();
  });

  it('returns from review to configuration and uses fresh authority for the revised settings', async () => {
    storeDraft('correction', draft({ flow: 'one_off' }));
    api.prepareDispatchPlan.mockResolvedValueOnce(plan()).mockResolvedValue({ ...plan(), planId: 'plan-2', confirmationToken: 'token-2', planFingerprint: 'fingerprint-2' });
    api.dispatchPlan.mockResolvedValue({ crawlJobId: 'correct-task' });
    const user = userEvent.setup();
    render(<TaskControlWizard hash="#scheduler/one-off/new?draft=correction&source=jobsdb&step=review" />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Confirm and start' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Edit configuration' }));
    fireEvent.change(screen.getByLabelText('Run Page Cap'), { target: { value: '30' } });
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Confirm and start' })).toBeEnabled());
    expect(api.prepareDispatchPlan).toHaveBeenLastCalledWith(expect.objectContaining({ listing_settings: expect.objectContaining({ run_page_cap: 30 }) }));
    await user.click(screen.getByRole('button', { name: 'Confirm and start' }));
    expect(api.dispatchPlan).toHaveBeenCalledWith('plan-2', 'token-2', 'fingerprint-2');
    expect(await screen.findByRole('link', { name: 'View task' })).toHaveAttribute('href', '#crawl-tasks?task=correct-task');
  });

  it('blocks restored detail scope conflicts before review and keeps a correction available', async () => {
    storeDraft('invalid-detail', { ...draft({ flow: 'one_off', step: 'execution' }), intent: 'detail', scope: { mode: 'selected', classification_ids: ['jobsdb:1'] }, execution: { backlog_kind: 'source_backlog', limit_kind: 'stop_after', detail_run_cap: 10 } });
    const user = userEvent.setup();
    render(<TaskControlWizard hash="#scheduler/one-off/new?draft=invalid-detail&source=jobsdb&step=execution" />);
    expect(screen.getByRole('alert')).toHaveTextContent('does not match your scope');
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Entire source backlog' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Chosen categories' }));
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
    expect(api.prepareDispatchPlan).not.toHaveBeenCalled();
  });

  it('shows expired review guidance and prevents dispatch', async () => {
    storeDraft('expired', draft({ flow: 'one_off' }));
    api.prepareDispatchPlan.mockResolvedValue({ ...plan(), expiresAt: '2000-01-01T00:00:00Z' });
    render(<TaskControlWizard hash="#scheduler/one-off/new?draft=expired&source=jobsdb&step=review" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('review has expired');
    expect(screen.getByRole('button', { name: 'Confirm and start' })).toBeDisabled();
    expect(api.dispatchPlan).not.toHaveBeenCalled();
  });

  it('keeps input across step navigation when draft storage is unavailable', async () => {
    storeDraft('memory-draft', draft({ flow: 'one_off', step: 'execution' }));
    const user = userEvent.setup();
    const view = render(<TaskControlWizard hash="#scheduler/one-off/new?draft=memory-draft&source=jobsdb&step=execution" />);
    const storageRead = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('Unavailable'); });
    const storageWrite = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Unavailable'); });
    try {
      fireEvent.change(screen.getByLabelText('Run Page Cap'), { target: { value: '37' } });
      await user.click(screen.getByRole('button', { name: 'Back', exact: true }));
      view.rerender(<TaskControlWizard hash="#scheduler/one-off/new?draft=memory-draft&source=jobsdb&step=scope" />);
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      view.rerender(<TaskControlWizard hash="#scheduler/one-off/new?draft=memory-draft&source=jobsdb&step=execution" />);
      expect(screen.getByLabelText('Run Page Cap')).toHaveValue(37);
    } finally {
      storageRead.mockRestore();
      storageWrite.mockRestore();
    }
  });

  it('retries loading an Automation after a read failure', async () => {
    api.getAutomation.mockRejectedValueOnce(new Error('Settings unavailable')).mockResolvedValue(automation());
    const user = userEvent.setup();
    render(<TaskControlWizard hash="#scheduler/automation/automation-1/edit?draft=retry-edit&source=jobsdb&step=execution" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Settings unavailable');
    await user.click(screen.getByRole('button', { name: 'Retry loading Automation' }));
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('Saved Automation'));
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
  });

});
