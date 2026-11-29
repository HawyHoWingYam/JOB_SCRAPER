import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ChevronLeft,
  ChevronRight,
  RefreshCcw,
} from "lucide-react";
import { apiPath } from "../../api/base";
import { apiFetchJson } from "../../api/client";
import RequestDiagnostic from "../RequestDiagnostic";
import { normalizeRequestError } from "../requestDiagnosticUtils";
import { createMonitoringId, logError, logInfo } from "../../monitoring";
import { formatCrawlModeLabel } from "./crawlMode";
import { formatCrawlPhaseLabel } from "./crawlPhase";
import { formatScraperSourceLabel } from "./listingBatchLabel";
import { cancelCrawlJob } from "./crawlTaskActions";
import {
  getCrawlTaskDetail,
  resumeManualTask,
} from "../../features/taskControl/board/boardApi";
import { buildCrawlTaskRoute, parseCrawlTaskRoute } from "../../features/taskControl/board/boardRoute";
import { buildControlRoute, newDraftId } from "../../features/taskControl/shared/controlRoute";
import { createWizardDraft, writeDraft } from "../../features/taskControl/wizard/wizardDraft";
import ConfirmActionDialog from "../../features/taskControl/shared/ConfirmActionDialog";
import CrawlTaskDetails from "./CrawlTaskDetails";
import CrawlTaskEvents from "./CrawlTaskEvents";
import CrawlTimestamp from "./CrawlTimestampDisplay";
import "./CrawlTasksPage.css";

const API_BASE = apiPath("");
const PAGE_SIZE = 10;
export const AUTO_REFRESH_MS = 60_000;
export const CANCELLATION_REFRESH_MS = 1_000;
const DEFAULT_FILTERS = {
  status: "all",
  sourceSite: "all",
  crawlMode: "all",
  timeRange: "all",
};
const STATUS_OPTIONS = [
  { value: "all", label: "All statuses" },
  { value: "queued", label: "Queued" },
  { value: "dispatching", label: "Dispatching" },
  { value: "running", label: "Running" },
  { value: "cancelling", label: "Cancelling" },
  { value: "manual_action_required", label: "Manual Action Required" },
  { value: "completed", label: "Completed" },
  { value: "failed", label: "Failed" },
  { value: "cancelled", label: "Cancelled" },
];
const SOURCE_OPTIONS = [
  { value: "all", label: "All sources" },
  { value: "jobsdb", label: "JobsDB" },
  { value: "jobstreet_sg", label: "JobStreet SG" },
  { value: "ctgoodjobs", label: "CTgoodjobs" },
  { value: "offertoday", label: "OfferToday" },
];
const CRAWL_MODE_OPTIONS = [
  { value: "all", label: "All modes" },
  { value: "headless", label: "Headless" },
  { value: "headed", label: "Headed" },
];
const TIME_RANGE_OPTIONS = [
  { value: "all", label: "All time" },
  { value: "24h", label: "Last 24 hours" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
];

function requireTaskListPayload(payload) {
  if (!payload || !Array.isArray(payload.items)
    || !Number.isSafeInteger(payload.total) || payload.total < 0
    || !Number.isSafeInteger(payload.page) || payload.page < 1
    || !Number.isSafeInteger(payload.page_size) || payload.page_size < 1
    || typeof payload.refreshed_at !== "string" || !Number.isFinite(Date.parse(payload.refreshed_at))
    || !payload.items.every(task => typeof task?.crawl_job_id === "string" && task.crawl_job_id.trim())) {
    throw new Error("The task list response could not be confirmed. Refresh to try again.");
  }
  return payload;
}

function taskListScopeLabel(filters, page) {
  return [
    STATUS_OPTIONS.find(option => option.value === filters.status)?.label,
    SOURCE_OPTIONS.find(option => option.value === filters.sourceSite)?.label,
    CRAWL_MODE_OPTIONS.find(option => option.value === filters.crawlMode)?.label,
    TIME_RANGE_OPTIONS.find(option => option.value === filters.timeRange)?.label,
    `Page ${page}`,
  ].join(" · ");
}

function buildTasksUrl(page, filters) {
  const params = new URLSearchParams({
    page: String(page),
    page_size: String(PAGE_SIZE),
    time_range: filters.timeRange,
  });

  if (filters.status !== "all") {
    params.set("status", filters.status);
  }

  if (filters.sourceSite !== "all") {
    params.set("source_site", filters.sourceSite);
  }

  if (filters.crawlMode !== "all") {
    params.set("crawl_mode", filters.crawlMode);
  }

  return `${API_BASE}/crawl-jobs/tasks?${params.toString()}`;
}
function formatCount(value) {
  return Number(value || 0).toLocaleString();
}

function formatCountPair(currentValue, totalValue) {
  const normalizedTotal = Number(totalValue || 0);
  if (Number.isFinite(normalizedTotal) && normalizedTotal > 0) {
    return `${formatCount(currentValue)}/${formatCount(normalizedTotal)}`;
  }

  return `${formatCount(currentValue)}/?`;
}

function resolveRequestedCrawlPhase(task) {
  const requestedPhase =
    `${task?.crawl_phase || ""}`
      .trim()
      .toLowerCase();
  if (requestedPhase) {
    return requestedPhase;
  }

  // Older snapshots expose only the numeric progress phase. Keep those
  // detail tasks in the detail layout without treating ingest/full as a new
  // supported crawl phase.
  const snapshotPhase = Number(task?.phase);
  if (snapshotPhase === 2) {
    return "detail";
  }
  if (snapshotPhase === 1) {
    return "listing";
  }

  return "";
}

function isCompletedListingTask(task) {
  return (
    task?.status === "completed" &&
    resolveRequestedCrawlPhase(task) === "listing" &&
    Boolean(task?.listing_completed)
  );
}

function buildListingMetricSummary(task) {
  const summary = [];
  const normalizedSourceSite = `${task?.source_site || ""}`
    .trim()
    .toLowerCase();
  const jobIdsCollected = Number(task?.job_ids_collected || 0);
  const rawJobIdsCollected = task?.raw_job_ids_collected;
  const detailTargetRows = Number(task?.detail_target_rows || 0);
  const listingsStaged = Number(task?.listings_staged || 0);
  const workload = task?.listing_workload || {};
  const currentPage = Number(
    workload.pages_requested ?? task?.current_page ?? 0,
  );
  const totalPages = Number(
    workload.estimated_max_pages ?? task?.total_pages ?? 0,
  );
  const runPageCap = Number(workload.run_page_cap || 0);

  if (jobIdsCollected > 0) {
    summary.push(`IDs ${formatCount(jobIdsCollected)}`);
  }

  if (
    rawJobIdsCollected !== null &&
    rawJobIdsCollected !== undefined &&
    Number(rawJobIdsCollected) > 0
  ) {
    summary.push(`Raw IDs ${formatCount(rawJobIdsCollected)}`);
  }

  if (listingsStaged > 0) {
    summary.push(`Staged listings ${formatCount(listingsStaged)}`);
  }

  if (detailTargetRows > 0) {
    summary.push(`Detail queue ${formatCount(detailTargetRows)}`);
  }

  if (currentPage > 0 || totalPages > 0) {
    if (normalizedSourceSite === "offertoday") {
      const maximumBudget = totalPages > 0 ? `/${formatCount(totalPages)}` : "/?";
      summary.push(`Pages requested ${formatCount(currentPage)}${maximumBudget}`);
      if (runPageCap > 0 && runPageCap !== totalPages) {
        summary.push(`Run page cap ${formatCount(runPageCap)}`);
      }
    } else {
      summary.push(`Pages ${formatCountPair(currentPage, totalPages)}`);
    }
  }

  if (summary.length === 0) {
    summary.push("Metrics pending");
  }

  return summary;
}

function buildDetailMetricSummary(task) {
  const summary = [];
  const detailTargetCount = Number(task?.detail_target_count ?? 0);
  const detailFetchedCount = Number(task?.detail_fetched_count ?? 0);
  const detailSavedCount = Number(task?.detail_saved_count ?? 0);
  const detailFailedCount = Number(task?.detail_failed_count ?? 0);
  const detailRemainingCount = Number(task?.detail_remaining_count ?? 0);
  const detailUnavailableCount = Number(task?.detail_unavailable_count ?? 0);
  const detailManualActionCount = Number(task?.detail_manual_action_count ?? 0);
  const isOfferToday =
    `${task?.source_site || ""}`.trim().toLowerCase() === "offertoday";
  const detailSegmentIndex = Number(task?.detail_segment_index || 0);
  const detailSegmentTargetRows = Number(task?.detail_segment_target_rows || 0);
  const detailBacklogRemaining = Number(task?.detail_backlog_remaining || 0);
  const detailBacklogFailed = Number(task?.detail_backlog_failed || 0);
  const detailBacklogManual = Number(
    task?.detail_backlog_manual_action_required || 0,
  );

  summary.push(`Detail targets ${formatCount(detailTargetCount)}`);
  summary.push(`Fetched ${formatCount(detailFetchedCount)}`);
  summary.push(`Saved ${formatCount(detailSavedCount)}`);
  summary.push(`Failed ${formatCount(detailFailedCount)}`);
  summary.push(`Remaining ${formatCount(detailRemainingCount)}`);
  if (detailUnavailableCount > 0) {
    summary.push(`Unavailable ${formatCount(detailUnavailableCount)}`);
  }
  if (detailManualActionCount > 0) {
    summary.push(`Manual action ${formatCount(detailManualActionCount)}`);
  }
  if (isOfferToday && (detailSegmentIndex > 0 || detailSegmentTargetRows > 0)) {
    const segmentLabel =
      detailSegmentIndex > 0
        ? `Segment ${formatCount(detailSegmentIndex)}`
        : "Segment";
    summary.push(
      `${segmentLabel} targets ${formatCount(detailSegmentTargetRows)}`,
    );
  }
  if (
    isOfferToday &&
    (task?.detail_continuation_state || detailBacklogRemaining > 0)
  ) {
    summary.push(`Backlog remaining ${formatCount(detailBacklogRemaining)}`);
  }
  if (isOfferToday && detailBacklogFailed > 0) {
    summary.push(`Backlog failed ${formatCount(detailBacklogFailed)}`);
  }
  if (isOfferToday && detailBacklogManual > 0) {
    summary.push(`Manual review ${formatCount(detailBacklogManual)}`);
  }

  return summary;
}

function buildMetricSummary(task) {
  return resolveRequestedCrawlPhase(task) === "detail"
    ? buildDetailMetricSummary(task)
    : buildListingMetricSummary(task);
}

function buildScopeHint(task) {
  const crawlPhase = resolveRequestedCrawlPhase(task);
  const detailScope =
    `${task?.detail_scope || ""}`.trim();
  if (
    crawlPhase === "detail" &&
    `${task?.source_site || ""}`.trim().toLowerCase() === "offertoday"
  ) {
    if (detailScope === "global") {
      return `${formatCrawlPhaseLabel(crawlPhase)} · Global backlog`;
    }
    if (detailScope === "listing_batch") {
      return `${formatCrawlPhaseLabel(crawlPhase)} · Listing batch`;
    }
  }
  return formatCrawlPhaseLabel(crawlPhase);
}

function buildIssueSummary(task) {
  const listingPartialSummary = (() => {
    if (!isCompletedListingTask(task) || !task?.listing_partial) {
      return null;
    }

    const cappedConditions = Number(task?.listing_capped_condition_count || 0);
    const totalConditions = Number(
      task?.listing_condition_count || task?.listing_workload?.query_target_count || 0,
    );
    if (cappedConditions > 0 && totalConditions > 0) {
      return `${formatCount(cappedConditions)} of ${formatCount(totalConditions)} query targets reached the page-depth limit.`;
    }
    if (cappedConditions > 0) {
      return `${formatCount(cappedConditions)} query targets reached the page-depth limit.`;
    }
    return "Some query targets reached the page-depth limit before listing was exhausted.";
  })();

  return (
    listingPartialSummary ||
    task?.latest_issue_text ||
    task?.error ||
    task?.status_reason ||
    null
  );
}

function formatStatusLabel(status) {
  return `${status || "unknown"}`.replace(/_/g, " ");
}

function buildStatusLabel(task) {
  if (task?.operator_state === "completed_with_downstream_backlog") {
    return "Completed with downstream backlog";
  }
  if (task?.operator_state === "stale_downstream_backlog") {
    return "Terminal with downstream backlog";
  }
  if (isCompletedListingTask(task)) {
    return task?.listing_partial
      ? "Completed with partial listing"
      : "Completed";
  }

  return formatStatusLabel(task?.status);
}

function buildStatusClassName(task) {
  if (
    task?.operator_state === "completed_with_downstream_backlog" ||
    task?.operator_state === "stale_downstream_backlog"
  ) {
    return "status-backlog";
  }
  return isCompletedListingTask(task) && task.listing_partial
    ? "status-partial"
    : `status-${task.status || "unknown"}`;
}

function createCappedListingDraft(detail) {
  const run = detail?.run;
  const recovery = detail?.listingRecovery || run?.listingRecovery;
  const classificationIds = Array.isArray(recovery?.cappedClassificationIds)
    ? recovery.cappedClassificationIds.filter(Boolean)
    : [];
  if (!run || !recovery?.continuationSupported || classificationIds.length === 0) {
    return null;
  }

  const sourceSite = run.sourceSite;
  const sourcePrefix = `${String(sourceSite || '').trim().toLowerCase()}:`;
  if (
    !String(sourceSite || '').trim() ||
    classificationIds.some(
      (classificationId) =>
        !String(classificationId).toLowerCase().startsWith(sourcePrefix),
    )
  ) {
    return null;
  }
  const draftId = newDraftId();
  const pageDepth = Math.max(
    1,
    Number(recovery.pageDepth || run.listingWorkload?.page_depth || 1),
  );
  const targetCount = Math.max(
    classificationIds.length,
    Number(recovery.cappedQueryTargetCount || classificationIds.length),
  );
  const systemCap = 1000;
  const runPageCap = Math.min(Math.max(targetCount * pageDepth, 1), systemCap);
  const draft = createWizardDraft(
    {
      flow: "one_off",
      mode: "create",
      automationId: null,
      sourceSite,
    },
    sourceSite,
  );
  draft.step = "review";
  draft.intent = "listing";
  draft.scope = {
    mode: "selected",
    classification_ids: classificationIds,
  };
  draft.execution = {
    page_depth: pageDepth,
    run_page_cap: runPageCap,
    crawl_mode: run.mode,
  };
  let storage = null;
  try {
    storage = window.sessionStorage;
  } catch {
    storage = null;
  }
  writeDraft(storage, draftId, draft);
  const route = buildControlRoute({
    flow: "one_off",
    mode: "create",
    automationId: null,
    sourceSite,
    draftId,
    step: "review",
  });
  window.location.hash = route;
  return draftId;
}

function isCancellingTask(task) {
  return task?.status === "cancelling";
}

function extractErrorMessage(error, fallbackMessage) {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallbackMessage;
}

export default function CrawlTasksPage() {
  const initialRoute = typeof window === "undefined" ? { taskId: null } : parseCrawlTaskRoute(window.location.hash);
  const [filters, setFilters] = useState(initialRoute.filters || DEFAULT_FILTERS);
  const [page, setPage] = useState(initialRoute.page || 1);
  const [detailView, setDetailView] = useState(initialRoute.view);
  const [listSnapshot, setListSnapshot] = useState(null);
  const tasks = listSnapshot?.items || [];
  const pagination = listSnapshot?.pagination || {
    total: 0,
    page: 1,
    pageSize: PAGE_SIZE,
  };
  const [selectedTaskId, setSelectedTaskId] = useState(initialRoute.taskId);
  const [selectedTaskDetail, setSelectedTaskDetail] = useState(null);
  const [selectedTaskDetailError, setSelectedTaskDetailError] = useState(null);
  const [selectedTaskDetailLoading, setSelectedTaskDetailLoading] = useState(false);
  const refreshedAt = listSnapshot?.refreshedAt || null;
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionState, setActionState] = useState({
    pending: null,
    error: null,
    notice: null,
  });
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const latestLoadRef = useRef(0);
  const latestDetailRef = useRef(0);
  const listControllerRef = useRef(null);
  const detailControllerRef = useRef(null);
  const dialogTriggerRef = useRef(null);
  const routeContextRef = useRef(null);
  routeContextRef.current = { selectedTaskId, detailView, filters, page };
  const pageCount = Math.max(
    1,
    Math.ceil((pagination.total || 0) / (pagination.pageSize || PAGE_SIZE)),
  );
  const hasCancellingTask = tasks.some(isCancellingTask);
  const listScopeMismatch = Boolean(listSnapshot && (pagination.page !== page
    || JSON.stringify(listSnapshot.filters) !== JSON.stringify(filters)));
  const refreshPending = isLoading || selectedTaskDetailLoading;

  const invalidateListRequest = useCallback(() => {
    latestLoadRef.current += 1;
    listControllerRef.current?.abort();
    listControllerRef.current = null;
  }, []);

  const loadSelectedTaskDetail = useCallback(async ({ reason = "refresh" } = {}) => {
    if (reason === "poll" && detailControllerRef.current) return;
    detailControllerRef.current?.abort();
    detailControllerRef.current = null;
    if (!selectedTaskId) {
      latestDetailRef.current += 1;
      setSelectedTaskDetail(null);
      setSelectedTaskDetailError(null);
      setSelectedTaskDetailLoading(false);
      return;
    }
    const controller = new AbortController();
    detailControllerRef.current = controller;
    const requestVersion = ++latestDetailRef.current;
    const isCurrent = () => !controller.signal.aborted && requestVersion === latestDetailRef.current;
    setSelectedTaskDetail((current) => current?.run.id === selectedTaskId ? current : null);
    setSelectedTaskDetailLoading(true);
    try {
      const value = await getCrawlTaskDetail(selectedTaskId, { signal: controller.signal });
      if (isCurrent()) {
        setSelectedTaskDetail(value);
        setSelectedTaskDetailError(null);
      }
    } catch (detailError) {
      if (isCurrent()) setSelectedTaskDetailError(normalizeRequestError(detailError, "Failed to load normalized Task Details"));
    } finally {
      if (isCurrent()) setSelectedTaskDetailLoading(false);
      if (detailControllerRef.current === controller) detailControllerRef.current = null;
    }
  }, [selectedTaskId]);

  const loadTasks = useCallback(
    async ({ reason = "refresh" } = {}) => {
      if (reason === "poll" && listControllerRef.current) return;
      listControllerRef.current?.abort();
      const controller = new AbortController();
      listControllerRef.current = controller;
      const requestId = createMonitoringId("req");
      const requestVersion = latestLoadRef.current + 1;
      const url = buildTasksUrl(page, filters);

      latestLoadRef.current = requestVersion;
      const isCurrent = () => !controller.signal.aborted && latestLoadRef.current === requestVersion;
      setIsLoading(true);
      setError(null);
      logInfo("crawl_tasks.load_started", {
        reason,
        requestId,
        url,
      });

      try {
        const data = await apiFetchJson(url, { requestId, signal: controller.signal });
        if (!isCurrent()) {
          return;
        }

        requireTaskListPayload(data);
        const nextItems = data.items;
        const nextTotal = data.total;
        const nextPageSize = data.page_size;
        const lastPage = Math.max(1, Math.ceil(nextTotal / nextPageSize));
        if (page > lastPage) {
          const context = routeContextRef.current;
          window.history.replaceState(window.history.state, "", buildCrawlTaskRoute(
            context.selectedTaskId, context.detailView, { filters, page: lastPage },
          ));
          routeContextRef.current = { ...context, page: lastPage };
          setPage(lastPage);
          // Keep loading until the page-owned effect fetches the canonical page.
          controller.abort();
          return;
        }
        setListSnapshot({
          items: nextItems,
          pagination: { total: nextTotal, page: data.page, pageSize: nextPageSize },
          filters: { ...filters },
          refreshedAt: data.refreshed_at,
        });
        setSelectedTaskId((currentId) => {
          if (currentId) {
            return currentId;
          }

          return nextItems[0]?.crawl_job_id || null;
        });
        logInfo("crawl_tasks.load_succeeded", {
          reason,
          requestId,
          itemCount: nextItems.length,
          total: Number(data?.total || 0),
        });
      } catch (loadError) {
        if (!isCurrent()) {
          return;
        }

        const failure = normalizeRequestError(
          loadError,
          "Failed to load crawl tasks",
        );
        setError(failure);
        logError("crawl_tasks.load_failed", {
          reason,
          requestId,
          detail: failure.message,
        });
      } finally {
        if (isCurrent()) {
          setIsLoading(false);
        }
        if (listControllerRef.current === controller) listControllerRef.current = null;
      }
    },
    [filters, page],
  );

  useEffect(() => {
    void loadTasks({ reason: "initial" });
    return () => {
      listControllerRef.current?.abort();
      listControllerRef.current = null;
    };
  }, [loadTasks]);

  useEffect(() => {
    const intervalId = window.setInterval(
      () => {
        void loadTasks({ reason: "poll" });
      },
      hasCancellingTask ? CANCELLATION_REFRESH_MS : AUTO_REFRESH_MS,
    );

    return () => {
      window.clearInterval(intervalId);
    };
  }, [hasCancellingTask, loadTasks]);

  useEffect(() => {
    void loadSelectedTaskDetail();
    return () => {
      detailControllerRef.current?.abort();
      detailControllerRef.current = null;
    };
  }, [loadSelectedTaskDetail]);

  useEffect(() => {
    const intervalId = selectedTaskId ? window.setInterval(() => {
      void loadSelectedTaskDetail({ reason: "poll" });
    }, selectedTaskDetail?.run.status === "cancelling" ? CANCELLATION_REFRESH_MS : AUTO_REFRESH_MS) : null;
    return () => {
      if (intervalId) window.clearInterval(intervalId);
    };
  }, [loadSelectedTaskDetail, selectedTaskDetail?.run.status, selectedTaskId]);

  useEffect(() => {
    const onHashChange = () => {
      const next = parseCrawlTaskRoute(window.location.hash);
      const current = routeContextRef.current;
      if (next.kind !== "tasks" || next.page !== current.page
        || JSON.stringify(next.filters) !== JSON.stringify(current.filters)) {
        invalidateListRequest();
      }
      if (next.kind === "tasks") {
        routeContextRef.current = {
          selectedTaskId: next.taskId, detailView: next.view,
          filters: next.filters, page: next.page,
        };
        setSelectedTaskId(next.taskId);
        setDetailView(next.view);
        setFilters((current) => JSON.stringify(current) === JSON.stringify(next.filters) ? current : next.filters);
        setPage(next.page);
        setActionState({ pending: null, error: null, notice: null });
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [invalidateListRequest]);

  const navigateTasks = useCallback((taskId, view, nextFilters = filters, nextPage = page) => {
    if (nextPage !== page || JSON.stringify(nextFilters) !== JSON.stringify(filters)) {
      invalidateListRequest();
    }
    if (taskId !== selectedTaskId) {
      latestDetailRef.current += 1;
      setSelectedTaskDetail(null);
      setSelectedTaskDetailError(null);
    }
    routeContextRef.current = {
      selectedTaskId: taskId, detailView: view, filters: nextFilters, page: nextPage,
    };
    setSelectedTaskId(taskId);
    setDetailView(view);
    setFilters(nextFilters);
    setPage(nextPage);
    window.location.hash = buildCrawlTaskRoute(taskId, view, { filters: nextFilters, page: nextPage });
    setActionState({ pending: null, error: null, notice: null });
  }, [filters, invalidateListRequest, page, selectedTaskId]);

  const handleFilterChange = (field) => (event) => {
    navigateTasks(selectedTaskId, detailView, { ...filters, [field]: event.target.value }, 1);
  };

  const handleSelectTask = (crawlJobId) => navigateTasks(crawlJobId, null);

  const handleContinueCappedListing = useCallback(() => {
    createCappedListingDraft(selectedTaskDetail);
  }, [selectedTaskDetail]);

  const handleRecoveryChanged = useCallback(
    async () => {
      await Promise.all([
        loadTasks({ reason: "recovery" }),
        loadSelectedTaskDetail(),
      ]);
    },
    [loadSelectedTaskDetail, loadTasks],
  );

  const runTaskAction = useCallback(
    async (actionKey, actionLabel, action) => {
      if (!selectedTaskId) {
        return;
      }

      setActionState({ pending: actionKey, error: null, notice: null });

      try {
        await action();
        setActionState({
          pending: null,
          error: null,
          notice: `${actionLabel} requested for ${selectedTaskId}.`,
        });
        await loadTasks({ reason: actionKey });
        await loadSelectedTaskDetail();
        return true;
      } catch (actionError) {
        const detail = extractErrorMessage(
          actionError,
          `Failed to ${actionLabel.toLowerCase()}`,
        );
        setActionState({ pending: null, error: detail, notice: null });
        logError("crawl_tasks.action_failed", {
          action: actionKey,
          crawlJobId: selectedTaskId,
          detail,
        });
        return false;
      }
    },
    [loadSelectedTaskDetail, loadTasks, selectedTaskId],
  );

  const handleOpenEvents = () => navigateTasks(selectedTaskId, 'events');

  const handleNormalizedAction = useCallback((action, trigger) => {
    if (!selectedTaskId) return;
    if (action === "cancel") {
      dialogTriggerRef.current = trigger;
      setCancelDialogOpen(true);
    } else if (action === "resume_manual_action") {
      void runTaskAction("resume", "Resume manual action", () => resumeManualTask(selectedTaskId));
    }
  }, [runTaskAction, selectedTaskId]);

  const confirmCancellation = useCallback(async () => {
    const succeeded = await runTaskAction(
      "cancel",
      "Cancel crawl job",
      () => cancelCrawlJob(selectedTaskId),
    );
    if (succeeded) setCancelDialogOpen(false);
  }, [runTaskAction, selectedTaskId]);

  return (
    <section className="crawl-tasks-page">
      <header className="crawl-tasks-header">
        <div>
          <h1>Crawl Tasks</h1>
          <p className="form-hint">
            Track collection runs, inspect their progress, and resolve issues.
          </p>
          <div className="crawl-tasks-refreshed">
            {refreshedAt
              ? <><span>Last refreshed </span><CrawlTimestamp value={refreshedAt} /></>
              : "Waiting for the first task snapshot"}
          </div>
        </div>

        <button
          type="button"
          className="crawl-tasks-refresh"
          onClick={() => {
            if (refreshPending || listControllerRef.current || detailControllerRef.current) return;
            void loadTasks({ reason: "manual_refresh" });
            void loadSelectedTaskDetail();
          }}
          aria-disabled={refreshPending}
          aria-busy={refreshPending}
        >
          <RefreshCcw size={16} aria-hidden="true" />
          <span>{refreshPending ? "Refreshing..." : "Refresh"}</span>
        </button>
      </header>

      <div
        className="crawl-tasks-filters"
        role="group"
        aria-label="Crawl task filters"
      >
        <label className="crawl-tasks-filter">
          <span className="filter-label">Status</span>
          <select
            aria-label="Status"
            data-testid="crawl-tasks-filter-status"
            className="premium-select"
            value={filters.status}
            onChange={handleFilterChange("status")}
          >
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <label className="crawl-tasks-filter">
          <span className="filter-label">Source Site</span>
          <select
            aria-label="Source Site"
            data-testid="crawl-tasks-filter-source"
            className="premium-select"
            value={filters.sourceSite}
            onChange={handleFilterChange("sourceSite")}
          >
            {SOURCE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <label className="crawl-tasks-filter">
          <span className="filter-label">Crawl Mode</span>
          <select
            aria-label="Crawl Mode"
            data-testid="crawl-tasks-filter-mode"
            className="premium-select"
            value={filters.crawlMode}
            onChange={handleFilterChange("crawlMode")}
          >
            {CRAWL_MODE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <label className="crawl-tasks-filter">
          <span className="filter-label">Time Range</span>
          <select
            aria-label="Time Range"
            data-testid="crawl-tasks-filter-time-range"
            className="premium-select"
            value={filters.timeRange}
            onChange={handleFilterChange("timeRange")}
          >
            {TIME_RANGE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && (
        <div className="crawl-tasks-banner crawl-tasks-banner-error" role="alert" aria-label="Task list read">
          {listSnapshot ? "Refresh failed; the last successful task snapshot remains visible. " : ""}{error.message}{' '}
          <RequestDiagnostic key={error.requestId} requestId={error.requestId} />
        </div>
      )}

      <div className="crawl-tasks-layout">
        <section className="glass-panel crawl-tasks-results">
          <div className="crawl-tasks-results-header">
            <div>
              <div className="crawl-tasks-total">
                {listSnapshot ? `${pagination.total.toLocaleString()} ${pagination.total === 1 ? "task" : "tasks"}` : error ? "Tasks unavailable" : "Tasks not loaded"}
              </div>
              <div className="crawl-tasks-page-copy">
                {listSnapshot ? `Page ${pagination.page} of ${pageCount}` : "Page not loaded"}
              </div>
            </div>
            <div className="crawl-tasks-page-copy">
              {isLoading ? "Refreshing task list" : hasCancellingTask ? "Cancellation refresh every 1 sec" : "Auto refresh every 1 min"}
            </div>
          </div>

          <div className="crawl-tasks-list-read-state" role="status" aria-label="Task list status">
            <span>{isLoading ? "Reading task list." : error ? "Task list read unavailable." : listScopeMismatch ? "Requested task list not confirmed." : listSnapshot ? "Task list current." : "Task list not loaded."}</span>
            {listSnapshot && (isLoading || error || listScopeMismatch) && <span>The last successful task snapshot remains visible.</span>}
            {listScopeMismatch && <span>Shown snapshot: {taskListScopeLabel(listSnapshot.filters, pagination.page)}.</span>}
          </div>

          {tasks.length === 0 ? (
            <div className="crawl-tasks-empty">
              {listSnapshot && (isLoading || error || listScopeMismatch)
                ? "The last successful snapshot contained no matching tasks."
                : isLoading
                ? "Loading crawl tasks..."
                : error ? "Task list unavailable. Use Refresh to try again." : "No tasks match these filters."}
            </div>
          ) : (
            <div
              className="crawl-tasks-list"
              role="list"
              aria-label="Crawl task results"
            >
              {tasks.map((task) => {
                const issueSummary = buildIssueSummary(task);
                const metricSummary = buildMetricSummary(task);
                const isSelected = task.crawl_job_id === selectedTaskId;

                return (
                  <button
                    key={task.crawl_job_id}
                    type="button"
                    role="listitem"
                    data-testid={`crawl-task-row-${task.crawl_job_id}`}
                    className={`crawl-task-row ${isSelected ? "selected" : ""}`}
                    aria-pressed={isSelected}
                    onClick={() => handleSelectTask(task.crawl_job_id)}
                  >
                    <div className="crawl-task-row-topline">
                      <span
                        className={`crawl-task-status ${buildStatusClassName(task)}`}
                      >
                        {buildStatusLabel(task)}
                      </span>
                      <span className="crawl-task-id">{task.crawl_job_id}</span>
                    </div>

                    <div className="crawl-task-row-meta">
                      <span>{formatScraperSourceLabel(task.source_site)}</span>
                      <span>{formatCrawlModeLabel(task.crawl_mode)}</span>
                      <span>{buildScopeHint(task)}</span>
                      <span>Updated <CrawlTimestamp value={task.updated_at} /></span>
                    </div>

                    <div className="crawl-task-row-metrics">
                      {metricSummary.map((chip) => (
                        <span key={chip} className="crawl-task-chip">
                          {chip}
                        </span>
                      ))}
                    </div>

                    {issueSummary && (
                      <div className="crawl-task-issue">{issueSummary}</div>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <div className="crawl-tasks-pagination">
            <button
              type="button"
              onClick={() => navigateTasks(selectedTaskId, detailView, filters, Math.max(1, page - 1))}
              disabled={page <= 1 || isLoading || listScopeMismatch || !listSnapshot}
            >
              <ChevronLeft size={16} aria-hidden="true" />
              <span>Previous Page</span>
            </button>

            <button
              type="button"
              onClick={() =>
                navigateTasks(selectedTaskId, detailView, filters, Math.min(pageCount, page + 1))
              }
              disabled={page >= pageCount || isLoading || listScopeMismatch || !listSnapshot}
            >
              <span>Next Page</span>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        </section>

        <aside className="glass-panel crawl-tasks-detail">
          {selectedTaskId && listSnapshot && !isLoading && !tasks.some((task) => task.crawl_job_id === selectedTaskId) && <p className="crawl-tasks-banner crawl-tasks-banner-warning">{error || listScopeMismatch ? "This task is outside the last successfully loaded list snapshot." : "This task is outside the current list page or filters."} Its details are loaded directly.</p>}
          {selectedTaskId && detailView === 'events' ? (
            <CrawlTaskEvents key={selectedTaskId} taskId={selectedTaskId} onBack={() => navigateTasks(selectedTaskId, null)} />
          ) : selectedTaskId ? (
            <CrawlTaskDetails
              detail={selectedTaskDetail?.run.id === selectedTaskId ? selectedTaskDetail : null}
              loading={selectedTaskDetailLoading}
              error={selectedTaskDetailError}
              actionState={actionState}
              onAction={handleNormalizedAction}
              onOpenEvents={handleOpenEvents}
              onContinueCappedListing={handleContinueCappedListing}
              onRecoveryChanged={handleRecoveryChanged}
            />
          ) : (
            <div className="crawl-tasks-empty">
              Select a task to inspect details and actions.
            </div>
          )}
        </aside>
      </div>

      {cancelDialogOpen && (
        <ConfirmActionDialog
          title="Cancel this crawl?"
          summary="Committed work remains visible. Unfinished detail work returns to backend-owned later backlog after cancelled acknowledgement."
          confirmLabel="Request cancellation"
          pending={actionState.pending === "cancel"}
          error={actionState.error ? { message: actionState.error } : null}
          restoreFocusRef={dialogTriggerRef}
          onCancel={() => setCancelDialogOpen(false)}
          onConfirm={confirmCancellation}
        />
      )}
    </section>
  );
}
