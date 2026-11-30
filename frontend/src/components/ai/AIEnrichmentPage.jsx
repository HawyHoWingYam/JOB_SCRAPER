import { buildSettingsRoute } from '../settings/settingsRoute';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  Clock3,
  LoaderCircle,
  Orbit,
  RefreshCcw,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { buildCrawlTaskRoute } from '../../features/taskControl/board/boardRoute';
import { apiPath } from '../../api/base';
import { apiFetchJson } from '../../api/client';
import { formatControlDateTime } from '../../features/taskControl/shared/controlTime';
import AIEnrichmentHistory from './AIEnrichmentHistory';
import AIRunIdCopy from './AIRunIdCopy';
import { ACTIVE_RUN_STATUSES, TERMINAL_RUN_STATUSES, decodeAIRunMonitor } from './aiRunResponses';
import { decodeAIPendingFilterOptions } from './aiPendingFilterResponses';
import useAIRunCommands from './useAIRunCommands';
import RequestDiagnostic from '../RequestDiagnostic';
import { metricCount as overviewCount } from '../../utils/metricCount';
import '../Dashboard.css';
import './AIEnrichmentPage.css';

const DEGRADED_PLACEHOLDER = 'Unavailable';
const REFRESH_REQUEST_TIMEOUT_MS = 8000;
const FILTER_PREVIEW_DEBOUNCE_MS = 350;
const FILTER_STORAGE_KEY = 'ai-enrichment-filtered-run:v1';
const LEGACY_FILTER_STORAGE_KEY = 'ai-enrichment-filtered-run';
const DEFAULT_FILTER_STATE = {
  source_sites: [],
  source_classification_ids: [],
  source_subclassification_ids: [],
  posted_date_from: '',
  posted_date_to: '',
};

function displayCount(value) {
  return value == null ? DEGRADED_PLACEHOLDER : value.toLocaleString();
}

function consoleReadStatus(read, hasData) {
  if (read.loading) return hasData ? 'Refreshing' : 'Loading';
  if (read.error) return hasData ? 'Stale' : 'Unavailable';
  return hasData ? 'Current' : 'Unavailable';
}

function normalizeRunStatus(value) {
  return String(value || '').toLowerCase();
}

function isActiveRun(run) {
  return ACTIVE_RUN_STATUSES.has(normalizeRunStatus(run?.status));
}

function isTerminalRun(run) {
  return TERMINAL_RUN_STATUSES.has(normalizeRunStatus(run?.status));
}

function parseDateMs(value) {
  if (!value) {
    return null;
  }

  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

function formatDurationShort(totalSeconds) {
  const safeSeconds = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;

  if (minutes <= 0) {
    return `${seconds}s`;
  }

  return `${minutes}m ${seconds}s`;
}

function formatPendingGateProgress(pendingGateProgress, { compact = false } = {}) {
  const emittedItems = Number(pendingGateProgress?.emitted_items);
  const settledItems = Number(pendingGateProgress?.settled_items);
  const hasEmittedItems = Number.isFinite(emittedItems) && emittedItems > 0;
  const hasSettledItems = Number.isFinite(settledItems) && settledItems >= 0;

  if (hasEmittedItems && hasSettledItems) {
    return compact
      ? `Ingest settled ${settledItems.toLocaleString()}/${emittedItems.toLocaleString()}`
      : `Ingest settled ${settledItems.toLocaleString()} of ${emittedItems.toLocaleString()} emitted items.`;
  }

  if (hasSettledItems && settledItems > 0) {
    return compact
      ? `Ingest settled ${settledItems.toLocaleString()}`
      : `Ingest settled ${settledItems.toLocaleString()} items so far.`;
  }

  return 'Ingest settle progress unavailable';
}

function formatRunTimestamp(value) {
  const parsed = parseDateMs(value);
  if (parsed === null) {
    return null;
  }

  return formatControlDateTime(value);
}

function resolveMonitorSlots(runList) {
  const activeRun = (runList || []).find((run) => isActiveRun(run));
  const terminalRuns = (runList || []).filter((run) => isTerminalRun(run));
  if (activeRun) {
    return {
      hasActive: true,
      slots: [activeRun, terminalRuns[0] || null],
    };
  }

  return {
    hasActive: false,
    slots: [terminalRuns[0] || null, terminalRuns[1] || null],
  };
}

function getRunStatusTone(status) {
  const normalized = normalizeRunStatus(status);
  if (ACTIVE_RUN_STATUSES.has(normalized)) {
    return 'active';
  }
  if (normalized === 'completed') {
    return 'success';
  }
  if (normalized === 'completed_with_failures') {
    return 'warning';
  }
  if (normalized === 'completed_with_exclusions') {
    return 'warning';
  }
  if (normalized === 'failed') {
    return 'danger';
  }
  return 'muted';
}

function loadPersistedFilters() {
  try {
    const current = window.localStorage.getItem(FILTER_STORAGE_KEY)
      || window.localStorage.getItem(LEGACY_FILTER_STORAGE_KEY);
    const parsed = JSON.parse(current || 'null');
    const filters = parsed?.filters;
    const limit = Number(parsed?.limit);
    if (!filters || !Number.isInteger(limit) || limit < 1 || limit > 5000) {
      return { filters: DEFAULT_FILTER_STATE, limit: '50' };
    }
    const persistedFilters = {
      filters: {
        ...DEFAULT_FILTER_STATE,
        ...Object.fromEntries(
          Object.keys(DEFAULT_FILTER_STATE).map((key) => [
            key,
            Array.isArray(DEFAULT_FILTER_STATE[key])
              ? (Array.isArray(filters[key])
                ? filters[key].filter((item) => typeof item === 'string')
                : [])
              : (typeof filters[key] === 'string' ? filters[key] : ''),
          ]),
        ),
      },
      limit: String(limit),
    };
    return persistedFilters;
  } catch {
    return { filters: DEFAULT_FILTER_STATE, limit: '50' };
  }
}

function hasOrdinaryFilters(filters) {
  return Boolean(
    filters.source_sites.length
    || filters.source_classification_ids.length
    || filters.source_subclassification_ids.length
    || filters.posted_date_from
    || filters.posted_date_to,
  );
}

function SearchableMultiSelect({ label, options, values, onChange }) {
  const [search, setSearch] = useState('');
  const normalizedOptions = options.map((option) => (
    typeof option === 'string'
      ? { value: option, label: option }
      : option
  ));
  const visibleOptions = normalizedOptions.filter((option) => (
    option.label.toLowerCase().includes(search.toLowerCase())
  ));

  return (
    <fieldset className="ai-multi-select">
      <legend>{label}</legend>
      <input
        aria-label={`Search ${label}`}
        type="search"
        placeholder={`Search ${label.toLowerCase()}`}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <div className="ai-multi-options">
        {visibleOptions.length === 0 && <span className="ai-empty-option">No options</span>}
        {visibleOptions.map((option) => (
          <label key={option.value}>
            <input
              type="checkbox"
              checked={values.includes(option.value)}
              onChange={() => onChange(
                values.includes(option.value)
                  ? values.filter((value) => value !== option.value)
                  : [...values, option.value],
              )}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
      {values.length > 0 && <small>{values.length} selected</small>}
    </fieldset>
  );
}

function describeActiveRunFocus({
  status,
  inProgressItems,
  latestStartedJobTitle,
  startedMs,
  pendingGateReason,
  pendingGateProgress,
}) {
  const normalizedStatus = normalizeRunStatus(status);

  if (normalizedStatus === 'stopping') {
    return {
      label: 'Stop status',
      value: 'Stopping after in-flight jobs',
      detail: 'No new jobs will start.',
    };
  }

  if (inProgressItems > 0) {
    return {
      label: 'Jobs in progress',
      value: `${inProgressItems} jobs in progress`,
      detail: `Latest title: ${latestStartedJobTitle}`,
    };
  }

  if (normalizedStatus === 'pending') {
    if (pendingGateReason === 'waiting_for_ingest_settle') {
      return {
        label: 'Queue status',
        value: 'Waiting for ingest settle',
        detail: formatPendingGateProgress(pendingGateProgress),
      };
    }

    if (pendingGateReason === 'waiting_for_crawl_completion') {
      return {
        label: 'Queue status',
        value: 'Waiting for crawl completion',
        detail: 'This run will queue after the linked crawl reaches a terminal state.',
      };
    }

    if (pendingGateReason === 'waiting_for_ai_runtime') {
      return {
        label: 'Queue status',
        value: 'Waiting for AI runtime',
        detail: 'The jobs AI profile must become ready before execution can start.',
      };
    }

    return {
      label: 'Queue status',
      value: 'Queued for execution',
      detail: startedMs === null
        ? 'Latest title will appear after the first item starts.'
        : `Latest title: ${latestStartedJobTitle}`,
    };
  }

  return {
    label: 'Jobs in progress',
    value: 'Waiting for next item to start',
    detail: `Latest title: ${latestStartedJobTitle}`,
  };
}

function isRetryableTerminalRun(run) {
  if (!run || !isTerminalRun(run)) {
    return false;
  }

  const normalizedStatus = normalizeRunStatus(run?.status);
  if (normalizedStatus === 'completed_with_failures' || normalizedStatus === 'failed') {
    return true;
  }

  return Number(run?.failed_items || 0) > 0;
}

export default function AIEnrichmentPage() {
  const persistedFilters = useRef(loadPersistedFilters()).current;
  const [overview, setOverview] = useState(null);
  const [hasLoadedOverview, setHasLoadedOverview] = useState(false);
  const [runs, setRuns] = useState([]);
  const [hasLoadedRuns, setHasLoadedRuns] = useState(false);
  const [pendingLimit, setPendingLimit] = useState(persistedFilters.limit);
  const [filters, setFilters] = useState(persistedFilters.filters);
  const [filterHierarchy, setFilterHierarchy] = useState([]);
  const [filterOptionsError, setFilterOptionsError] = useState(null);
  const [allPendingAcknowledged, setAllPendingAcknowledged] = useState(false);
  const [previewSnapshot, setPreview] = useState(null);
  const [filterRevision, setFilterRevision] = useState(0);
  const [filterOptionsLoading, setFilterOptionsLoading] = useState(true);
  const [actionRunId, setActionRunId] = useState(null);
  const [historyRevision, setHistoryRevision] = useState(0);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [refreshError, setRefreshError] = useState(null);
  const [consoleReads, setConsoleReads] = useState(() => ({
    overview: { loading: true, error: null, lastUpdated: null },
    runs: { loading: true, error: null, lastUpdated: null },
  }));
  const [actionError, setActionError] = useState(null);
  const [actionErrorNeedsSettings, setActionErrorNeedsSettings] = useState(false);
  const [actionMessage, setActionMessage] = useState(null);
  const [isPageVisible, setIsPageVisible] = useState(() => {
    if (typeof document === 'undefined') {
      return true;
    }

    return !document.hidden;
  });
  const hasConsoleData = hasLoadedOverview || hasLoadedRuns;
  const hasConsoleDataRef = useRef(false);
  const refreshInFlightRef = useRef(null);
  const consoleRecoveryRequestedRef = useRef(false);
  const refreshQueuedRef = useRef(false);
  const consoleControllerRef = useRef(null);
  const mountedRef = useRef(true);
  const wasPageVisibleRef = useRef(typeof document === 'undefined' ? true : !document.hidden);
  const refreshButtonRef = useRef(null);
  const previewControllerRef = useRef(null);
  const skipNextPersistRef = useRef(false);
  const commands = useAIRunCommands({
    refreshConsole: () => fetchAIConsole({ freshAfterInFlight: true }),
    onAccepted: (kind, receipt, sourceRunId) => {
      setActionError(null); setActionErrorNeedsSettings(false);
      setActionRunId(receipt.id || null);
      if (kind === 'create') {
        if (receipt.status === 'empty') setActionMessage('No pending jobs matched; no run was created.');
        else {
          const excluded = receipt.excluded_items;
          const effective = Math.max(receipt.total_items - excluded, 0);
          setActionMessage(excluded > 0 ? `Filtered run submitted for ${effective.toLocaleString()} jobs; ${excluded.toLocaleString()} excluded by taxonomy.`
            : `Filtered run submitted for ${effective.toLocaleString()} jobs.`);
        }
      } else setActionMessage(kind === 'retry' ? `Retry run created from ${sourceRunId}.` : `Stop requested for ${sourceRunId}.`);
      setHistoryRevision(value => value + 1);
      fetchAIConsole({ queueAfterInFlight: true });
    },
    onRejected: (error, kind) => {
      setActionError(error.code === 'active_run_exists' ? `Another run is active: ${error.detail?.run_id}` : error.message);
      setActionErrorNeedsSettings(kind === 'create' && error.status === 409 && typeof error.detail === 'string');
    },
  });
  const submitting = commands.pending;
  const overviewPendingJobs = overviewCount(overview?.pending_jobs);
  const overviewAiEligibleJobs = overviewCount(overview?.ai_eligible_jobs);
  const overviewFailedJobs = overviewCount(overview?.failed_jobs ?? overview?.failed_items);
  const legacyFailureCount = overview?.failed_jobs == null && overview?.failed_items != null;
  const visibleActiveRunsCount = runs.filter((run) => isActiveRun(run)).length;
  const overviewActiveRunsCount = overviewCount(overview?.active_runs ?? overview?.running_runs);
  const isBootstrapPolling = hasConsoleData && (!hasLoadedOverview || !hasLoadedRuns);
  const shouldPollRuns = isBootstrapPolling || overviewActiveRunsCount > 0 || visibleActiveRunsCount > 0;
  const pendingEligibleDisplay = `${displayCount(overviewPendingJobs)} / ${displayCount(overviewAiEligibleJobs)}`;
  const failedJobsDisplay = displayCount(overviewFailedJobs);
  const activeRunsDisplay = displayCount(overviewActiveRunsCount);
  const overviewReadReady = hasLoadedOverview && !consoleReads.overview.loading
    && !consoleReads.overview.error && overviewActiveRunsCount != null;
  const monitorReadReady = hasLoadedRuns && !consoleReads.runs.loading && !consoleReads.runs.error;
  const consoleRefreshing = Object.values(consoleReads).some((read) => read.loading);
  const consoleHasError = Boolean(loadError || refreshError || consoleReads.overview.error || consoleReads.runs.error);
  const { hasActive: monitorHasActive, slots: monitorSlots } = resolveMonitorSlots(runs);
  const activeRun = monitorSlots.find((run) => isActiveRun(run)) || null;
  const ordinaryFiltersSelected = hasOrdinaryFilters(filters);
  const normalizedLimit = Math.min(5000, Math.max(1, Number(pendingLimit) || 1));
  const previewSignature = JSON.stringify([filters, normalizedLimit, allPendingAcknowledged]);
  const preview = previewSnapshot?.requestSignature === previewSignature ? previewSnapshot : null;
  const canPreview = ordinaryFiltersSelected || allPendingAcknowledged;
  const canLaunch = canPreview && !commands.busy && overviewReadReady && monitorReadReady
    && !activeRun
    && overviewActiveRunsCount === 0
    && !previewLoading
    && !previewError
    && Number(preview?.effective_item_count || 0) > 0;
  const sourceOptions = filterHierarchy.map((source) => ({
    value: source.source_site,
    label: source.source_site === 'manual' ? 'Manual Entry' : source.source_site,
  }));
  const manualOnly = filters.source_sites.length === 1 && filters.source_sites[0] === 'manual';
  const selectedSources = filters.source_sites.length > 0
    ? filterHierarchy.filter((source) => filters.source_sites.includes(source.source_site))
    : filterHierarchy;
  const allClassificationOptions = filterHierarchy.flatMap((source) => (
    (source.classifications || [])
      .filter((item) => item.id && item.name)
      .map((item) => ({
        value: item.id,
        source_site: source.source_site,
        label: `${source.source_site} · ${item.name} (${item.id})`,
      }))
  )).sort((left, right) => left.label.localeCompare(right.label));
  const allSubclassificationOptions = filterHierarchy.flatMap((source) => (
    (source.classifications || [])
      .flatMap((item) => (item.subclassification_options || []).map((option) => ({
        value: option.id,
        source_site: source.source_site,
        source_classification_id: item.id,
        label: `${source.source_site} · ${option.breadcrumb || option.name} (${option.id})`,
      })))
  )).sort((left, right) => left.label.localeCompare(right.label));
  const classificationOptions = allClassificationOptions.filter((option) => (
    filters.source_sites.length === 0 || filters.source_sites.includes(option.source_site)
  ));
  const subclassificationOptions = allSubclassificationOptions.filter((option) => (
    (filters.source_sites.length === 0 || filters.source_sites.includes(option.source_site))
    && (filters.source_classification_ids.length === 0
      || filters.source_classification_ids.includes(option.source_classification_id))
  ));
  const selectedFilterGroups = [
    { key: 'source_sites', label: 'Origins', options: sourceOptions },
    { key: 'source_classification_ids', label: 'Source Classifications', options: allClassificationOptions },
    { key: 'source_subclassification_ids', label: 'Source Subclassifications', options: allSubclassificationOptions },
  ].filter((group) => filters[group.key].length > 0);

  useEffect(() => {
    hasConsoleDataRef.current = hasConsoleData;
  }, [hasConsoleData]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      consoleControllerRef.current?.abort();
      consoleControllerRef.current = null;
      refreshInFlightRef.current = null;
      refreshQueuedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (skipNextPersistRef.current) {
      skipNextPersistRef.current = false;
      return;
    }
    try {
      window.localStorage.setItem(FILTER_STORAGE_KEY, JSON.stringify({
        filters,
        limit: normalizedLimit,
      }));
    } catch {
      // Storage is a convenience; private mode or quota errors must not block operations.
    }
  }, [filters, normalizedLimit]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setFilterOptionsLoading(true);
    setFilterOptionsError(null);
    apiFetchJson(apiPath('/ai/pending/filter-options'), {
      signal: controller.signal,
      })
      .then((payload) => {
        if (!cancelled) {
          setFilterHierarchy(decodeAIPendingFilterOptions(payload).sources);
          setFilterOptionsLoading(false);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setFilterOptionsError(error.message);
          setFilterOptionsLoading(false);
        }
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [filterRevision]);

  useEffect(() => {
    previewControllerRef.current?.abort();
    if (!canPreview) {
      setPreview(null);
      setPreviewLoading(false);
      setPreviewError(null);
      return undefined;
    }

    const controller = new AbortController();
    previewControllerRef.current = controller;
    setPreviewLoading(true);
    setPreviewError(null);
    const timer = setTimeout(async () => {
      try {
        const payload = await apiFetchJson(apiPath('/ai/pending/preview'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            filters: {
              ...filters,
              posted_date_from: filters.posted_date_from || null,
              posted_date_to: filters.posted_date_to || null,
            },
            limit: normalizedLimit,
            all_pending_acknowledged: allPendingAcknowledged,
          }),
        });
        if (!controller.signal.aborted) {
          setPreview({ ...payload, requestSignature: previewSignature });
          setPreviewLoading(false);
        }
      } catch (error) {
        if (error.name !== 'AbortError' && !controller.signal.aborted) {
          setPreviewError(error.message);
          setPreviewLoading(false);
        }
      }
    }, FILTER_PREVIEW_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [allPendingAcknowledged, canPreview, filters, normalizedLimit, previewSignature]);

  useEffect(() => {
    if (typeof document === 'undefined') {
      return undefined;
    }

    const handleVisibilityChange = () => {
      setIsPageVisible(!document.hidden);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const fetchAIConsole = useCallback(async ({ queueAfterInFlight = false, freshAfterInFlight = false } = {}) => {
    if (refreshInFlightRef.current) {
      if (freshAfterInFlight) {
        await refreshInFlightRef.current;
        if (!mountedRef.current) return false;
        return fetchAIConsole();
      }
      if (queueAfterInFlight) {
        refreshQueuedRef.current = true;
      }
      return refreshInFlightRef.current;
    }

    const controller = new AbortController();
    consoleControllerRef.current = controller;
    const isCurrent = () => mountedRef.current && !controller.signal.aborted
      && consoleControllerRef.current === controller;
    const fetchSection = (path, label) => apiFetchJson(apiPath(path), {
      signal: controller.signal,
      timeoutMs: REFRESH_REQUEST_TIMEOUT_MS,
    }).catch((error) => {
      if (error.code === 'REQUEST_TIMEOUT') {
        throw new Error(`${label} request timed out after ${REFRESH_REQUEST_TIMEOUT_MS}ms`);
      }
      throw error;
    });
    setConsoleReads((current) => Object.fromEntries(
      Object.entries(current).map(([key, read]) => [key, { ...read, loading: true, error: null }]),
    ));
    const settleRead = (key, error = null) => {
      if (!isCurrent()) return;
      setConsoleReads((current) => ({
        ...current,
        [key]: {
          ...current[key], loading: false, error,
          lastUpdated: error ? current[key].lastUpdated : new Date().toISOString(),
        },
      }));
    };
    const refreshPromise = (async () => {
      try {
        if (!hasConsoleDataRef.current) {
          setLoadError(null);
        }

        const overviewTask = fetchSection('/ai/overview?include_excluded_job_ids=false', 'Overview').then((payload) => {
          if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
            throw new Error('AI overview response is unavailable.');
          }
          return payload;
        });
        const runsTask = fetchSection('/ai/runs?monitor=true&include_excluded_job_ids=false', 'Runs').then((payload) => {
          if (!isCurrent()) return;
          return decodeAIRunMonitor(payload);
        });

        overviewTask.then(
          (payload) => {
            if (!isCurrent()) {
              return;
            }

            setOverview(payload);
            setHasLoadedOverview(true);
            settleRead('overview');
            setLoadError(null);
            setLoading(false);
          },
          (error) => settleRead('overview', error.message),
        );

        runsTask.then(
          (runList) => {
            if (!isCurrent()) {
              return;
            }

            setRuns(runList);
            setHasLoadedRuns(true);
            settleRead('runs');
            setLoadError(null);
            setLoading(false);
          },
          (error) => settleRead('runs', error.message),
        );

        const [overviewResult, runsResult] = await Promise.allSettled([overviewTask, runsTask]);

        if (!isCurrent()) {
          return;
        }

        const errors = [];
        let receivedAnyPayload = false;

        if (overviewResult.status === 'fulfilled') {
          receivedAnyPayload = true;
        } else {
          errors.push(`Overview: ${overviewResult.reason?.message || String(overviewResult.reason)}`);
        }

        if (runsResult.status === 'fulfilled') {
          receivedAnyPayload = true;
        } else {
          errors.push(`Run monitor: ${runsResult.reason?.message || String(runsResult.reason)}`);
        }

        if (errors.length === 0) {
          setLoadError(null);
          setRefreshError(null);
          return true;
        }

        const combinedError = errors.length === 1 ? errors[0] : errors.join(' | ');

        if (!hasConsoleDataRef.current && !receivedAnyPayload) {
          setLoadError(combinedError);
          return;
        }

        setLoadError(null);
        setRefreshError(`Refresh failed: ${combinedError}`);
      } catch (err) {
        if (!isCurrent()) {
          return;
        }

        if (!hasConsoleDataRef.current) {
          setLoadError(err.message);
        } else {
          setRefreshError(`Refresh failed: ${err.message}`);
        }
      } finally {
        if (isCurrent()) {
          setLoading(false);
        }
      }
    })();

    refreshInFlightRef.current = refreshPromise.finally(() => {
      if (consoleControllerRef.current !== controller) return;
      consoleControllerRef.current = null;
      refreshInFlightRef.current = null;
      if (refreshQueuedRef.current && mountedRef.current) {
        refreshQueuedRef.current = false;
        fetchAIConsole();
      }
    });

    return refreshInFlightRef.current;
  }, []);

  useEffect(() => {
    fetchAIConsole();
  }, [fetchAIConsole]);

  useEffect(() => {
    const wasPageVisible = wasPageVisibleRef.current;
    wasPageVisibleRef.current = isPageVisible;

    if (!isPageVisible || wasPageVisible || loading || !hasConsoleData || !shouldPollRuns) {
      return;
    }

    fetchAIConsole({ queueAfterInFlight: true });
  }, [fetchAIConsole, hasConsoleData, isPageVisible, loading, shouldPollRuns]);

  useEffect(() => {
    if (loading || !hasConsoleData || !shouldPollRuns || !isPageVisible) {
      return undefined;
    }

    let cancelled = false;

    async function pollLoop() {
      while (!cancelled) {
        await new Promise((resolve) => {
          setTimeout(resolve, 2000);
        });
        if (cancelled) {
          return;
        }
        await fetchAIConsole();
      }
    }

    pollLoop();

    return () => {
      cancelled = true;
    };
  }, [fetchAIConsole, hasConsoleData, isPageVisible, loading, shouldPollRuns]);

  async function runPendingEnrichment() {
    if (!canLaunch || commands.isBlocked()) return;
    if (!ordinaryFiltersSelected && !allPendingAcknowledged) {
      setActionError('Select at least one filter or acknowledge all pending jobs.');
      return;
    }
    if (!ordinaryFiltersSelected && !window.confirm('Run the oldest pending jobs across every source and classification?')) {
      return;
    }

    const request = {
      mode: 'pending', limit: normalizedLimit,
      filters: { ...filters, posted_date_from: filters.posted_date_from || null, posted_date_to: filters.posted_date_to || null },
      all_pending_acknowledged: allPendingAcknowledged,
    };
    clearCommandFeedback();
    setAllPendingAcknowledged(false);
    setPendingLimit(String(normalizedLimit));
    await commands.command('create', null, request);
  }

  function clearCommandFeedback() {
    setActionError(null); setActionErrorNeedsSettings(false);
    setActionMessage(null); setActionRunId(null);
  }

  async function retryFailedItems(run) {
    if (!run || commands.isBlocked()) return;
    clearCommandFeedback();
    await commands.command('retry', run.id);
  }

  async function stopRun(run) {
    if (!run || commands.isBlocked()) return;
    if (!window.confirm('Stop this run? Jobs already in flight may still finish and be saved.')) return;
    clearCommandFeedback();
    await commands.command('stop', run.id);
  }

  function resetFilters() {
    skipNextPersistRef.current = true;
    setFilters(DEFAULT_FILTER_STATE);
    setPendingLimit('50');
    setAllPendingAcknowledged(false);
    setPreview(null);
    try {
      window.localStorage.removeItem(FILTER_STORAGE_KEY);
      window.localStorage.removeItem(LEGACY_FILTER_STORAGE_KEY);
    } catch {
      // Ignore unavailable storage; in-memory controls are already reset.
    }
  }

  function removeSelectedFilter(key, value) {
    setAllPendingAcknowledged(false);
    setFilters((current) => ({
      ...current,
      [key]: current[key].filter((selected) => selected !== value),
    }));
  }

  function updateSources(sourceSites) {
    const relevantSources = sourceSites.length > 0
      ? filterHierarchy.filter((source) => sourceSites.includes(source.source_site))
      : filterHierarchy;
    const allowedClassifications = new Set(
      relevantSources.flatMap((source) => (
        (source.classifications || []).map((item) => item.id).filter(Boolean)
      )),
    );
    const allowedSubclassifications = new Set(
      relevantSources.flatMap((source) => (source.classifications || []).flatMap(
        (item) => (item.subclassification_options || []).map((option) => option.id),
      )),
    );
    setFilters((current) => ({
      ...current,
      source_sites: sourceSites,
      source_classification_ids: current.source_classification_ids.filter((value) => allowedClassifications.has(value)),
      source_subclassification_ids: current.source_subclassification_ids.filter((value) => allowedSubclassifications.has(value)),
    }));
  }

  function updateClassifications(classifications) {
    const allowedSubclassifications = new Set(
      selectedSources.flatMap((source) => (source.classifications || [])
        .filter((item) => classifications.length === 0 || classifications.includes(item.id))
        .flatMap((item) => (
          (item.subclassification_options || []).map((option) => option.id)
        ))),
    );
    setFilters((current) => ({
      ...current,
      source_classification_ids: classifications,
      source_subclassification_ids: current.source_subclassification_ids.filter((value) => allowedSubclassifications.has(value)),
    }));
  }

  return (
    <section className="dashboard-container ai-enrichment-page">
      <header className="dashboard-header">
        <div>
          <h2>AI Enrichment</h2>
          <p className="subtitle">
            Monitor enrichment runs and launch an oldest-first filtered batch.
          </p>
        </div>
        <button ref={refreshButtonRef} type="button" className="ai-secondary-button ai-console-refresh"
          aria-disabled={consoleRefreshing} aria-busy={consoleRefreshing}
          onClick={() => {
            if (refreshInFlightRef.current || consoleRefreshing) return;
            consoleRecoveryRequestedRef.current = true;
            fetchAIConsole();
          }}>
          <RefreshCcw size={16} aria-hidden="true" />
          {consoleHasError ? 'Retry AI console' : 'Refresh AI console'}
        </button>
      </header>

      <ul className="ai-console-read-status" aria-label="AI console data status">
        {[['overview', 'AI overview', hasLoadedOverview], ['runs', 'Run monitor', hasLoadedRuns]].map(([key, label, hasData]) => {
          const read = consoleReads[key];
          return (
            <li key={key} aria-label={`${label} read status`}>
              <span>{label}</span><strong>{consoleReadStatus(read, hasData)}</strong>
              <small>{read.lastUpdated
                ? `Last successful update: ${formatRunTimestamp(read.lastUpdated)}. ${read.loading || read.error ? 'Previous values remain visible.' : ''}`
                : 'No successful read is available yet.'}</small>
            </li>
          );
        })}
      </ul>

      {commands.persistenceWarning && <p role="status">{commands.persistenceWarning}</p>}
      {commands.uncertainty && (
        <section className="glass-panel ai-command-review" aria-label="Unconfirmed AI run command">
          <h3>Run command outcome is unconfirmed</h3>
          <p>The command may have been accepted. Check current runs before sending another command. Checking never repeats the command.</p>
          <p>Command: {commands.uncertainty.kind}{commands.uncertainty.sourceRunId ? ` · Run ${commands.uncertainty.sourceRunId}` : ''}</p>
          {formatRunTimestamp(commands.uncertainty.submittedAt) && <p>Requested at {formatRunTimestamp(commands.uncertainty.submittedAt)}</p>}
          <div role="alert" className="ai-status-banner ai-status-error">
            {commands.uncertainty.error.message}
            <RequestDiagnostic key={commands.uncertainty.error.requestId} requestId={commands.uncertainty.error.requestId} />
          </div>
          {commands.reviewError && <div role="alert" className="ai-status-banner ai-status-error">
            {commands.reviewError.message}<RequestDiagnostic key={commands.reviewError.requestId} requestId={commands.reviewError.requestId} />
          </div>}
          {commands.checking && <p role="status" aria-label="Checking current AI runs">Checking current runs. Your filters and existing records remain available.</p>}
          {commands.reviewed && <>
            <p>Current records were read successfully.</p>
            <p>These reads show current state; they do not confirm whether the earlier command ran. A request that timed out may still finish.</p>
            {commands.reviewed.target && <p>{commands.reviewed.target.missing
              ? `Run ${commands.reviewed.target.id} was not found in the current read. This does not prove the command was rejected.`
              : <>Requested run: <a href={`#ai?run=${encodeURIComponent(commands.reviewed.target.id)}`}>{commands.reviewed.target.id}</a> · {commands.reviewed.target.status}</>}</p>}
            <ul aria-label="Current recent runs">{commands.reviewed.runs.map(run => <li key={run.id}>
              <a href={`#ai?run=${encodeURIComponent(run.id)}`}>{run.id}</a> · {run.status}
            </li>)}</ul>
            {commands.reviewed.runs.length === 0 && <p>No recent run records were returned. This does not prove the earlier command was rejected.</p>}
          </>}
          <div className="ai-run-actions">
            <button type="button" className="ai-secondary-button" aria-disabled={commands.checking} aria-busy={commands.checking} onClick={commands.check}>Check current runs</button>
            {commands.reviewed && <button type="button" className="ai-secondary-button"
              disabled={commands.checking || !overviewReadReady || !monitorReadReady || commands.reviewError != null}
              onClick={event => {
                const ownsFocus = document.activeElement === event.currentTarget;
                if (commands.acknowledge() && ownsFocus) refreshButtonRef.current?.focus();
              }}>I have reviewed current runs</button>}
          </div>
        </section>
      )}

      {loading && (
        <div className="loading-state">
          <LoaderCircle className="spinner" size={32} />
          <p>Loading enrichment queue...</p>
        </div>
      )}

      {!loading && !hasConsoleData && loadError && (
        <div className="error-message glass-panel" role="alert">
          <AlertTriangle size={18} />
          <span>Failed to load AI operations data: {loadError}</span>
        </div>
      )}

      {!loading && hasConsoleData && (
        <>
          {refreshError && <div className="ai-status-banner ai-status-error" role="alert">{refreshError}</div>}
          <div className="ai-metric-strip glass-panel" aria-label="AI enrichment summary">
            <div role="group" aria-label="Pending / eligible"><BrainCircuit size={18} aria-hidden="true" /><span>Pending / eligible</span><strong>{pendingEligibleDisplay}</strong></div>
            <div role="group" aria-label="Manual pending"><Orbit size={18} aria-hidden="true" /><span>Manual pending</span><strong>{displayCount(overviewCount(overview?.manual_pending_jobs))}</strong></div>
            <div role="group" aria-label="Needs job description"><Clock3 size={18} aria-hidden="true" /><span>Needs job description</span><strong>{displayCount(overviewCount(overview?.needs_job_description))}</strong></div>
            <div role="group" aria-label="Active runs"><Orbit size={18} aria-hidden="true" /><span>Active runs</span><strong>{activeRunsDisplay}</strong></div>
            <div role="group" aria-label={legacyFailureCount ? 'Failed attempts' : 'Failed jobs'}><AlertTriangle size={18} aria-hidden="true" /><span>{legacyFailureCount ? 'Failed attempts' : 'Failed jobs'}</span><strong>{failedJobsDisplay}</strong></div>
          </div>
          <p className="ai-console-copy ai-overview-population">
            Counts reflect the last successful overview read. Pending Jobs need initial enrichment or a refresh; Jobs reserved for a run are excluded.
            {legacyFailureCount
              ? ' Failed attempts count recorded run items; a Job may appear more than once.'
              : ' Failed Jobs have no recorded enrichment and their latest run attempt failed.'}
          </p>
          {!overviewReadReady || !monitorReadReady ? (
            <p className="ai-console-copy ai-console-command-readiness">
              Refresh the AI overview and monitor before starting a run or retrying from a monitor card. Stop on a monitor card also waits for a current monitor read.
            </p>
          ) : null}

              {actionMessage && <div className="ai-status-banner ai-status-success" role="status">{actionMessage}{actionRunId && <> <a href={`#ai?run=${encodeURIComponent(actionRunId)}`}>Inspect submitted run {actionRunId}</a></>}</div>}
              {actionError && (
                <div className="ai-status-banner ai-status-error" role="alert">
                  <span>{actionError}</span>
                  {actionErrorNeedsSettings && (
                    <>
                      {' Configure and successfully test the Jobs profile before retrying.'}
                      {' '}
                      <a href={buildSettingsRoute({ profile: 'jobs', returnToAI: true })}>Open AI Settings</a>
                    </>
                  )}
                </div>
              )}

          <div className="ai-console-grid">
            <section className="chart-wrapper glass-panel ai-console-panel ai-filter-panel">
              <div className="ai-console-header">
                <div>
                  <h3>Filtered Run</h3>
                  <p className="ai-console-copy">
                    Select a slice of the pending queue. Jobs launch oldest first.
                  </p>
                </div>
              </div>

              {selectedFilterGroups.length > 0 && (
                <section className="ai-selected-filters" aria-label="Selected filters">
                  <strong>Selected filters</strong>
                  <p>These selections stay in the run scope when current pending choices change. Remove a selection to change that scope.</p>
                  {selectedFilterGroups.map((group) => (
                    <div key={group.key}>
                      <span className="ai-selected-filter-label">{group.label}</span>
                      <ul aria-label={`${group.label} selections`}>
                        {[...new Set(filters[group.key])].map((value) => {
                          const option = group.options.find((item) => item.value === value);
                          const label = option?.label || (group.key === 'source_sites' && value === 'manual' ? 'Manual Entry' : value);
                          return (
                            <li key={value}>
                              <button
                                type="button"
                                aria-label={`Remove ${label} from ${group.label}`}
                                onClick={() => removeSelectedFilter(group.key, value)}
                              >
                                <span>{label}</span>
                                <X size={14} aria-hidden="true" />
                              </button>
                              {!option && !filterOptionsLoading && !filterOptionsError && <small>Not in current choices</small>}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </section>
              )}

              <div className="ai-filter-grid">
                <SearchableMultiSelect
                  label="Origins"
                  options={sourceOptions}
                  values={filters.source_sites}
                  onChange={updateSources}
                />
                {!manualOnly && (
                  <>
                    <SearchableMultiSelect
                      label="Source Classifications"
                      options={classificationOptions}
                      values={filters.source_classification_ids}
                      onChange={updateClassifications}
                    />
                    <SearchableMultiSelect
                      label="Source Subclassifications"
                      options={subclassificationOptions}
                      values={filters.source_subclassification_ids}
                      onChange={(value) => setFilters((current) => ({ ...current, source_subclassification_ids: value }))}
                    />
                  </>
                )}
              </div>

              {filterOptionsLoading && <p role="status">Loading filter choices…</p>}
              {filterOptionsError && <div className="ai-status-banner ai-status-error" role="alert">{filterOptionsError}. Filter choices are unavailable; existing selections are retained. <button type="button" disabled={filterOptionsLoading} onClick={() => setFilterRevision(value => value + 1)}>Retry filter choices</button></div>}

              <div className="ai-date-limit-grid">
                <label className="ai-input-group" htmlFor="posted-date-from">
                  <span>Posted from</span>
                  <input id="posted-date-from" type="date" value={filters.posted_date_from} onChange={(event) => setFilters((current) => ({ ...current, posted_date_from: event.target.value }))} />
                </label>
                <label className="ai-input-group" htmlFor="posted-date-to">
                  <span>Posted to</span>
                  <input id="posted-date-to" type="date" value={filters.posted_date_to} onChange={(event) => setFilters((current) => ({ ...current, posted_date_to: event.target.value }))} />
                </label>
                <label className="ai-input-group" htmlFor="pending-limit">
                  <span>Pending Limit</span>
                  <input
                    id="pending-limit"
                    type="number"
                    min="1"
                    step="1"
                    value={pendingLimit}
                    onChange={(event) => setPendingLimit(event.target.value)}
                  />
                </label>
              </div>

              {!ordinaryFiltersSelected && (
                <label className="ai-all-pending-check">
                  <input type="checkbox" checked={allPendingAcknowledged} onChange={(event) => setAllPendingAcknowledged(event.target.checked)} />
                  <span>I understand this will select from all pending AI-eligible jobs.</span>
                </label>
              )}

              <div className="ai-preview-summary" aria-live="polite">
                {previewLoading
                  ? 'Calculating preview…'
                  : previewError
                    ? previewError
                    : preview
                      ? `${Number(preview.matching_pending_count || 0).toLocaleString()} match · ${Number(preview.effective_item_count || 0).toLocaleString()} will run${Number(preview.excluded_item_count || 0) > 0 ? ` · ${Number(preview.excluded_item_count).toLocaleString()} excluded` : ''}`
                      : overviewReadReady && overviewPendingJobs === 0
                        ? 'No jobs are waiting for enrichment. Collect or add jobs, then return here to start a run.'
                        : 'Choose filters, or confirm all pending jobs, to preview the run.'}
              </div>

              {preview && <p className="ai-preview-explanation">Selected {Number(preview.selected_item_count ?? (Number(preview.effective_item_count || 0) + Number(preview.excluded_item_count || 0))).toLocaleString()} within the limit of {normalizedLimit.toLocaleString()}, oldest first. Exclusions are not replaced. This preview does not reserve jobs; the submitted run may contain a different count.</p>}

              {Number(preview?.excluded_item_count || 0) > 0 && (
                <div className="ai-exclusion-panel" data-testid="pending-exclusion-details">
                  <strong>{Number(preview.excluded_item_count).toLocaleString()} jobs will be excluded before execution.</strong>
                  <ul>
                    {(preview.excluded_items || []).map((detail) => (
                      <li key={`${detail.source_classification_id || 'missing'}-${detail.reason}`}>
                        <span>
                          {detail.source_classification_name || 'Unnamed source category'}
                          {detail.source_classification_id ? ` (${detail.source_classification_id})` : ''}
                          {' · '}{Number(detail.count || 0).toLocaleString()} jobs
                        </span>
                        <small>{detail.reason || 'Unsupported source taxonomy'}</small>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="ai-actions-row">
                <button type="button" className="ai-primary-button" disabled={!canLaunch} onClick={runPendingEnrichment}>
                  <Sparkles size={16} />
                  <span>Run {Number(preview?.effective_item_count || 0).toLocaleString()} filtered jobs</span>
                </button>
                <button type="button" className="ai-secondary-button" disabled={submitting} onClick={resetFilters}>
                  <RefreshCcw size={16} />
                  <span>Reset</span>
                </button>
              </div>

            </section>

            <section className="chart-wrapper glass-panel ai-console-panel ai-monitor-panel">
              <div className="ai-console-header">
                <div>
                  <h3>Run Monitor</h3>
                  <p className="ai-console-copy">
                    Track the current run and recent results. Retry failed jobs from their run card.
                  </p>
                </div>
              </div>

              <div className="ai-run-list ai-run-monitor">
                {monitorSlots.map((run, index) => {
                  const slotTitle = monitorHasActive
                    ? index === 0
                      ? 'Current Run'
                      : 'Previous Run'
                    : index === 0
                      ? 'Latest Run'
                      : 'Previous Run';

                  if (!run) {
                    return (
                      <article
                        key={slotTitle}
                        data-testid="run-monitor-card"
                        className="ai-run-card ai-monitor-card ai-run-card-empty"
                        aria-label={`${slotTitle} empty state`}
                      >
                        <div className="ai-run-topline">
                          <div className="ai-run-slot-title">{slotTitle}</div>
                          <div className="ai-run-status-badge ai-run-status-muted">{hasLoadedRuns ? 'empty' : consoleReads.runs.loading ? 'loading' : 'unavailable'}</div>
                        </div>
                        <p className="ai-empty-state">{hasLoadedRuns
                          ? 'No persisted run available in this monitor slot.'
                          : consoleReads.runs.loading
                            ? 'Loading run data…'
                            : 'Run data is unavailable. Retry the AI console read.'}</p>
                      </article>
                    );
                  }

                  const processedItems = Number(run.completed_items || 0)
                    + Number(run.failed_items || 0)
                    + Number(run.cancelled_items || 0)
                    + Number(run.excluded_items || 0);
                  const totalItems = Number(run.total_items || 0);
                  const remainingItems = Number.isFinite(Number(run.pending_items))
                    ? Number(run.pending_items)
                    : Math.max(0, totalItems - processedItems);
                  const normalizedStatus = normalizeRunStatus(run.status);
                  const statusTone = getRunStatusTone(normalizedStatus);
                  const active = isActiveRun(run);
                  const excludedItems = Number(run.excluded_items || 0);
                  const excludedDetails = Array.isArray(run.excluded_details) ? run.excluded_details : [];
                  const inProgressItems = Number.isFinite(Number(run.in_progress_items))
                    ? Number(run.in_progress_items)
                    : (active ? Math.max(0, totalItems - remainingItems - processedItems) : 0);
                  const latestStartedJobTitle = run.latest_started_job_title || run.current_job_title || 'Latest title unavailable yet';
                  const progressValue = totalItems ? Math.round((processedItems / totalItems) * 100) : 0;

                  const startedMs = parseDateMs(run.started_at);
                  const completedMs = parseDateMs(run.completed_at);
                  const completedLabel = formatRunTimestamp(run.completed_at);
                  const createdLabel = formatRunTimestamp(run.created_at);
                  const durationSeconds =
                    startedMs !== null && completedMs !== null ? Math.max(0, (completedMs - startedMs) / 1000) : null;
                  const activeRunFocus = describeActiveRunFocus({
                    status: run.status,
                    inProgressItems,
                    latestStartedJobTitle,
                    startedMs,
                    pendingGateReason: run.pending_gate_reason,
                    pendingGateProgress: run.pending_gate_progress,
                  });
                  const isQueuedPendingRun = normalizedStatus === 'pending' && startedMs === null;

                  return (
                    <article
                      key={run.id}
                      data-testid="run-monitor-card"
                      className={`ai-run-card ai-monitor-card ai-run-card-${statusTone}`}
                      aria-label={`${slotTitle} ${run.id}`}
                    >
                      <div className="ai-run-topline">
                        <div>
                          <div className="ai-run-slot-title">{slotTitle}</div>
                          <AIRunIdCopy key={run.id} runId={run.id} />
                          <div className="ai-run-source">{run.source_type === 'manual_pending' ? 'Manually started' : String(run.source_type || 'Unknown origin').replaceAll('_', ' ')}</div>
                        </div>
                        <div className={`ai-run-status-badge ai-run-status-${statusTone}`}>{normalizedStatus.replaceAll('_', ' ')}</div>
                      </div>

                      <div
                        className="ai-run-progress-track"
                        role="progressbar"
                        aria-label={`${slotTitle} progress`}
                        aria-valuenow={isQueuedPendingRun ? undefined : progressValue}
                        aria-valuetext={isQueuedPendingRun ? 'Queued for execution' : undefined}
                        aria-valuemin={0}
                        aria-valuemax={100}
                      >
                        <div
                          className={`ai-run-progress-fill ${active ? 'ai-run-progress-live' : ''}`}
                          style={{ width: `${progressValue}%` }}
                        />
                      </div>

                      <div className="ai-run-metrics">
                        <span><Clock3 size={14} /> Processed {processedItems}</span>
                        <span><CheckCircle2 size={14} /> Succeeded {run.completed_items}</span>
                        <span><AlertTriangle size={14} /> Failed {run.failed_items}</span>
                        <span><Square size={14} /> Cancelled {Number(run.cancelled_items || 0)}</span>
                        <span>Excluded {excludedItems}</span>
                        <span>Remaining {remainingItems}</span>
                      </div>

                      {active && (
                        <div className="ai-run-focus">
                          <span className="ai-run-focus-label">{activeRunFocus.label}</span>
                          <strong className="ai-run-focus-value">{activeRunFocus.value}</strong>
                          <span className="ai-run-focus-detail">{activeRunFocus.detail}</span>
                        </div>
                      )}

                      {run.trigger_crawl_job_id && <p><a href={buildCrawlTaskRoute(run.trigger_crawl_job_id)}>Open linked crawl task</a>{run.pending_gate_crawl_job_status ? ` · ${run.pending_gate_crawl_job_status.replaceAll('_', ' ')}` : ''}</p>}
                      {run.pending_gate_reason === 'waiting_for_ai_runtime' && <p><a href={buildSettingsRoute({ profile: 'jobs', returnToAI: true, returnRun: run.id })}>Configure and test AI runtime in Settings</a></p>}

                      {active ? (
                        <div className="ai-run-summary ai-run-summary-live">
                          <div className="ai-run-summary-title">
                            {isQueuedPendingRun ? 'Queued summary' : 'Live summary'}
                          </div>
                          <div className="ai-run-summary-body">
                            <span>{isQueuedPendingRun
                              ? run.pending_gate_reason === 'waiting_for_ingest_settle'
                                ? formatPendingGateProgress(run.pending_gate_progress, { compact: true })
                                : `Queued at ${createdLabel || '-'}`
                              : `Elapsed ${startedMs === null ? '-' : formatDurationShort((Date.now() - startedMs) / 1000)}`
                            }</span>
                            <span>Remaining {remainingItems}</span>
                          </div>
                        </div>
                      ) : normalizedStatus === 'completed' ? (
                        <div className="ai-run-summary ai-run-summary-terminal">
                          <div className="ai-run-summary-title">Completed summary</div>
                          <div className="ai-run-summary-body ai-run-summary-stack">
                            <span>Completed at {completedLabel || '-'}</span>
                            <span>
                              Duration {durationSeconds === null ? '-' : formatDurationShort(durationSeconds)}
                            </span>
                          </div>
                        </div>
                      ) : normalizedStatus === 'completed_with_exclusions' ? (
                        <div className="ai-run-summary ai-run-summary-terminal">
                          <div className="ai-run-summary-title">Completed with exclusions</div>
                          <div className="ai-run-summary-body ai-run-summary-stack">
                            <span>Succeeded {Number(run.completed_items || 0)}</span>
                            <span>Excluded {excludedItems}</span>
                            <span>Completed at {completedLabel || '-'}</span>
                            <span>
                              Duration {durationSeconds === null ? '-' : formatDurationShort(durationSeconds)}
                            </span>
                          </div>
                        </div>
                      ) : normalizedStatus === 'cancelled' ? (
                        <div className="ai-run-summary ai-run-summary-terminal">
                          <div className="ai-run-summary-title">Cancelled summary</div>
                          <div className="ai-run-summary-body ai-run-summary-stack">
                            <span>Succeeded {Number(run.completed_items || 0)}</span>
                            <span>Failed {Number(run.failed_items || 0)}</span>
                            <span>Cancelled {Number(run.cancelled_items || 0)}</span>
                          </div>
                        </div>
                      ) : (
                        <div className="ai-run-summary ai-run-summary-terminal">
                          <div className="ai-run-summary-title">Failure summary</div>
                          <div className="ai-run-summary-body ai-run-summary-stack">
                            <span>Failure count {Number(run.failed_items || 0)}</span>
                            {excludedItems > 0 && <span>Excluded {excludedItems}</span>}
                            {run.last_failed_job_title && (
                              <span>Last failed {run.last_failed_job_title}</span>
                            )}
                            {run.error_message && (
                              <span>{run.error_message}</span>
                            )}
                          </div>
                        </div>
                      )}

                      {excludedDetails.length > 0 && (
                        <div className="ai-run-summary ai-exclusion-panel" data-testid="run-exclusion-details">
                          <div className="ai-run-summary-title">Excluded by taxonomy</div>
                          <ul>
                            {excludedDetails.map((detail, detailIndex) => (
                              <li key={`${detail.source_classification_id || 'missing'}-${detail.reason || 'reason'}-${detailIndex}`}>
                                <span>
                                  {detail.source_classification_name || 'Unnamed source category'}
                                  {detail.source_classification_id ? ` (${detail.source_classification_id})` : ''}
                                  {' · '}{Number(detail.count || 0).toLocaleString()} jobs
                                </span>
                                <small>{detail.reason || 'Unsupported source taxonomy'}</small>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <div className="ai-run-actions">
                        <a href={`#ai?run=${encodeURIComponent(run.id)}`}>Inspect run outcomes</a>
                        {active && normalizeRunStatus(run.status) !== 'stopping' && (
                          <button type="button" className="ai-secondary-button" disabled={commands.busy || !monitorReadReady} onClick={() => stopRun(run)}>
                            <Square size={14} /> Stop
                          </button>
                        )}
                        {normalizeRunStatus(run.status) === 'stopping' && (
                          <button type="button" className="ai-secondary-button" disabled>
                            <LoaderCircle className="spinner" size={14} /> Stopping
                          </button>
                        )}
                        {isRetryableTerminalRun(run) && (
                          <button type="button" className="ai-secondary-button" disabled={commands.busy || !overviewReadReady || !monitorReadReady || overviewActiveRunsCount > 0 || Boolean(activeRun)} onClick={() => retryFailedItems(run)}>
                            <RefreshCcw size={14} /> Retry failed jobs ({Number(run.failed_items || 0)})
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          </div>
          <AIEnrichmentHistory revision={historyRevision} busy={commands.busy || !overviewReadReady} hasActiveRun={Boolean(activeRun) || overviewActiveRunsCount > 0} onRetry={retryFailedItems} onStop={stopRun} focusInitialSelection={!consoleRecoveryRequestedRef.current} />
        </>
      )}
    </section>
  );
}
