import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetchJson } from '../../api/client';

const RUN_POLL_INTERVAL_MS = 2000;

export function hasCompanyAIDescription(company) {
  return Boolean(company?.ai_description?.trim());
}

export function isActiveRun(run) {
  return Boolean(run && ['pending', 'running'].includes(String(run.status || '').toLowerCase()));
}

export function isTerminalRun(run) {
  return Boolean(run && ['completed', 'completed_with_failures', 'failed'].includes(String(run.status || '').toLowerCase()));
}

export function isQueuedRun(run) {
  return Boolean(run && String(run.status || '').toLowerCase() === 'pending');
}

export function getRunProgress(run) {
  if (!run) {
    return { processed: 0, total: 0 };
  }

  const processed = Number(run.completed_items || 0) + Number(run.failed_items || 0);
  return {
    processed,
    total: Number(run.total_items || 0),
  };
}

function getProgressValue(progress) {
  if (!progress.total) {
    return 0;
  }

  const roundedValue = Math.round((progress.processed / progress.total) * 100);
  if (progress.processed > 0) {
    return Math.min(Math.max(roundedValue, 1), 100);
  }

  return roundedValue;
}

function reconcileRunItemsByCompanyId(run, runItemsByCompanyId) {
  if (!run) {
    return {};
  }

  const nextRunItemsByCompanyId = {};

  for (const [companyId, item] of Object.entries(runItemsByCompanyId || {})) {
    const itemStatus = String(item?.status || '').toLowerCase();
    if (isTerminalRun(run) && ['pending', 'running'].includes(itemStatus)) {
      continue;
    }

    nextRunItemsByCompanyId[companyId] = item;
  }

  return nextRunItemsByCompanyId;
}

export function getCompanyStatus(company, run, runItem) {
  const itemStatus = String(runItem?.status || '').toLowerCase();

  if (itemStatus === 'failed') {
    return 'failed';
  }

  if (isTerminalRun(run)) {
    return hasCompanyAIDescription(company) ? 'ready' : 'pending';
  }

  if (itemStatus === 'pending') {
    return 'queued';
  }
  if (itemStatus === 'running') {
    return 'generating';
  }

  const currentCompanyId = `${run?.current_company_id || ''}`.trim();
  const companyId = `${company?.id || ''}`.trim();
  const matchesCurrentCompany = currentCompanyId
    ? currentCompanyId === companyId
    : run?.current_company_name === company.name;

  if (isActiveRun(run) && matchesCurrentCompany && !hasCompanyAIDescription(company)) {
    return 'generating';
  }

  return hasCompanyAIDescription(company) ? 'ready' : 'pending';
}

export function formatRunCompletionMessage(run) {
  const regenerate = run.mode === 'regenerate_existing';
  const status = String(run.status || '').toLowerCase();
  let outcome;
  if (status === 'completed') outcome = `Completed ${regenerate ? 'regenerating' : 'generating'}`;
  else if (status === 'completed_with_failures') outcome = `Completed with failures while ${regenerate ? 'regenerating' : 'generating'}`;
  else if (status === 'failed') outcome = `Failed to ${regenerate ? 'regenerate' : 'generate'}`;
  else return 'The latest run status is unavailable. Refresh to check its current state.';
  const summary = `${outcome} descriptions for ${run.total_items} companies. ${run.completed_items} succeeded, ${run.failed_items} failed.`;
  if (run.error_message) {
    return `${summary} ${run.error_message}`;
  }
  return summary;
}

export function getRunOutcomeTone(status) {
  const normalizedStatus = String(status || '').toLowerCase();
  if (normalizedStatus === 'completed') return 'success';
  if (normalizedStatus === 'completed_with_failures') return 'warning';
  if (normalizedStatus === 'failed') return 'danger';
  return 'muted';
}

export function getRunStatusLabel(status) {
  const normalizedStatus = String(status || '').toLowerCase();

  if (normalizedStatus === 'completed') return 'Completed';
  if (normalizedStatus === 'completed_with_failures') return 'Completed With Failures';
  if (normalizedStatus === 'failed') return 'Failed';
  if (normalizedStatus === 'running') return 'Running';
  if (normalizedStatus === 'pending') return 'Pending';
  return 'Unknown';
}

export function getCompanyStatusLabel(status) {
  if (status === 'queued') return 'Queued';
  if (status === 'generating') return 'Generating';
  if (status === 'failed') return 'Failed';
  if (status === 'ready') return 'AI Ready';
  return 'Awaiting AI';
}

export function getCompanyDescriptionText(company, status) {
  if (hasCompanyAIDescription(company)) return company.ai_description;
  if (status === 'queued') {
    return 'Queued for AI description generation.';
  }

  if (status === 'generating') {
    return 'Generating company description...';
  }

  if (status === 'failed') {
    return 'No saved AI description is available.';
  }

  return hasCompanyAIDescription(company) ? company.ai_description : 'No AI description yet. Generate one for this company.';
}

function buildRunItemsByCompanyId(items) {
  const nextRunItemsByCompanyId = {};

  for (const item of items || []) {
    const companyId = `${item.company_id || ''}`.trim();
    if (!companyId) {
      continue;
    }

    nextRunItemsByCompanyId[companyId] = item;
  }

  return nextRunItemsByCompanyId;
}

export default function useCompanyEnrichmentRun({
  apiUrl,
  appliedQuery,
  statusFilter,
  page,
  loadCompanies,
}) {
  const [actionError, setActionError] = useState(null);
  const [runReadError, setRunReadError] = useState(null);
  const [itemsReadError, setItemsReadError] = useState(null);
  const [isRefreshingRun, setIsRefreshingRun] = useState(false);
  const [isLoadingRunItems, setIsLoadingRunItems] = useState(false);
  const [itemsRefreshRevision, setItemsRefreshRevision] = useState(0);
  const [actionMessage, setActionMessage] = useState(null);
  const [currentRun, setCurrentRun] = useState(null);
  const [runItemsByCompanyId, setRunItemsByCompanyId] = useState({});
  const [isCreatingRun, setIsCreatingRun] = useState(false);
  const [webSearchEnabled, setWebSearchEnabled] = useState(false);
  const [runMode, setRunMode] = useState('generate_missing');
  const [requestedLimit, setRequestedLimit] = useState('50');
  const [webSearchCapability, setWebSearchCapability] = useState({
    available: false,
    reason: 'Checking Company Web Search capability...',
  });
  const [isPageVisible, setIsPageVisible] = useState(() => {
    if (typeof document === 'undefined') {
      return true;
    }

    return !document.hidden;
  });
  const mountedRef = useRef(true);
  const wasPageVisibleRef = useRef(typeof document === 'undefined' ? true : !document.hidden);
  const currentRunIdRef = useRef(null);
  const runRefreshInFlightRef = useRef(null);
  const runRefreshQueuedRef = useRef(false);
  const runRefreshControllerRef = useRef(null);
  const currentDiscoveryControllerRef = useRef(null);
  const manualRefreshRef = useRef(false);
  const latestLoadCompaniesRef = useRef({
    appliedQuery,
    statusFilter,
    page,
    loadCompanies,
  });

  const updateCurrentRun = useCallback((run) => {
    if (currentRunIdRef.current !== (run?.id || null)) {
      runRefreshControllerRef.current?.controller.abort();
      runRefreshInFlightRef.current = null;
      runRefreshQueuedRef.current = false;
      currentDiscoveryControllerRef.current?.abort();
      setRunReadError(null);
      setItemsReadError(null);
      setRunItemsByCompanyId({});
    }
    currentRunIdRef.current = run?.id || null;
    setCurrentRun(run);
  }, []);

  const loadRunItems = useCallback(async (runId, signal) => {
    const payload = await apiFetchJson(`${apiUrl}/api/companies/enrichment-runs/${runId}/items`, { signal });
    return buildRunItemsByCompanyId(payload.items);
  }, [apiUrl]);

  const fetchRunById = useCallback(async (runId, signal) => {
    return apiFetchJson(`${apiUrl}/api/companies/enrichment-runs/${runId}`, { signal });
  }, [apiUrl]);

  const refreshCurrentRun = useCallback(async ({ runId = null, queueAfterInFlight = false } = {}) => {
    const targetRunId = runId || currentRunIdRef.current;
    if (!targetRunId) {
      return null;
    }

    if (runRefreshInFlightRef.current
      && runRefreshControllerRef.current?.runId === targetRunId
      && !runRefreshControllerRef.current.controller.signal.aborted) {
      if (queueAfterInFlight) {
        runRefreshQueuedRef.current = true;
      }
      return runRefreshInFlightRef.current;
    }

    runRefreshControllerRef.current?.controller.abort();
    const flight = { runId: targetRunId, controller: new AbortController() };
    runRefreshControllerRef.current = flight;
    const refreshPromise = (async () => {
      const payload = await fetchRunById(targetRunId, flight.controller.signal);
      if (!mountedRef.current || flight.controller.signal.aborted
        || currentRunIdRef.current !== targetRunId) {
        return payload;
      }

      updateCurrentRun(payload);
      setRunItemsByCompanyId((previousRunItemsByCompanyId) => reconcileRunItemsByCompanyId(payload, previousRunItemsByCompanyId));
      setRunReadError(null);

      if (isTerminalRun(payload)) {
        const { appliedQuery: query, statusFilter: status, page: pageNumber, loadCompanies: reloadCompanies } = latestLoadCompaniesRef.current;
        await reloadCompanies({
          query,
          status,
          pageNumber,
        });
      }

      return payload;
    })();

    runRefreshInFlightRef.current = refreshPromise.finally(() => {
      if (runRefreshControllerRef.current !== flight) return;
      runRefreshControllerRef.current = null;
      runRefreshInFlightRef.current = null;
      if (runRefreshQueuedRef.current && mountedRef.current) {
        runRefreshQueuedRef.current = false;
        const nextRunId = currentRunIdRef.current;
        refreshCurrentRun({ runId: nextRunId }).catch((error) => {
          if (mountedRef.current && currentRunIdRef.current === nextRunId
            && error.name !== 'AbortError') setRunReadError(error.message);
        });
      }
    });

    return runRefreshInFlightRef.current;
  }, [fetchRunById, updateCurrentRun]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      currentDiscoveryControllerRef.current?.abort();
      runRefreshControllerRef.current?.controller.abort();
      runRefreshControllerRef.current = null;
      runRefreshInFlightRef.current = null;
      runRefreshQueuedRef.current = false;
    };
  }, []);

  useEffect(() => {
    latestLoadCompaniesRef.current = {
      appliedQuery,
      statusFilter,
      page,
      loadCompanies,
    };
  }, [appliedQuery, loadCompanies, page, statusFilter]);

  useEffect(() => {
    if (!currentRun?.id) {
      setRunItemsByCompanyId({});
      setIsLoadingRunItems(false);
      return undefined;
    }

    let cancelled = false;
    const controller = new AbortController();
    const run = currentRun;
    setIsLoadingRunItems(true);

    const refreshRunItems = async () => {
      try {
        const nextRunItemsByCompanyId = await loadRunItems(run.id, controller.signal);
        if (!cancelled && mountedRef.current && !controller.signal.aborted
          && currentRunIdRef.current === run.id) {
          setRunItemsByCompanyId(reconcileRunItemsByCompanyId(run, nextRunItemsByCompanyId));
          setItemsReadError(null);
        }
      } catch (error) {
        if (!cancelled && mountedRef.current && !controller.signal.aborted
          && currentRunIdRef.current === run.id) {
          setItemsReadError(error.message);
        }
      } finally {
        if (!cancelled && mountedRef.current && !controller.signal.aborted
          && currentRunIdRef.current === run.id) setIsLoadingRunItems(false);
      }
    };

    refreshRunItems();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [currentRun, itemsRefreshRevision, loadRunItems]);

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

  const loadLatestRun = useCallback(async () => {
    currentDiscoveryControllerRef.current?.abort();
    const controller = new AbortController();
    currentDiscoveryControllerRef.current = controller;
    const initialRunId = currentRunIdRef.current;
      try {
        const payload = await apiFetchJson(`${apiUrl}/api/companies/enrichment-runs/current`, {
          signal: controller.signal,
        });
        if (!mountedRef.current || controller.signal.aborted
          || currentDiscoveryControllerRef.current !== controller
          || currentRunIdRef.current !== initialRunId) {
          return;
        }

        updateCurrentRun(payload);
        setRunReadError(null);
        return payload;
      } catch (error) {
        if (mountedRef.current && !controller.signal.aborted
          && currentDiscoveryControllerRef.current === controller
          && currentRunIdRef.current === initialRunId) {
          setRunReadError(error.message);
        }
      }
  }, [apiUrl, updateCurrentRun]);

  useEffect(() => {
    loadLatestRun();
    return () => currentDiscoveryControllerRef.current?.abort();
  }, [loadLatestRun]);

  const refreshRunStatus = async () => {
    if (manualRefreshRef.current) return;
    manualRefreshRef.current = true;
    setIsRefreshingRun(true);
    const targetRunId = currentRunIdRef.current;
    try {
      if (targetRunId) await refreshCurrentRun({ runId: targetRunId });
      else await loadLatestRun();
      if (mountedRef.current && (!targetRunId || currentRunIdRef.current === targetRunId)) {
        setItemsRefreshRevision((revision) => revision + 1);
      }
    } catch (error) {
      if (mountedRef.current && currentRunIdRef.current === targetRunId
        && error.name !== 'AbortError') setRunReadError(error.message);
    } finally {
      manualRefreshRef.current = false;
      if (mountedRef.current) setIsRefreshingRun(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    const loadWebSearchCapability = async () => {
      try {
        const payload = await apiFetchJson(`${apiUrl}/api/capabilities`, {
          signal: controller.signal,
        });
        const capability = payload?.ai?.companies?.web_search || {};
        if (!cancelled && mountedRef.current) {
          const available = capability.available === true;
          setWebSearchCapability({
            available,
            reason: available
              ? null
              : capability.reason || 'Test the Company profile to enable Web Search.',
          });
          if (!available) {
            setWebSearchEnabled(false);
          }
        }
      } catch (error) {
        if (!cancelled && mountedRef.current) {
          setWebSearchCapability({
            available: false,
            reason: error.message,
          });
          setWebSearchEnabled(false);
        }
      }
    };

    loadWebSearchCapability();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [apiUrl]);

  useEffect(() => {
    if (!isActiveRun(currentRun) || !isPageVisible) {
      return undefined;
    }

    let cancelled = false;
    let timeoutId;

    const poll = async () => {
      let shouldContinuePolling = true;

      try {
        const payload = await refreshCurrentRun({ runId: currentRun.id });
        if (cancelled) {
          return;
        }

        if (isTerminalRun(payload)) {
          shouldContinuePolling = false;
          return;
        }
      } catch (error) {
        if (!cancelled) {
          setRunReadError(error.message);
        }
      } finally {
        if (!cancelled && shouldContinuePolling) {
          timeoutId = window.setTimeout(poll, RUN_POLL_INTERVAL_MS);
        }
      }
    };

    timeoutId = window.setTimeout(poll, RUN_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      if (timeoutId) {
        window.clearTimeout(timeoutId);
      }
    };
  }, [currentRun, isPageVisible, refreshCurrentRun]);

  useEffect(() => {
    const wasPageVisible = wasPageVisibleRef.current;
    wasPageVisibleRef.current = isPageVisible;

    if (!isPageVisible || wasPageVisible || !isActiveRun(currentRun)) {
      return undefined;
    }

    let cancelled = false;

    const refreshNow = async () => {
      try {
        await refreshCurrentRun({
          runId: currentRun.id,
          queueAfterInFlight: true,
        });
      } catch (error) {
        if (!cancelled && mountedRef.current) {
          setRunReadError(error.message);
        }
      }
    };

    refreshNow();

    return () => {
      cancelled = true;
    };
  }, [currentRun, isPageVisible, refreshCurrentRun]);

  const createRun = async () => {
    const normalizedLimit = Number(requestedLimit);
    if (!Number.isInteger(normalizedLimit) || normalizedLimit < 1) {
      setActionError('Run size must be a positive whole number.');
      return false;
    }
    if (
      runMode === 'regenerate_existing'
      && !window.confirm('Regenerate will replace existing Company descriptions after each successful item. Continue?')
    ) {
      return false;
    }
    setIsCreatingRun(true);
    setActionError(null);
    setActionMessage(null);

    try {
      const response = await fetch(`${apiUrl}/api/companies/enrichment-runs`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          web_search_enabled: webSearchEnabled,
          mode: runMode,
          requested_limit: normalizedLimit,
          regenerate_confirmed: runMode === 'regenerate_existing',
        }),
      });
      if (!response.ok) {
        const errorPayload = await response.json().catch(() => null);
        throw new Error(
          typeof errorPayload?.detail === 'string'
            ? errorPayload.detail
            : 'Failed to start company enrichment run',
        );
      }

      const payload = await response.json();
      if (payload?.status === 'empty' && payload?.run === null) {
        updateCurrentRun(null);
        setActionMessage(
          runMode === 'regenerate_existing'
            ? 'No Companies with existing AI descriptions are eligible.'
            : 'All Companies already have AI descriptions.',
        );
        return true;
      }

      const runPayload = payload.run || payload;
      updateCurrentRun(runPayload);
      setWebSearchEnabled(false);
      setActionMessage(
        `${runPayload.mode === 'regenerate_existing' ? 'Regenerate' : 'Generate'} run started${runPayload.web_search_enabled ? ' with Web Search' : ''}.`,
      );

      if (isActiveRun(runPayload)) {
        try {
          await refreshCurrentRun({ runId: runPayload.id });
        } catch (error) {
          if (mountedRef.current && currentRunIdRef.current === runPayload.id
            && error.name !== 'AbortError') setRunReadError(error.message);
        }
      }

      return true;
    } catch (error) {
      setActionError(error.message);
      return false;
    } finally {
      setIsCreatingRun(false);
    }
  };

  const retryFailed = async () => {
    if (!currentRun?.id || Number(currentRun.failed_items || 0) < 1) return false;
    setIsCreatingRun(true);
    setActionError(null);
    try {
      const payload = await apiFetchJson(
        `${apiUrl}/api/companies/enrichment-runs/${currentRun.id}/retry-failed`,
        { method: 'POST' },
      );
      updateCurrentRun(payload);
      setActionMessage(`Retrying ${payload.total_items} failed Company item(s).`);
      return true;
    } catch (error) {
      setActionError(error.message);
      return false;
    } finally {
      setIsCreatingRun(false);
    }
  };

  const getCompanyRunState = (company) => {
    const runItem = runItemsByCompanyId[company.id] || null;
    const status = getCompanyStatus(company, currentRun, runItem);

    return {
      runItem,
      status,
      statusLabel: getCompanyStatusLabel(status),
      descriptionText: getCompanyDescriptionText(company, status),
      failureMessage: status === 'failed'
        ? runItem?.error_message || 'Description generation failed for this company.'
        : null,
    };
  };

  const progress = getRunProgress(currentRun);
  const progressValue = getProgressValue(progress);
  const remainingCount = currentRun
    ? Math.max(Number(currentRun.pending_items || 0), 0)
    : 0;
  const hasActiveRun = isActiveRun(currentRun);
  const hasQueuedRun = isQueuedRun(currentRun);
  const hasTerminalRun = isTerminalRun(currentRun);
  const batchButtonLabel = hasActiveRun
    ? (hasQueuedRun ? 'Generation queued' : 'Generation in progress')
    : isCreatingRun
      ? 'Starting generation...'
      : runMode === 'regenerate_existing'
        ? 'Regenerate Existing Descriptions'
        : 'Generate Missing Descriptions';
  const terminalMessage = currentRun && !hasActiveRun ? formatRunCompletionMessage(currentRun) : null;

  return {
    currentRun,
    runItemsByCompanyId,
    actionError,
    runReadError,
    itemsReadError,
    isRefreshingRun: isRefreshingRun || isLoadingRunItems,
    refreshRunStatus,
    actionMessage,
    isCreatingRun,
    hasActiveRun,
    hasQueuedRun,
    hasTerminalRun,
    progress,
    progressValue,
    remainingCount,
    batchButtonLabel,
    terminalMessage,
    webSearchEnabled,
    setWebSearchEnabled,
    webSearchCapability,
    runMode,
    setRunMode,
    requestedLimit,
    setRequestedLimit,
    createRun,
    retryFailed,
    getCompanyRunState,
  };
}
