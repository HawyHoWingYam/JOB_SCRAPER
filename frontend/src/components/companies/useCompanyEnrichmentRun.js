import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetchJson } from '../../api/client';
import { normalizeRequestError } from '../requestDiagnosticUtils';
import { decodeCompanyRunItems, decodeCompanyRunResponse } from './companyRunResponses';
import { decodeCompanyCommandReceipt } from './companyCommandReceipt';
import useRunCommandRecovery from '../useRunCommandRecovery';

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

  for (const item of items) {
    nextRunItemsByCompanyId[item.company_id] = item;
  }

  return nextRunItemsByCompanyId;
}

export default function useCompanyEnrichmentRun({
  apiUrl,
  appliedQuery,
  statusFilter,
  page,
  loadCompanies,
  companyIds = null,
}) {
  const itemScopeKey = companyIds === null ? null : JSON.stringify([...new Set(companyIds)].sort());
  const [actionError, setActionError] = useState(null);
  const [actionRequestId, setActionRequestId] = useState(null);
  const [runReadError, setRunReadError] = useState(null);
  const [itemsReadError, setItemsReadError] = useState(null);
  const [isRefreshingRun, setIsRefreshingRun] = useState(false);
  const [isLoadingRunItems, setIsLoadingRunItems] = useState(false);
  const [itemsRefreshRevision, setItemsRefreshRevision] = useState(0);
  const [actionMessage, setActionMessage] = useState(null);
  const [currentRun, setCurrentRun] = useState(null);
  const [runItemsByCompanyId, setRunItemsByCompanyId] = useState({});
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
  const pendingVisibilityRunRef = useRef(null);
  const currentRunIdRef = useRef(null);
  const acknowledgedRunIdRef = useRef(null);
  const runRefreshInFlightRef = useRef(null);
  const runRefreshQueuedRef = useRef(false);
  const runRefreshControllerRef = useRef(null);
  const currentDiscoveryControllerRef = useRef(null);
  const itemRequestScopeRef = useRef(null);
  const manualRefreshRef = useRef(false);
  const latestLoadCompaniesRef = useRef({
    appliedQuery,
    statusFilter,
    page,
    loadCompanies,
  });

  const updateCurrentRun = useCallback((run) => {
    if (currentRunIdRef.current !== (run?.id || null)) {
      pendingVisibilityRunRef.current = null;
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

  const loadRunItems = useCallback(async (runId, ids, signal) => {
    const params = new URLSearchParams();
    for (const id of ids) params.append('company_ids', id);
    const payload = await apiFetchJson(`${apiUrl}/api/companies/enrichment-runs/${runId}/items?${params}`, { signal });
    if (signal.aborted) return {};
    return buildRunItemsByCompanyId(decodeCompanyRunItems(payload, runId, ids));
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

      decodeCompanyRunResponse(payload, { runId: targetRunId });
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
            && error.name !== 'AbortError') setRunReadError(normalizeRequestError(error));
        });
      }
    });

    return runRefreshInFlightRef.current;
  }, [fetchRunById, updateCurrentRun]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      pendingVisibilityRunRef.current = null;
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
    if (!currentRun?.id || itemScopeKey === null) {
      setRunItemsByCompanyId({});
      setIsLoadingRunItems(false);
      return undefined;
    }

    const ids = JSON.parse(itemScopeKey);
    const requestScope = `${currentRun.id}:${itemScopeKey}`;
    if (itemRequestScopeRef.current !== requestScope) {
      itemRequestScopeRef.current = requestScope;
      const visibleIds = new Set(ids);
      setRunItemsByCompanyId(previous => Object.fromEntries(
        Object.entries(previous).filter(([id]) => visibleIds.has(id)),
      ));
      setItemsReadError(null);
    }
    if (ids.length === 0) {
      setIsLoadingRunItems(false);
      return undefined;
    }

    let cancelled = false;
    const controller = new AbortController();
    const run = currentRun;
    setIsLoadingRunItems(true);

    const refreshRunItems = async () => {
      try {
        const nextRunItemsByCompanyId = await loadRunItems(run.id, ids, controller.signal);
        if (!cancelled && mountedRef.current && !controller.signal.aborted
          && currentRunIdRef.current === run.id) {
          setRunItemsByCompanyId(reconcileRunItemsByCompanyId(run, nextRunItemsByCompanyId));
          setItemsReadError(null);
        }
      } catch (error) {
        if (!cancelled && mountedRef.current && !controller.signal.aborted
          && currentRunIdRef.current === run.id) {
          setItemsReadError(normalizeRequestError(error));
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
  }, [currentRun, itemScopeKey, itemsRefreshRevision, loadRunItems]);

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

  const loadLatestRun = useCallback(async ({ runId = null, throwOnError = false, refreshCompanies = false } = {}) => {
    currentDiscoveryControllerRef.current?.abort();
    const controller = new AbortController();
    currentDiscoveryControllerRef.current = controller;
    const initialRunId = currentRunIdRef.current;
      try {
        const payload = await apiFetchJson(`${apiUrl}/api/companies/enrichment-runs/${runId ? encodeURIComponent(runId) : 'current'}`, {
          signal: controller.signal,
        });
        if (!mountedRef.current || controller.signal.aborted
          || currentDiscoveryControllerRef.current !== controller
          || currentRunIdRef.current !== initialRunId) {
          return;
        }

        decodeCompanyRunResponse(payload, { allowNull: runId === null, runId });
        updateCurrentRun(payload);
        setRunReadError(null);
        if (runId && acknowledgedRunIdRef.current === runId) acknowledgedRunIdRef.current = null;
        if ((runId || refreshCompanies) && isTerminalRun(payload)) {
          const { appliedQuery: query, statusFilter: status, page: pageNumber, loadCompanies: reloadCompanies } = latestLoadCompaniesRef.current;
          await reloadCompanies({ query, status, pageNumber });
        }
        return payload;
      } catch (error) {
        if (mountedRef.current && !controller.signal.aborted
          && currentDiscoveryControllerRef.current === controller
          && currentRunIdRef.current === initialRunId) {
          setRunReadError(normalizeRequestError(error));
          if (throwOnError) throw error;
        }
      }
  }, [apiUrl, updateCurrentRun]);

  const commands = useRunCommandRecovery({
    storageKey: 'company-enrichment-command-review:v1',
    sendCommand: async ({ kind, sourceRunId, body, signal }) => {
      const path = kind === 'create' ? '/api/companies/enrichment-runs'
        : `/api/companies/enrichment-runs/${encodeURIComponent(sourceRunId)}/retry-failed`;
      const payload = await apiFetchJson(`${apiUrl}${path}`, { method: 'POST', signal,
        ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
      return decodeCompanyCommandReceipt(payload, kind);
    },
    onAccepted: async (kind, receipt) => {
      setActionError(null); setActionRequestId(null);
      if (receipt.status === 'empty') {
        setActionMessage(runMode === 'regenerate_existing'
          ? 'No Companies with existing AI descriptions are eligible.' : 'All Companies already have AI descriptions.');
        return;
      }
      setWebSearchEnabled(false);
      acknowledgedRunIdRef.current = receipt.id;
      setActionMessage(`Company run ${receipt.id} acknowledged for ${receipt.total_items} item(s). Reading current status.`);
      await loadLatestRun({ runId: receipt.id });
    },
    onRejected: error => { setActionError(error.message); setActionRequestId(normalizeRequestError(error).requestId); },
    reviewCommand: async (record, signal) => {
      const targetId = record.returnedRunId || record.sourceRunId;
      const results = await Promise.allSettled([
        loadLatestRun({ throwOnError: true, refreshCompanies: true }),
        targetId ? fetchRunById(targetId, signal).then(value => decodeCompanyRunResponse(value, { runId: targetId }))
          .catch(error => { if (error.status === 404) return { id: targetId, missing: true }; throw error; }) : Promise.resolve(null),
      ]);
      const failure = results.find(result => result.status === 'rejected');
      if (failure) throw failure.reason;
      if (results[0].value === undefined) throw new Error('Current Company run data is unavailable. Retry checking current runs.');
      return { current: results[0].value, target: results[1].value };
    },
  });
  const isCreatingRun = commands.pending;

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
      if (acknowledgedRunIdRef.current) await loadLatestRun({ runId: acknowledgedRunIdRef.current });
      else if (targetRunId) await refreshCurrentRun({ runId: targetRunId });
      else await loadLatestRun();
      if (mountedRef.current && (!targetRunId || currentRunIdRef.current === targetRunId)) {
        setItemsRefreshRevision((revision) => revision + 1);
      }
    } catch (error) {
      if (mountedRef.current && currentRunIdRef.current === targetRunId
        && error.name !== 'AbortError') setRunReadError(normalizeRequestError(error));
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
            requestId: null,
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
          const failure = normalizeRequestError(error);
          setWebSearchCapability({
            available: false,
            reason: failure.message,
            requestId: failure.requestId,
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
    // A status update replaces currentRun and its item effect. Wait for the
    // bounded item read so ordinary polling cannot repeatedly cancel it.
    if (!isActiveRun(currentRun) || !isPageVisible || isLoadingRunItems) {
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
          setRunReadError(normalizeRequestError(error));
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
  }, [currentRun, isPageVisible, isLoadingRunItems, refreshCurrentRun]);

  useEffect(() => {
    const wasPageVisible = wasPageVisibleRef.current;
    wasPageVisibleRef.current = isPageVisible;

    if (!isPageVisible || !isActiveRun(currentRun)) {
      pendingVisibilityRunRef.current = null;
      return undefined;
    }
    if (!wasPageVisible) pendingVisibilityRunRef.current = currentRun.id;
    if (pendingVisibilityRunRef.current !== currentRun.id || isLoadingRunItems) {
      return undefined;
    }
    pendingVisibilityRunRef.current = null;

    let cancelled = false;

    const refreshNow = async () => {
      try {
        await refreshCurrentRun({
          runId: currentRun.id,
          queueAfterInFlight: true,
        });
      } catch (error) {
        if (!cancelled && mountedRef.current) {
          setRunReadError(normalizeRequestError(error));
        }
      }
    };

    refreshNow();

    return () => {
      cancelled = true;
    };
  }, [currentRun, isPageVisible, isLoadingRunItems, refreshCurrentRun]);

  const createRun = async () => {
    if (commands.isBlocked() || runReadError || acknowledgedRunIdRef.current || isActiveRun(currentRun)) return false;
    const normalizedLimit = Number(requestedLimit);
    if (!Number.isInteger(normalizedLimit) || normalizedLimit < 1) {
      setActionError('Run size must be a positive whole number.');
      setActionRequestId(null);
      return false;
    }
    if (
      runMode === 'regenerate_existing'
      && !window.confirm(`Regenerate descriptions for up to ${normalizedLimit} ${normalizedLimit === 1 ? 'Company' : 'Companies'} across the saved collection. Only Companies with saved descriptions are eligible. List search, status, and page do not limit this run. Each successful item replaces its saved description. Continue?`)
    ) {
      return false;
    }
    setActionError(null);
    setActionRequestId(null);
    setActionMessage(null);
    return commands.command('create', null, { web_search_enabled: webSearchEnabled,
      mode: runMode, requested_limit: normalizedLimit, regenerate_confirmed: runMode === 'regenerate_existing' });
  };

  const retryFailed = async () => {
    if (commands.isBlocked() || runReadError || acknowledgedRunIdRef.current || isActiveRun(currentRun) || !currentRun?.id || Number(currentRun.failed_items || 0) < 1) return false;
    setActionError(null);
    setActionRequestId(null); setActionMessage(null);
    return commands.command('retry', currentRun.id);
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
    actionRequestId,
    commands,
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
