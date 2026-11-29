import React, { useCallback, useEffect, useId, useMemo, useReducer, useRef } from 'react';
import { controlError } from '../shared/controlApi';
import { buildControlRoute, newDraftId, parseControlRoute } from '../shared/controlRoute';
import { formatControlDateTime } from '../shared/controlTime';
import { formatTaskIssueLabel } from '../shared/controlIssueLabel';
import ConfirmActionDialog from '../shared/ConfirmActionDialog';
import RequestDiagnostic from '../../../components/RequestDiagnostic';
import {
  cancelCrawlJob,
  dismissFailedRunAttention,
  getTaskControlBoard,
  permanentlyDeleteAutomation,
  resetBrowserProfile,
  resumeManualTask,
  reviewAutomationDelete,
  transitionAutomation,
} from './boardApi';
import { boardReducer, createBoardState } from './boardReducer';
import BoardSourceTabs from './BoardSourceTabs';
import { buildCrawlTaskRoute } from './boardRoute';
import './TaskControlBoardPage.css';

const SOURCE_LABELS = {
  jobsdb: 'JobsDB',
  jobstreet_sg: 'JobStreet SG',
  ctgoodjobs: 'CTgoodjobs',
  offertoday: 'OfferToday',
  linkedin: 'LinkedIn',
};

function actionLabel(action) {
  return {
    view_task: 'View task', view_logs: 'View logs', edit: 'Edit', run_now: 'Run now',
    pause: 'Pause', resume: 'Resume', archive: 'Archive', restore: 'Restore',
    delete_review: 'Delete permanently', cancel: 'Cancel', resume_manual_action: 'Resume',
    reset_browser_profile: 'Reset browser profile',
    dismiss_failed_run: 'Dismiss',
  }[action] || action;
}

function scopeSummary(scope) {
  if (scope?.mode === 'all') return 'All source classifications';
  return `${scope?.classification_ids?.length || 0} selected major categories`;
}

function RunProgress({ run }) {
  if (run.phase === 'listing' && run.listingWorkload) {
    const workload = run.listingWorkload;
    return <p>{workload.query_target_count} targets · {workload.pages_requested}/{workload.run_page_cap} pages requested · depth {workload.page_depth}</p>;
  }
  const detail = run.detailSnapshot;
  if (!detail) return null;
  return <p>{detail.fetched_count} fetched · {detail.saved_count} saved · {detail.remaining_count} remaining in snapshot · {detail.future_eligible_count} eligible later</p>;
}

export default function TaskControlBoardPage({ hash = window.location.hash }) {
  const route = useMemo(() => parseControlRoute(hash), [hash]);
  const sourceSite = route.kind === 'board' ? route.sourceSite : 'jobsdb';
  const [state, dispatch] = useReducer(boardReducer, sourceSite, createBoardState);
  const requestVersionRef = useRef(0);
  const boardFlightRef = useRef(null);
  const dialogTriggerRef = useRef(null);
  const headingRef = useRef(null);
  const sourceId = useId();

  useEffect(() => {
    if (state.sourceSite !== sourceSite) dispatch({ type: 'sourceChanged', sourceSite });
  }, [sourceSite, state.sourceSite]);

  const loadBoard = useCallback(({ reason = 'refresh' } = {}) => {
    if (boardFlightRef.current) {
      if (reason !== 'poll') boardFlightRef.current.queued = true;
      return boardFlightRef.current.promise;
    }
    const controller = new AbortController();
    const flight = { controller, queued: false, promise: null };
    boardFlightRef.current = flight;
    const version = requestVersionRef.current + 1;
    requestVersionRef.current = version;
    dispatch({ type: 'loadStarted', version });
    const isCurrent = () => !controller.signal.aborted && boardFlightRef.current === flight;
    flight.promise = (async () => {
      try {
        const value = await getTaskControlBoard(sourceSite, { signal: controller.signal });
        if (isCurrent()) dispatch({ type: 'loadSucceeded', version, value });
      } catch (error) {
        if (isCurrent()) dispatch({ type: 'loadFailed', version, error: controlError(error) });
      } finally {
        if (isCurrent()) {
          boardFlightRef.current = null;
          if (flight.queued) void loadBoard();
        }
      }
    })();
    return flight.promise;
  }, [sourceSite]);

  const hasCancelling = Boolean(state.board.value?.activeRuns.some(({ run }) => run.status === 'cancelling'));
  useEffect(() => {
    void loadBoard();
    return () => {
      boardFlightRef.current?.controller.abort();
      boardFlightRef.current = null;
    };
  }, [loadBoard]);

  useEffect(() => {
    const timer = window.setInterval(
      () => { void loadBoard({ reason: 'poll' }); },
      hasCancelling ? 1000 : 30000,
    );
    return () => window.clearInterval(timer);
  }, [hasCancelling, loadBoard]);

  const board = state.sourceSite === sourceSite ? state.board.value : null;
  const busy = state.mutation.status === 'loading';

  const navigateAction = (action, entity) => {
    if (action === 'view_task') window.location.hash = buildCrawlTaskRoute(entity.id);
    else if (action === 'view_logs') window.location.hash = buildCrawlTaskRoute(entity.id, 'events');
    else if (action === 'edit') window.location.hash = buildControlRoute({ flow: 'automation', mode: 'edit', automationId: entity.id, sourceSite: entity.sourceSite, draftId: newDraftId(), step: 'execution' });
    else if (action === 'run_now') window.location.hash = buildControlRoute({ flow: 'run_now', mode: 'review', automationId: entity.id, sourceSite: entity.sourceSite, draftId: newDraftId(), step: 'review' });
  };

  const mutateAutomation = async (automation, action) => {
    if (busy) return;
    dispatch({ type: 'mutationStarted', entityId: automation.id, kind: action });
    try {
      await transitionAutomation(automation.id, action);
      dispatch({ type: 'mutationSucceeded', entityId: automation.id, kind: action, notice: `${automation.name}: ${action} completed.` });
      await loadBoard();
    } catch (error) {
      dispatch({ type: 'mutationFailed', error: controlError(error) });
    }
  };

  const handleAction = async (descriptor, entity, event) => {
    if (!descriptor.enabled || busy) return;
    const action = descriptor.action;
    if (['view_task', 'view_logs', 'edit', 'run_now'].includes(action)) {
      navigateAction(action, entity);
      return;
    }
    if (action === 'archive' || action === 'cancel') {
      dialogTriggerRef.current = event.currentTarget;
      dispatch({ type: 'dialogOpened', dialog: { kind: action, entity } });
      return;
    }
    if (action === 'delete_review') {
      dispatch({ type: 'mutationStarted', entityId: entity.id, kind: action });
      try {
        const deleteReview = await reviewAutomationDelete(entity.id);
        dialogTriggerRef.current = event.currentTarget;
        dispatch({ type: 'dialogOpened', dialog: { kind: 'delete', entity }, deleteReview });
      } catch (error) {
        dispatch({ type: 'mutationFailed', error: controlError(error) });
      }
      return;
    }
    if (action === 'resume_manual_action') {
      dispatch({ type: 'mutationStarted', entityId: entity.id, kind: action });
      try {
        await resumeManualTask(entity.id);
        dispatch({ type: 'mutationSucceeded', entityId: entity.id, kind: action, notice: 'Manual-action recovery requested.' });
        await loadBoard();
      } catch (error) {
        dispatch({ type: 'mutationFailed', error: controlError(error) });
      }
      return;
    }
    if (action === 'reset_browser_profile') {
      dispatch({ type: 'mutationStarted', entityId: entity.id, kind: action });
      try {
        await resetBrowserProfile(entity.id);
        dispatch({ type: 'mutationSucceeded', entityId: entity.id, kind: action, notice: 'Browser profile reset completed.' });
        await loadBoard();
      } catch (error) {
        dispatch({ type: 'mutationFailed', error: controlError(error) });
      }
      return;
    }
    if (action === 'dismiss_failed_run') {
      dispatch({ type: 'mutationStarted', entityId: entity.id, kind: action });
      try {
        await dismissFailedRunAttention(entity.id, entity.failureEventSequence);
        dispatch({ type: 'mutationSucceeded', entityId: entity.id, kind: action, notice: 'Failed-run attention dismissed.' });
        await loadBoard();
      } catch (error) {
        dispatch({ type: 'mutationFailed', error: controlError(error) });
      }
      return;
    }
    await mutateAutomation(entity, action);
  };

  const confirmDialog = async () => {
    const { kind, entity } = state.dialog;
    if (kind === 'archive') return mutateAutomation(entity, 'archive');
    if (kind === 'cancel') {
      dispatch({ type: 'mutationStarted', entityId: entity.id, kind });
      try {
        await cancelCrawlJob(entity.id);
        dispatch({ type: 'mutationSucceeded', entityId: entity.id, kind, notice: 'Cancellation requested; waiting for acknowledgement.' });
        await loadBoard();
      } catch (error) {
        dispatch({ type: 'mutationFailed', error: controlError(error) });
      }
      return undefined;
    }
    if (kind === 'delete') {
      dispatch({ type: 'mutationStarted', entityId: entity.id, kind });
      try {
        await permanentlyDeleteAutomation(entity.id, state.deleteReview.reviewToken);
        dispatch({ type: 'mutationSucceeded', entityId: entity.id, kind, notice: `${entity.name} permanently deleted; execution history was preserved.` });
        await loadBoard();
      } catch (error) {
        dispatch({ type: 'mutationFailed', error: controlError(error) });
      }
    }
    return undefined;
  };

  const renderActions = (actions, entity, context = 'automation') => (
    <div className="board-actions">{actions.filter((action, index) => actions.findIndex((candidate) => candidate.action === action.action && candidate.enabled === action.enabled && candidate.reasonCode === action.reasonCode) === index).map((action, index) => {
      const reasonId = `action-reason-${context}-${entity.id}-${action.action}-${index}`;
      const reason = {
        AUTOMATION_ARCHIVED: 'Restore this Automation before using this action.',
        AUTOMATION_NOT_ACTIVE: 'Available when this Automation is active.',
        AUTOMATION_NOT_PAUSED: 'Available when this Automation is paused.',
        AUTOMATION_NOT_ARCHIVED: 'Archive this Automation first.',
        RUN_NOT_CANCELLABLE: 'This run cannot be cancelled in its current state.',
        MANUAL_RESUME_UNAVAILABLE: 'Manual recovery is not currently available.',
      }[action.reasonCode] || `Unavailable in the current state${action.reasonCode ? ` (${action.reasonCode.replaceAll('_', ' ').toLowerCase()})` : ''}.`;
      const className = ['view_task', 'run_now'].includes(action.action) ? 'board-primary' : ['archive', 'delete_review', 'cancel'].includes(action.action) ? 'board-danger' : '';
      return <div className="board-action" key={`${action.action}-${index}`}><button className={className} type="button" disabled={!action.enabled || busy} aria-describedby={!action.enabled ? reasonId : undefined} onClick={(event) => handleAction(action, entity, event)}>{actionLabel(action.action)}</button>{!action.enabled && <small id={reasonId}>{reason}</small>}</div>;
    })}</div>
  );

  const reading = ['idle', 'loading', 'refreshing'].includes(state.board.status);
  const readStatus = board
    ? 'Refreshing schedules and runs. Previous operations remain visible.'
    : 'Loading schedules and runs…';
  const readLabel = reading
    ? board ? 'Refreshing schedules…' : 'Loading schedules…'
    : state.board.error ? board ? 'Retry refresh' : 'Retry' : 'Refresh schedules';
  const automations = state.showArchived ? board?.archivedAutomations || [] : board?.upcoming || [];
  const crossSourceAttention = board?.sourceSummaries.filter((summary) => summary.sourceSite !== sourceSite && summary.attentionCount > 0) || [];
  const impact = state.deleteReview?.impact;

  return (
    <section className="task-control-board">
      <header className="board-header"><div><p className="board-eyebrow">Collection · {SOURCE_LABELS[sourceSite]}</p><h1 ref={headingRef} tabIndex={-1}>Scheduler</h1><p>Schedule recurring collection, start a one-off run, or resolve tasks that need attention.</p></div>{board && <div className="board-header-actions"><button type="button" className="board-primary" onClick={() => { window.location.hash = buildControlRoute({ flow: 'automation', mode: 'create', sourceSite, draftId: newDraftId(), step: 'intent' }); }}>New Automation</button><button type="button" onClick={() => { window.location.hash = buildControlRoute({ flow: 'one_off', mode: 'create', sourceSite, draftId: newDraftId(), step: 'intent' }); }}>One-off Run</button></div>}</header>

      <BoardSourceTabs sourceSites={state.sourceSites} summaries={board?.sourceSummaries}
        selectedSource={sourceSite} labels={SOURCE_LABELS} idPrefix={sourceId}
        onSelect={source => { window.location.hash = buildControlRoute({ kind: 'board', sourceSite: source }); }} />
      <div className="board-source-panel" id={`${sourceId}-panel-${sourceSite}`}
        role={state.sourceSites.includes(sourceSite) ? 'tabpanel' : undefined}
        aria-labelledby={state.sourceSites.includes(sourceSite) ? `${sourceId}-tab-${sourceSite}` : undefined}
        tabIndex={0}>
      <div className="board-read-controls">
        <button type="button" aria-disabled={reading || undefined} aria-busy={reading || undefined} onClick={() => {
          if (!boardFlightRef.current) void loadBoard();
        }}>{readLabel}</button>
        {reading && <p role="status" aria-label={readStatus}>{readStatus}</p>}
      </div>
      {state.board.error && <div className={board ? 'board-warning' : 'board-error'} role="alert" aria-label="Scheduler read"><p>{board && 'Refresh failed. Showing the last successful update. '}{state.board.error.message}</p><RequestDiagnostic key={state.board.error.requestId} requestId={state.board.error.requestId} /></div>}

      {crossSourceAttention.length > 0 && <aside className="cross-source-banner" role="status"><strong>Attention exists on another Source.</strong>{crossSourceAttention.map((summary) => <button key={summary.sourceSite} type="button" onClick={() => { window.location.hash = buildControlRoute({ kind: 'board', sourceSite: summary.sourceSite }); }}>Open {SOURCE_LABELS[summary.sourceSite]} ({summary.attentionCount})</button>)}</aside>}
      {state.notice && <p className="board-success" role="status">{state.notice}</p>}
      {state.mutation.error && <div className="board-error" role="alert" aria-label="Scheduler operation"><p>{state.mutation.error.message}</p><RequestDiagnostic key={state.mutation.error.requestId} requestId={state.mutation.error.requestId} /></div>}

      {board && <div className="board-context"><strong>{SOURCE_LABELS[sourceSite]} operations</strong><span>Updated {formatControlDateTime(board.refreshedAt)}</span></div>}
      {board?.allClear && <section className="board-all-clear"><h2>All clear</h2><p>No attention items, active runs, or upcoming Automations for {SOURCE_LABELS[sourceSite]}.</p></section>}

      {board?.needsAttention.length > 0 && <section className="board-section"><h2>Needs attention</h2><div className="attention-list">{board.needsAttention.map((item) => <article key={item.id} className="attention-card"><p className="board-code">{item.code}</p><h3>{item.title}</h3><p>{item.summary}</p>{renderActions([item.primaryAction, ...item.secondaryActions], { id: item.entityId, sourceSite: item.sourceSite, failureEventSequence: item.failureEventSequence }, item.id)}</article>)}</div></section>}

      {board?.activeRuns.length > 0 && <section className="board-section"><h2>Active runs</h2><div className="active-run-list">{board.activeRuns.map(({ run, issue, manualActionGuidance, actions }) => <article key={run.id} className="active-run-card"><div><p className="board-code">{run.phase} · {run.mode}</p><h3>{run.status.replaceAll('_', ' ')}</h3><RunProgress run={run} />{run.updatedAt && <small>Updated {formatControlDateTime(run.updatedAt)}</small>}{issue && <p className="board-warning">{formatTaskIssueLabel(issue)}: {issue.summary}</p>}{manualActionGuidance && <p>{manualActionGuidance.message}</p>}</div>{renderActions(actions, { id: run.id, sourceSite: run.sourceSite }, 'active')}</article>)}</div></section>}

      {board && <section className="board-section" aria-labelledby="automation-heading">
        <div className="section-heading"><div><h2 id="automation-heading">{state.showArchived ? 'Archived Automations' : 'Upcoming Automations'}</h2><p>Recurring collection for {SOURCE_LABELS[sourceSite]}. Edit settings or review a run now.</p></div><button type="button" onClick={() => dispatch({ type: 'archivedToggled' })}>{state.showArchived ? 'Show upcoming' : `Show archived (${board?.archivedAutomations.length || 0})`}</button></div>
        {automations.length === 0 ? <p className="board-empty">No {state.showArchived ? 'archived' : 'upcoming'} Automations for this Source.</p> : <ul className="automation-list" aria-label={`${state.showArchived ? 'Archived' : 'Upcoming'} Automation operations`}>
          {automations.map((automation) => {
            const expanded = state.expanded.has(automation.id);
            return <li key={automation.id} className="automation-card">
              <div className="automation-card-heading"><h3>{automation.name}</h3><span className="board-state">{automation.lifecycleState.replaceAll('_', ' ')}</span></div>
              <dl className="automation-facts">
                <div><dt>Task and scope</dt><dd>{automation.phase === 'listing' ? 'Discover listings' : 'Fetch job details'} · {scopeSummary(automation.authoredScope)}</dd></div>
                <div><dt>Schedule</dt><dd>{automation.schedule.humanSummary}</dd></div>
                <div><dt>Next run</dt><dd>{automation.schedule.nextRunAt ? formatControlDateTime(automation.schedule.nextRunAt, automation.schedule.timezone) : 'Not scheduled'}</dd></div>
                <div><dt>Last outcome</dt><dd>{automation.latestOutcome ? String(automation.latestOutcome.status || 'Unknown').replaceAll('_', ' ') : 'No run recorded'}</dd></div>
              </dl>
              {renderActions(automation.actions, automation)}
              <button type="button" className="disclosure" aria-expanded={expanded} aria-controls={`automation-${automation.id}`} onClick={() => dispatch({ type: 'expandedToggled', id: automation.id })}>{expanded ? 'Hide' : 'Show'} configuration and latest run</button>
              {expanded && <div id={`automation-${automation.id}`} className="automation-expanded"><dl><div><dt>Resolved Query Targets</dt><dd>{automation.resolvedScopeSummary?.query_target_count ?? 'No recent resolved run'}</dd></div><div><dt>Execution</dt><dd>{automation.phase} · {automation.mode}</dd></div><div><dt>Current run</dt><dd>{automation.currentRun ? <a href={buildCrawlTaskRoute(automation.currentRun.id)}>{automation.currentRun.status}</a> : 'None'}</dd></div></dl></div>}
            </li>;
          })}
        </ul>}
      </section>}

      </div>
      {state.sourceSites.filter(source => source !== sourceSite).map(source => <div key={source}
        role="tabpanel" id={`${sourceId}-panel-${source}`} aria-labelledby={`${sourceId}-tab-${source}`} hidden />)}

      {state.dialog && <ConfirmActionDialog title={state.dialog.kind === 'archive' ? `Archive ${state.dialog.entity.name}?` : state.dialog.kind === 'cancel' ? 'Cancel this run?' : `Permanently delete ${state.dialog.entity.name}?`} summary={state.dialog.kind === 'archive' ? 'Future dispatch stops. Existing runs, jobs, and history remain.' : state.dialog.kind === 'cancel' ? 'Committed work remains visible. Unfinished detail work returns to backend-owned later backlog after cancelled acknowledgement.' : `Remove the Automation. Preserve ${impact?.schedule_execution_count ?? 0} schedule execution(s), ${impact?.crawl_job_count ?? 0} Crawl Job(s), and run history. Review expires ${state.deleteReview?.expiresAt ? formatControlDateTime(state.deleteReview.expiresAt) : 'soon'}.`} confirmLabel={state.dialog.kind === 'archive' ? 'Archive Automation' : state.dialog.kind === 'cancel' ? 'Request cancellation' : 'Delete permanently'} pending={busy} error={state.mutation.error} restoreFocusRef={dialogTriggerRef} onRestoreFocus={() => headingRef.current?.focus()} onCancel={() => dispatch({ type: 'dialogClosed' })} onConfirm={confirmDialog} />}
    </section>
  );
}
