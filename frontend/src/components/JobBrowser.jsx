import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Building2, MapPin, CalendarDays, BrainCircuit, ExternalLink, Activity } from 'lucide-react';
import SearchBar from './SearchBar';
import FilterPanel from './FilterPanel';
import RecentSearches from './RecentSearches';
import SavedSearches from './SavedSearches';
import PaginationControl from './PaginationControl';
import JobDetailModal from './JobDetailModal';
import PostedDate from './PostedDate';
import { API_BASE_URL, apiPath } from '../api/base';
import { apiFetchBlobResponse, apiFetchJson } from '../api/client';
import { watchRequestRoute } from '../utils/requestRouteOwnership';
import { fetchCapabilities } from '../api/capabilities';
import { hashForJobsRoute, parseJobsRoute } from '../appRoute';
import {
    createEmptyJobBrowserLayer,
    createEmptyJobBrowserScope,
    appendLayerToScope,
    hasPendingLayerChanges,
    normalizeLayerForSubmit,
    restoredDraftsAreEqual,
    removeLayerFromScope,
    replaceLayerInScope,
    replaceScopeWithLayer,
} from './jobBrowserScopeUtils';
import {
    clearJobBrowserSession,
    readJobBrowserSessionResult,
    writeJobBrowserSession,
} from './jobBrowserSessionStorage';
import { summarizeJobBrowserLayer } from './jobBrowserLayerSummary';
import {
    clearJobBrowserSearchHistory,
    getJobBrowserSearchHistoryStorage,
    readJobBrowserSearchHistory,
    recordJobBrowserSearchHistory,
} from './jobBrowserSearchHistory';
import { formatExperienceDisplay } from '../utils/experienceDisplay';
import { formatSalaryDisplay } from '../utils/salaryDisplay';
import { readableJoinedText } from '../utils/readableText';
import { getJobBrowserResultFreshness } from '../utils/jobBrowserResultFreshness';
import RequestDiagnostic from './RequestDiagnostic';
import { normalizeRequestError } from './requestDiagnosticUtils';
import { decodeJobBrowserResults } from './jobBrowserResponses';
import { decodeJobBrowserFacetResponse } from './jobBrowserFacetResponses';
import {
    countPendingQueryChanges,
    getDatePresetForQuery,
    getDatePresetRange,
    getDateValidationDetails,
} from './jobBrowserQueryUtils';
import './JobBrowser.css';

const AI_FRESHNESS_LABELS = new Map([
    ['current', 'AI analysis matches saved job facts'],
    ['stale', 'AI analysis may be out of date'],
    ['not_enriched', 'No saved AI analysis yet'],
]);

function hasQueryValue(value) {
    if (Array.isArray(value)) {
        return value.length > 0;
    }
    return value !== '' && value != null;
}

function isLayerEmpty(layer) {
    const normalized = normalizeLayerForSubmit(layer);
    const filters = normalized.structured_filters;
    return !normalized.text_expression && !Object.values(filters).some(hasQueryValue);
}

function downloadBlob(blob, filename) {
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(objectUrl);
}

function createScopeFromRouteHash(routeHash) {
    const route = parseJobsRoute(routeHash);
    if (route.skillIds.length === 0 && !route.sourceSite) {
        return createEmptyJobBrowserScope();
    }

    const layer = createEmptyJobBrowserLayer('root');
    layer.structured_filters = {
        ...layer.structured_filters,
        skill_ids: route.skillIds,
        source_site: route.sourceSite,
    };
    return replaceScopeWithLayer(createEmptyJobBrowserScope(), layer);
}

function routeFiltersFromScope(scope) {
    if (!scope?.layers?.length) {
        return { skillIds: [] };
    }
    if (scope.layers.length !== 1) return null;

    const layer = normalizeLayerForSubmit(scope.layers[0]);
    if (layer.text_expression) return null;

    const supportedKeys = new Set(['skill_ids', 'source_site']);
    const hasUnsupportedFilter = Object.entries(layer.structured_filters).some(
        ([key, value]) => !supportedKeys.has(key) && hasQueryValue(value),
    );
    if (hasUnsupportedFilter) return null;

    return {
        skillIds: layer.structured_filters.skill_ids || [],
        sourceSite: layer.structured_filters.source_site || '',
    };
}

function getJobBrowserSessionStorage() {
    if (typeof window === 'undefined') return null;
    try {
        return window.sessionStorage;
    } catch {
        return null;
    }
}

function JobBrowser({
    routeHash = typeof window === 'undefined' ? '#jobs' : window.location.hash,
}) {
    const searchRequestSequenceRef = useRef(0);
    const searchAbortControllerRef = useRef(null);
    const facetRequestSequenceRef = useRef(0);
    const facetAbortControllerRef = useRef(null);
    const capabilitiesPendingRef = useRef(true);
    const exportAbortControllerRef = useRef(null);
    const lastWrittenRouteHashRef = useRef(null);
    const acceptedSessionPersistenceRef = useRef(true);
    const viewButtonRefs = useRef(new Map());
    const queryConsoleRef = useRef(null);
    const appliedLayersRef = useRef(null);
    const draftFocusRecoveryRef = useRef(null);
    const browserHeadingRef = useRef(null);
    const [jobs, setJobs] = useState([]);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState(null);
    const [lastResultReadAt, setLastResultReadAt] = useState(null);
    const [resultAnnouncement, setResultAnnouncement] = useState('');
    const [resultRequest, setResultRequest] = useState(null);
    const [searchError, setSearchError] = useState('');
    const [exportError, setExportError] = useState(null);
    const [exportRejection, setExportRejection] = useState(null);
    const [exportStatus, setExportStatus] = useState('');
    const [exportMaxRows, setExportMaxRows] = useState(null);
    const [rankedResultLimit, setRankedResultLimit] = useState(null);
    const [exportFilterFocusRevision, setExportFilterFocusRevision] = useState(0);
    const [isExporting, setIsExporting] = useState(false);
    const [draftLayer, setDraftLayer] = useState(createEmptyJobBrowserLayer);
    const [restoredHistoryScope, setRestoredHistoryScope] = useState(null);
    const [sessionRestoreError, setSessionRestoreError] = useState(null);
    const latestHistoryDraftRef = useRef(null);
    const [searchHistory, setSearchHistory] = useState(() => (
        readJobBrowserSearchHistory(getJobBrowserSearchHistoryStorage())
    ));
    const updateSearchHistory = (result, status = '') => {
        if (result.error) {
            setSearchHistory(current => ({ ...current, error: result.error, status: '' }));
            return false;
        }
        setSearchHistory({ ...result, status });
        return true;
    };
    const [activeScope, setActiveScope] = useState(createEmptyJobBrowserScope);
    const [editingLayerId, setEditingLayerId] = useState(null);
    const [filtersExpanded, setFiltersExpanded] = useState(false);
    const [filterOptions, setFilterOptions] = useState({
        sources: [],
        employment_types: [],
        source_classifications: [],
    });
    const [isFacetsLoading, setIsFacetsLoading] = useState(false);
    const [facetsError, setFacetsError] = useState(null);
    const [pagination, setPagination] = useState({
        page: 1,
        pageSize: 24,
        total: 0,
        totalPages: 0
    });
    const [selectedJobId, setSelectedJobId] = useState(null);
    const [retrievalMode, setRetrievalMode] = useState('lexical');
    const [appliedRetrievalMode, setAppliedRetrievalMode] = useState('lexical');
    const [resultKind, setResultKind] = useState('exhaustive');
    const [capabilities, setCapabilities] = useState(null);
    const [capabilitiesLoading, setCapabilitiesLoading] = useState(true);
    const [capabilitiesError, setCapabilitiesError] = useState(null);
    const [capabilitiesRevision, setCapabilitiesRevision] = useState(0);

    const draftBaselineLayer = editingLayerId
        ? activeScope.layers.find((layer) => layer.client_id === editingLayerId)
            || createEmptyJobBrowserLayer()
        : createEmptyJobBrowserLayer();
    const hasPendingChanges = hasPendingLayerChanges(draftBaselineLayer, draftLayer);
    const pendingChangeCount = countPendingQueryChanges({
        search_query: draftBaselineLayer.text_expression,
        ...draftBaselineLayer.structured_filters,
    }, {
        search_query: draftLayer.text_expression,
        ...draftLayer.structured_filters,
    });
    const hasModeChanges = retrievalMode !== appliedRetrievalMode;
    const pendingSearchScope = restoredHistoryScope?.layers.length
        ? replaceLayerInScope(restoredHistoryScope, draftLayer.client_id, draftLayer)
        : isLayerEmpty(draftLayer) ? createEmptyJobBrowserScope()
            : replaceScopeWithLayer(createEmptyJobBrowserScope(), { ...draftLayer, client_id: 'root' });
    const restoredMultipleLayers = Boolean(restoredHistoryScope && pendingSearchScope.layers.length > 1);
    latestHistoryDraftRef.current = {
        base: restoredHistoryScope, scope: pendingSearchScope,
        layer: normalizeLayerForSubmit(draftLayer), mode: retrievalMode,
    };
    const restoredEditorIndex = restoredHistoryScope?.layers.length
        ? pendingSearchScope.layers.findIndex(layer => layer.client_id === draftLayer.client_id) : 0;
    const restoredRangeValidations = restoredHistoryScope
        ? pendingSearchScope.layers.map(layer => getDateValidationDetails(layer.structured_filters)) : [];
    const hasInvalidRestoredRanges = restoredRangeValidations.some(validation => validation.message);
    const unappliedChangeCount = pendingChangeCount + Number(hasModeChanges);
    const editingLayerNumber = activeScope.layers.findIndex((layer) => layer.client_id === editingLayerId) + 1;
    const appliedModeLabel = { lexical: 'Keyword', semantic: 'Meaning', hybrid: 'Combined' }[appliedRetrievalMode];
    const draftDatePreset = getDatePresetForQuery(draftLayer.structured_filters);
    const dateValidation = getDateValidationDetails(draftLayer.structured_filters);
    const dateValidationError = dateValidation.message;
    const semanticAvailable = !capabilitiesLoading && capabilities?.search?.semantic?.available === true;
    const hybridAvailable = !capabilitiesLoading && capabilities?.search?.hybrid?.available === true;
    const draftModeUnavailable = (retrievalMode === 'semantic' && !semanticAvailable)
        || (retrievalMode === 'hybrid' && !hybridAvailable);
    const unavailableModes = [
        ['semantic', 'Meaning', semanticAvailable],
        ['hybrid', 'Combined', hybridAvailable],
    ].filter(([, , available]) => !available);
    const retrievalConfigurationMissing = unavailableModes.some(([mode]) => (
        capabilities?.search?.[mode]?.reason === 'retrieval_api_url_not_configured'
    ));
    const knownOversizedExport = exportMaxRows !== null && pagination.total > exportMaxRows;
    const exportBlocked = knownOversizedExport || exportRejection !== null;
    const emptyReadRetained = isLoading || Boolean(error) || Boolean(searchError);
    const emptySavedCorpus = activeScope.layers.length === 0
        && appliedRetrievalMode === 'lexical' && resultKind === 'exhaustive';
    const resultFreshness = getJobBrowserResultFreshness(lastResultReadAt);

    const syncRouteToScope = (scope) => {
        if (typeof window === 'undefined') return;
        const routeFilters = routeFiltersFromScope(scope);
        const nextHash = routeFilters ? hashForJobsRoute(routeFilters) : '#jobs';
        if (window.location.hash === nextHash) return;
        lastWrittenRouteHashRef.current = nextHash;
        window.location.hash = nextHash;
    };

    const fetchFacets = async ({ scope, retrievalMode: requestedRetrievalMode }) => {
        const requestSequence = facetRequestSequenceRef.current + 1;
        facetRequestSequenceRef.current = requestSequence;
        facetAbortControllerRef.current?.abort();
        const controller = new AbortController();
        facetAbortControllerRef.current = controller;
        const isLatestRequest = () => (
            facetRequestSequenceRef.current === requestSequence
            && !controller.signal.aborted
        );

        setIsFacetsLoading(true);
        setFacetsError(null);

        try {
            const data = await apiFetchJson(apiPath('/jobs/search/facets'), {
                method: 'POST',
                signal: controller.signal,
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    scope,
                    retrieval_mode: requestedRetrievalMode,
                }),
            });
            if (!isLatestRequest()) return false;
            decodeJobBrowserFacetResponse(data);
            setFilterOptions(data);
            return true;
        } catch (err) {
            if (!isLatestRequest() || err?.name === 'AbortError') return false;
            setFacetsError(normalizeRequestError(err, 'Filter counts could not be loaded.'));
            return false;
        } finally {
            if (facetRequestSequenceRef.current === requestSequence) {
                if (facetAbortControllerRef.current === controller) {
                    facetAbortControllerRef.current = null;
                }
                setIsFacetsLoading(false);
            }
        }
    };

    const fetchJobs = async ({
        scope,
        page,
        pageSize,
        commitScope = false,
        clearDraft = false,
        refreshFacets = commitScope,
        recordHistory = false,
        persistSession = true,
        syncRoute = true,
        requestedRetrievalMode = retrievalMode,
        submittedDraft = normalizeLayerForSubmit(draftLayer),
        submittedHistoryDraft = null,
        onSuccess = null,
    }) => {
        exportAbortControllerRef.current?.abort();
        exportAbortControllerRef.current = null;
        setIsExporting(false);
        setExportStatus('');
        const requestSequence = searchRequestSequenceRef.current + 1;
        searchRequestSequenceRef.current = requestSequence;
        searchAbortControllerRef.current?.abort();
        if (refreshFacets) {
            facetRequestSequenceRef.current += 1;
            facetAbortControllerRef.current?.abort();
            facetAbortControllerRef.current = null;
        }
        const controller = new AbortController();
        searchAbortControllerRef.current = controller;
        const requestRouteHash = typeof window === 'undefined' ? null : window.location.hash;
        const isLatestRequest = () => (
            searchRequestSequenceRef.current === requestSequence
            && !controller.signal.aborted
            // Suspense may retain this view after navigation, before cleanup.
            && (typeof window === 'undefined' || window.location.hash === requestRouteHash)
        );
        const rememberSearchActionFocus = () => {
            const trigger = document.activeElement;
            if (queryConsoleRef.current?.querySelector('.query-action-row')?.contains(trigger)
                || appliedLayersRef.current?.contains(trigger)) {
                draftFocusRecoveryRef.current = {
                    trigger,
                    target: queryConsoleRef.current.querySelector('.search-input'),
                };
            }
        };

        setIsLoading(true);
        setResultAnnouncement(lastResultReadAt
            ? 'Updating job results. Previous results remain visible.'
            : 'Loading job results.');
        setResultRequest({ scope, page, pageSize, commitScope, clearDraft,
            refreshFacets, recordHistory, persistSession, syncRoute, requestedRetrievalMode, submittedDraft, submittedHistoryDraft, onSuccess });
        if (refreshFacets) {
            setIsFacetsLoading(false);
            setFacetsError(null);
        }
        setError(null);
        if (!exportRejection) setExportError(null);

        try {
            let resolvedPage = page;
            let data;
            while (isLatestRequest()) {
                data = await apiFetchJson(apiPath('/jobs/search'), {
                    method: 'POST',
                    signal: controller.signal,
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        scope,
                        retrieval_mode: requestedRetrievalMode,
                        page: resolvedPage,
                        page_size: pageSize,
                        include_facets: false,
                    }),
                });
                if (!isLatestRequest()) return false;

                decodeJobBrowserResults(data);

                if (data.jobs.length === 0 && data.total > 0) {
                    const lastPage = Math.max(1, data.total_pages);
                    if (lastPage < resolvedPage) {
                        resolvedPage = lastPage;
                        continue;
                    }
                    throw new Error('Results changed while loading. Search again to refresh.');
                }
                break;
            }

            if (!isLatestRequest()) {
                return false;
            }

            rememberSearchActionFocus();
            const focusedCard = [...viewButtonRefs.current].find(([, element]) => element === document.activeElement);
            if (focusedCard && !data.jobs.some((job) => job.id === focusedCard[0])) {
                browserHeadingRef.current?.focus();
            }
            setJobs(data.jobs);
            setLastResultReadAt(new Date().toISOString());
            setResultKind(data.result_kind || 'exhaustive');
            setExportMaxRows(Number.isSafeInteger(data.export_max_rows) && data.export_max_rows > 0 ? data.export_max_rows : null);
            setRankedResultLimit(Number.isSafeInteger(data.result_limit) && data.result_limit > 0 ? data.result_limit : null);
            setExportRejection(null);
            setExportError(null);
            const acceptedPage = data.total === 0 ? 1 : resolvedPage;
            const resultLabel = data.result_kind === 'ranked'
                ? `ranked result${data.total === 1 ? '' : 's'}`
                : `matching job${data.total === 1 ? '' : 's'}`;
            setResultAnnouncement(data.total === 0
                ? 'Search complete. No jobs matched the applied search.'
                : `Search complete. ${data.total.toLocaleString()} ${resultLabel}. Page ${acceptedPage} of ${data.total_pages}.`);
            setPagination((prev) => ({
                ...prev,
                page: acceptedPage,
                pageSize,
                total: data.total,
                totalPages: data.total_pages
            }));
            const committedScope = data.applied_scope || scope;
            if (commitScope) acceptedSessionPersistenceRef.current = persistSession;
            if (persistSession && acceptedSessionPersistenceRef.current) {
                writeJobBrowserSession(
                    getJobBrowserSessionStorage(), commitScope ? committedScope : scope,
                    requestedRetrievalMode, acceptedPage,
                );
                if (commitScope) setSessionRestoreError(null);
            }
            if (commitScope) {
                setActiveScope(committedScope);
                setAppliedRetrievalMode(requestedRetrievalMode);
                if (recordHistory) {
                    updateSearchHistory(recordJobBrowserSearchHistory(
                        getJobBrowserSearchHistoryStorage(),
                        {
                            scope: committedScope,
                            retrievalMode: requestedRetrievalMode,
                        },
                    ));
                }
                if (clearDraft) {
                    setDraftLayer((current) => (
                        JSON.stringify(normalizeLayerForSubmit(current)) === JSON.stringify(submittedDraft)
                            && (!submittedHistoryDraft || restoredDraftsAreEqual(latestHistoryDraftRef.current, submittedHistoryDraft))
                            ? createEmptyJobBrowserLayer() : current
                    ));
                }
                if (syncRoute) syncRouteToScope(committedScope);
            }

            setSearchError('');
            if (refreshFacets) {
                void fetchFacets({
                    scope: committedScope,
                    retrievalMode: requestedRetrievalMode,
                });
            }
            onSuccess?.();
            return true;
        } catch (err) {
            if (!isLatestRequest() || err?.name === 'AbortError') {
                return false;
            }
            rememberSearchActionFocus();
            setResultAnnouncement('');
            if (err.status === 422 && err.code === 'invalid_search_expression') {
                setSearchError(err.message || 'Search expression is invalid.');
                return false;
            }
            setError(normalizeRequestError(err, 'Could not update results.'));
            return false;
        } finally {
            if (searchRequestSequenceRef.current === requestSequence) {
                if (searchAbortControllerRef.current === controller) {
                    searchAbortControllerRef.current = null;
                }
                setIsLoading(false);
            }
        }
    };

    useLayoutEffect(() => {
        const recovery = draftFocusRecoveryRef.current;
        draftFocusRecoveryRef.current = null;
        if (recovery && (!recovery.trigger.isConnected || recovery.trigger.disabled)
            && (document.activeElement === document.body || document.activeElement === recovery.trigger)
            && recovery.target?.isConnected) {
            recovery.target.focus();
        }
    }, [isLoading]);

    useEffect(() => {
        return () => {
            searchRequestSequenceRef.current += 1;
            searchAbortControllerRef.current?.abort();
            searchAbortControllerRef.current = null;
            facetRequestSequenceRef.current += 1;
            facetAbortControllerRef.current?.abort();
            facetAbortControllerRef.current = null;
            exportAbortControllerRef.current?.abort();
            exportAbortControllerRef.current = null;
        };
    }, []);

    useEffect(() => {
        const normalizedRouteHash = String(routeHash || '#jobs');
        const writtenRouteHash = lastWrittenRouteHashRef.current;
        // An intervening route also consumes a superseded acknowledgement.
        lastWrittenRouteHashRef.current = null;
        if (writtenRouteHash === normalizedRouteHash) {
            return;
        }

        const routeScope = createScopeFromRouteHash(normalizedRouteHash);
        const restoration = routeScope.layers.length > 0
            ? { state: null, error: null } : readJobBrowserSessionResult(getJobBrowserSessionStorage());
        const session = restoration.state;
        const scope = routeScope.layers.length > 0 ? routeScope
            : session?.scope || createEmptyJobBrowserScope();
        const requestedRetrievalMode = session?.retrievalMode || 'lexical';
        const initialDraft = session?.scope.layers[0] || createEmptyJobBrowserLayer();
        const submittedDraft = normalizeLayerForSubmit(initialDraft);
        const submittedHistoryDraft = {
            base: session?.scope || null, scope, layer: submittedDraft, mode: requestedRetrievalMode,
        };
        setSelectedJobId(null);
        setEditingLayerId(null);
        setDraftLayer(initialDraft);
        setRetrievalMode(requestedRetrievalMode);
        setRestoredHistoryScope(session?.scope || null);
        setSessionRestoreError(restoration.error);
        if (restoration.error) acceptedSessionPersistenceRef.current = false;
        fetchJobs({
            scope,
            page: session?.page || 1,
            pageSize: pagination.pageSize,
            commitScope: true,
            clearDraft: true,
            persistSession: !restoration.error,
            // A route read must not push its restored Source/Skill URL back
            // into history, including after an exact failed-read retry.
            syncRoute: false,
            requestedRetrievalMode,
            submittedDraft,
            submittedHistoryDraft: session ? submittedHistoryDraft : null,
            onSuccess: session ? () => setRestoredHistoryScope(current => (
                restoredDraftsAreEqual(latestHistoryDraftRef.current, submittedHistoryDraft)
                    ? null : current
            )) : null,
        });
        // fetchJobs intentionally follows the route boundary, not render identity.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [routeHash]);

    useEffect(() => {
        let cancelled = false;
        const controller = new AbortController();
        capabilitiesPendingRef.current = true;
        setCapabilitiesLoading(true);
        setCapabilitiesError(null);

        fetchCapabilities({ signal: controller.signal })
            .then((payload) => {
                if (!cancelled) {
                    capabilitiesPendingRef.current = false;
                    setCapabilities(payload);
                    setCapabilitiesLoading(false);
                }
            })
            .catch((err) => {
                if (!cancelled) {
                    capabilitiesPendingRef.current = false;
                    setCapabilities(null);
                    setCapabilitiesError(normalizeRequestError(
                        err,
                        'Search availability could not be checked.',
                    ));
                    setCapabilitiesLoading(false);
                }
            });

        return () => {
            cancelled = true;
            controller.abort();
        };
    }, [capabilitiesRevision]);

    const clearRestoredHistoryDraft = () => {
        setRestoredHistoryScope(null);
    };

    const handleSearchChange = (query) => {
        setDraftLayer((prev) => ({
            ...prev,
            text_expression: query,
        }));
    };

    const handleFilterChange = (newFilters) => {
        setDraftLayer((prev) => ({
            ...prev,
            structured_filters: newFilters,
        }));
    };

    const handleResetDraft = () => {
        setDraftLayer((prev) => ({
            ...prev, structured_filters: createEmptyJobBrowserLayer().structured_filters,
        }));
        setSearchError('');
    };

    const focusDraftFrom = (trigger) => {
        if (trigger && document.activeElement === trigger) {
            queryConsoleRef.current?.querySelector('.search-input')?.focus();
        }
    };

    const handleRetryJobResults = (event) => {
        if (isLoading || searchAbortControllerRef.current || !resultRequest) return;
        focusDraftFrom(event?.currentTarget);
        void fetchJobs(resultRequest);
    };

    const handleRetryFacets = (event) => {
        if (isLoading || searchAbortControllerRef.current || isFacetsLoading || facetAbortControllerRef.current) return;
        focusDraftFrom(event?.currentTarget);
        void fetchFacets({ scope: activeScope, retrievalMode: appliedRetrievalMode });
    };

    const handleRetryCapabilities = (event) => {
        if (capabilitiesLoading || capabilitiesPendingRef.current) return;
        capabilitiesPendingRef.current = true;
        focusDraftFrom(event?.currentTarget);
        setCapabilitiesRevision((revision) => revision + 1);
    };

    const handleDiscardDraft = (event) => {
        if (isLoading || searchAbortControllerRef.current) return;
        focusDraftFrom(event?.currentTarget);
        clearRestoredHistoryDraft();
        setRetrievalMode(appliedRetrievalMode);
        setDraftLayer(createEmptyJobBrowserLayer());
        setEditingLayerId(null);
        setSearchError('');
    };

    const handleDatePresetChange = (preset) => {
        if (preset === 'custom') {
            return;
        }

        setDraftLayer((prev) => ({
            ...prev,
            structured_filters: {
                ...prev.structured_filters,
                ...getDatePresetRange(preset),
            },
        }));
    };

    const handleSelectHistory = (entry) => {
        if (isLoading || searchAbortControllerRef.current) return false;
        const firstLayer = entry.scope.layers[0] || createEmptyJobBrowserLayer();
        setRestoredHistoryScope(entry.scope);
        setDraftLayer(firstLayer);
        setRetrievalMode(entry.retrieval_mode);
        setEditingLayerId(null);
        setFiltersExpanded(entry.scope.layers.length > 0);
        setSearchError('');
        queryConsoleRef.current?.scrollIntoView?.({ block: 'start' });
        queryConsoleRef.current?.querySelector('input:not(:disabled)')?.focus();
        return true;
    };

    const handleClearSearchHistory = () => {
        return updateSearchHistory(
            clearJobBrowserSearchHistory(getJobBrowserSearchHistoryStorage()),
            'Recent searches cleared from this browser.',
        );
    };

    const handleRetrySearchHistory = () => updateSearchHistory(
        readJobBrowserSearchHistory(getJobBrowserSearchHistoryStorage()),
        'Recent searches reloaded from this browser.',
    );

    const handleEditRestoredLayer = (clientId) => {
        if (!restoredHistoryScope || isLoading || searchAbortControllerRef.current) return;
        const layer = pendingSearchScope.layers.find(candidate => candidate.client_id === clientId);
        if (!layer) return;
        setRestoredHistoryScope(pendingSearchScope);
        setDraftLayer(normalizeLayerForSubmit(layer));
        setFiltersExpanded(true);
        setSearchError('');
        queryConsoleRef.current?.scrollIntoView?.({ block: 'start' });
        queryConsoleRef.current?.querySelector('.search-input')?.focus();
    };

    const handleEditEmptySearchDraft = () => {
        queryConsoleRef.current?.scrollIntoView?.({ block: 'start' });
        queryConsoleRef.current?.querySelector('.search-input')?.focus();
    };

    const handleSearchAllJobs = async () => {
        if (isLoading || searchAbortControllerRef.current || dateValidationError || hasInvalidRestoredRanges || draftModeUnavailable) {
            return;
        }

        const scope = pendingSearchScope;
        const submittedHistoryDraft = latestHistoryDraftRef.current;

        await fetchJobs({
            scope,
            page: 1,
            pageSize: pagination.pageSize,
            commitScope: true,
            clearDraft: true,
            recordHistory: true,
            submittedHistoryDraft: restoredHistoryScope ? submittedHistoryDraft : null,
            onSuccess: () => setRestoredHistoryScope(current => (
                restoredDraftsAreEqual(latestHistoryDraftRef.current, submittedHistoryDraft)
                    ? null : current
            )),
        });
    };

    const handleSearchWithinResults = async () => {
        if (isLoading || searchAbortControllerRef.current || dateValidationError || draftModeUnavailable || restoredMultipleLayers || activeScope.layers.length === 0 || isLayerEmpty(draftLayer)) {
            return;
        }

        let refinementIndex = activeScope.layers.length;
        while (activeScope.layers.some(
            (layer) => layer.client_id === `refine-${refinementIndex}`,
        )) {
            refinementIndex += 1;
        }
        const scope = appendLayerToScope(activeScope, {
            ...draftLayer,
            client_id: `refine-${refinementIndex}`,
        });

        await fetchJobs({
            scope,
            page: 1,
            pageSize: pagination.pageSize,
            commitScope: true,
            clearDraft: true,
            recordHistory: true,
            onSuccess: () => setRestoredHistoryScope(null),
        });
    };

    const handleSubmit = () => {
        if (editingLayerId) {
            handleSaveLayer();
            return;
        }
        handleSearchAllJobs();
    };

    const handlePageChange = async (newPage) => {
        await fetchJobs({
            scope: activeScope,
            page: newPage,
            pageSize: pagination.pageSize,
            refreshFacets: false,
            requestedRetrievalMode: appliedRetrievalMode,
        });
    };

    const handleEditLayer = (clientId) => {
        if (isLoading || searchAbortControllerRef.current) return;
        const layer = activeScope.layers.find(
            (candidate) => candidate.client_id === clientId,
        );
        if (!layer) return;
        clearRestoredHistoryDraft();
        setDraftLayer(normalizeLayerForSubmit(layer));
        setFiltersExpanded(true);
        setEditingLayerId(clientId);
        setSearchError('');
    };

    useEffect(() => {
        if (!editingLayerId) return;
        queryConsoleRef.current?.scrollIntoView?.({ block: 'start' });
        queryConsoleRef.current?.querySelector('input:not(:disabled)')?.focus();
    }, [editingLayerId]);

    const handleSaveLayer = async () => {
        if (isLoading || searchAbortControllerRef.current || !editingLayerId || dateValidationError || draftModeUnavailable || isLayerEmpty(draftLayer)) {
            return;
        }
        const nextScope = replaceLayerInScope(
            activeScope,
            editingLayerId,
            draftLayer,
        );
        await fetchJobs({
            scope: nextScope,
            page: 1,
            pageSize: pagination.pageSize,
            commitScope: true,
            clearDraft: true,
            recordHistory: true,
            onSuccess: () => setEditingLayerId((current) => current === editingLayerId ? null : current),
        });
    };

    const handleRemoveLayer = async (clientId) => {
        if (isLoading || searchAbortControllerRef.current) return;
        const nextScope = removeLayerFromScope(activeScope, clientId);
        await fetchJobs({
            scope: nextScope,
            page: 1,
            pageSize: pagination.pageSize,
            commitScope: true,
            clearDraft: editingLayerId === clientId,
            recordHistory: true,
            onSuccess: () => setEditingLayerId((current) => current === clientId ? null : current),
        });
    };

    const handleClearAllLayers = async () => {
        if (isLoading || searchAbortControllerRef.current) return;
        const nextScope = createEmptyJobBrowserScope();
        await fetchJobs({
            scope: nextScope,
            page: 1,
            pageSize: pagination.pageSize,
            commitScope: true,
            clearDraft: true,
            recordHistory: true,
            onSuccess: () => {
                setEditingLayerId(null);
                setRestoredHistoryScope(null);
                clearJobBrowserSession(getJobBrowserSessionStorage());
            },
        });
    };

    useEffect(() => {
        if (exportFilterFocusRevision === 0) return;
        const controls = queryConsoleRef.current?.closest('.browser-controls');
        const field = controls?.querySelector('#job-browser-draft-filters select:not(:disabled), #job-browser-draft-filters input:not(:disabled)');
        field?.scrollIntoView?.({ block: 'center' });
        field?.focus();
    }, [exportFilterFocusRevision]);

    const handleOpenExportFilters = () => {
        setFiltersExpanded(true);
        setExportFilterFocusRevision((revision) => revision + 1);
    };

    const handleExport = async () => {
        if (isLoading || exportBlocked || pagination.total === 0
            || searchAbortControllerRef.current || exportAbortControllerRef.current) return;
        const controller = new AbortController();
        exportAbortControllerRef.current = controller;
        const { isCurrent, dispose } = watchRequestRoute(exportAbortControllerRef, controller, () => {
            setIsExporting(false);
            setExportStatus('');
        });
        setIsExporting(true);
        setExportError(null);
        setExportStatus('');

        try {
            const { blob, headers } = await apiFetchBlobResponse(apiPath('/jobs/search/export'), {
                method: 'POST',
                signal: controller.signal,
                timeoutMs: 60000,
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    scope: activeScope,
                    retrieval_mode: appliedRetrievalMode,
                }),
            });

            if (!isCurrent()) return;
            downloadBlob(blob, 'job-search-export.csv');
            const rawCount = headers.get('X-Export-Row-Count');
            const count = rawCount !== null && /^\d+$/.test(rawCount) ? Number(rawCount) : NaN;
            setExportStatus(Number.isSafeInteger(count) && count >= 0
                ? `CSV prepared: ${count.toLocaleString()} rows; download requested.`
                : 'CSV prepared; download requested.');
        } catch (err) {
            if (!isCurrent() || err?.name === 'AbortError') return;
            if (err.code === 'job_search_export_too_large') {
                const maxRows = Number.isSafeInteger(err.details?.max_rows) && err.details.max_rows > 0 ? err.details.max_rows : exportMaxRows;
                const total = Number.isSafeInteger(err.details?.total) && err.details.total >= 0 ? err.details.total : null;
                setExportRejection({ maxRows, total });
                const exportMessage = maxRows !== null
                    ? `Export${total !== null ? ` contains ${total.toLocaleString()} rows and` : ''} exceeds the ${maxRows.toLocaleString()}-row limit. Narrow the applied scope before exporting.`
                    : err.message || 'Export is too large. Narrow the applied scope before exporting.';
                setExportError({
                    ...normalizeRequestError(err),
                    message: exportMessage,
                });
                return;
            }
            const exportReadError = normalizeRequestError(err, 'Export failed. Try again.');
            setExportError(err.code === 'REQUEST_TIMEOUT'
                ? { ...exportReadError, message: 'Export timed out after 60 seconds. Try again.' }
                : exportReadError);
        } finally {
            dispose();
            if (exportAbortControllerRef.current === controller) {
                exportAbortControllerRef.current = null;
                setIsExporting(false);
            }
        }
    };

    return (
        <div className="job-browser-view">
            <div className="browser-controls">
                <section className="query-console glass-panel">
                    <div className="query-console-top">
                        <div className="query-console-copy">
                            <h2 ref={browserHeadingRef} tabIndex={-1}>Job Browser</h2>
                        </div>
                        <p className="query-draft-status" role="status" aria-label="Search draft">
                            {restoredHistoryScope && 'Search criteria restored as a draft · '}
                            {restoredHistoryScope && pendingSearchScope.layers.length > 0 && `Editing restored layer ${restoredEditorIndex + 1} · `}
                            {editingLayerId && `Editing layer ${editingLayerNumber} · `}
                            {restoredHistoryScope ? 'Unapplied restored search' : unappliedChangeCount > 0
                                ? `${unappliedChangeCount} unapplied change${unappliedChangeCount === 1 ? '' : 's'}`
                                : 'No unapplied changes'}
                        </p>
                    </div>

                    <div ref={queryConsoleRef} className="query-console-main">
                        <SearchBar
                            value={draftLayer.text_expression}
                            onChange={handleSearchChange}
                            onSubmit={handleSubmit}
                            isLoading={isLoading}
                            placeholder="Search Job Description..."
                            errorMessageId={searchError ? 'job-browser-search-error' : undefined}
                        />

                        {sessionRestoreError && (
                            <div className="query-mode-availability" role="alert" aria-label="Saved search restoration">
                                <p>{sessionRestoreError}</p>
                            </div>
                        )}

                        <div className="query-mode-row">
                            <label className="filter-label" htmlFor="job-browser-retrieval-mode">
                                Search mode
                            </label>
                            <select
                                id="job-browser-retrieval-mode"
                                className="premium-select highlight-select query-mode-select"
                                value={retrievalMode}
                                onChange={(event) => {
                                    setRetrievalMode(event.target.value);
                                }}
                                disabled={isLoading}
                            >
                                <option value="lexical">Keyword</option>
                                <option value="hybrid" disabled={!hybridAvailable}>Combined</option>
                                <option value="semantic" disabled={!semanticAvailable}>Meaning</option>
                            </select>
                        </div>
                        <p className="query-mode-note query-search-help">
                            All modes search Job Description only. Keyword (lexical) matches words;
                            Meaning (semantic) matches meaning; Combined (hybrid) uses both.
                            {hasModeChanges && ' Apply the search to use this mode.'}
                        </p>

                        {capabilitiesLoading ? (
                            <p className="query-mode-note query-search-help" role="status" aria-label="Search availability">Checking search availability…</p>
                        ) : unavailableModes.length > 0 && (
                            <div className="query-mode-availability" role={capabilitiesError ? 'alert' : 'status'} aria-label="Search availability">
                                {capabilitiesError ? <>
                                    <p>Search availability could not be checked: {capabilitiesError.message}</p>
                                    <RequestDiagnostic requestId={capabilitiesError.requestId} />
                                </> : (
                                    <ul>
                                        {unavailableModes.map(([mode, label]) => (
                                            <li key={mode}>
                                                {label} unavailable: {capabilities?.search?.[mode]?.reason === 'retrieval_api_url_not_configured'
                                                    ? 'The search service is not configured.'
                                                    : capabilities?.search?.[mode]?.reason || 'Availability has not been verified.'}
                                            </li>
                                        ))}
                                    </ul>
                                )}
                                <p>Keyword search remains available. {capabilitiesError
                                    ? 'Retry the availability check.'
                                    : retrievalConfigurationMissing
                                        ? 'Configure the retrieval service URL in the backend deployment, then retry availability.'
                                        : 'Check search availability and retry.'}
                                    {draftModeUnavailable && ' Your selected mode is retained; choose Keyword or retry before applying.'}
                                </p>
                                <button type="button" onClick={handleRetryCapabilities}>Retry search availability</button>
                            </div>
                        )}

                        <div className="query-action-row">
                            {editingLayerId ? (
                                <button
                                    key="apply-layer-changes"
                                    type="button"
                                    className="apply-filters-btn"
                                    onClick={handleSaveLayer}
                                    disabled={!isLoading && (Boolean(dateValidationError) || draftModeUnavailable || isLayerEmpty(draftLayer))}
                                    aria-disabled={isLoading || undefined}
                                    aria-busy={isLoading}
                                >
                                    Apply layer changes
                                </button>
                            ) : (
                                <button
                                    key="new-search"
                                    type="button"
                                    className="apply-filters-btn"
                                    onClick={handleSearchAllJobs}
                                    disabled={!isLoading && (Boolean(dateValidationError) || hasInvalidRestoredRanges || draftModeUnavailable)}
                                    aria-disabled={isLoading || undefined}
                                    aria-busy={isLoading}
                                >
                                    New search
                                </button>
                            )}
                            {!editingLayerId && (
                                <button
                                    type="button"
                                    className="apply-filters-btn secondary"
                                    onClick={handleSearchWithinResults}
                                    disabled={!isLoading && (Boolean(dateValidationError) || draftModeUnavailable || restoredMultipleLayers || activeScope.layers.length === 0 || isLayerEmpty(draftLayer))}
                                    aria-disabled={isLoading || undefined}
                                    aria-busy={isLoading}
                                    title={activeScope.layers.length === 0 ? 'Start a new search before narrowing its results' : 'Keep every current layer and intersect these criteria'}
                                >
                                    Narrow current results
                                </button>
                            )}
                            {(restoredHistoryScope || editingLayerId || hasPendingChanges || hasModeChanges) && (
                                <button
                                    type="button"
                                    className="apply-filters-btn secondary"
                                    onClick={handleDiscardDraft}
                                    aria-disabled={isLoading || undefined}
                                    aria-busy={isLoading}
                                >
                                    Discard draft
                                </button>
                            )}
                        </div>

                        <p className="query-mode-note query-action-help">
                            {editingLayerId
                                ? `Enter applies changes to layer ${editingLayerNumber}; other layers stay in place.`
                                : 'Enter starts a new search and replaces all applied layers.'}
                            {!editingLayerId && activeScope.layers.length > 0
                                && ' Narrow current results keeps every layer and adds an AND layer.'}
                        </p>

                        {restoredHistoryScope && <section className="query-restored-history" aria-labelledby="restored-search-draft-heading">
                            <h3 id="restored-search-draft-heading">Restored search draft</h3>
                            <p>New search applies every restored layer. Results must match all layers; current results and export stay unchanged until the search succeeds.</p>
                            {pendingSearchScope.layers.length > 0 ? <>
                                <p>Draft controls edit layer {restoredEditorIndex + 1}. Choose another layer to review or change it. Edits stay unapplied until New search succeeds.</p>
                                <ol>
                                    {pendingSearchScope.layers.map((layer, index) => <li key={layer.client_id} className="query-restored-layer">
                                        <strong>Layer {index + 1}</strong>: {readableJoinedText(summarizeJobBrowserLayer(layer, filterOptions).join('; '))}
                                        <div className="query-restored-layer-actions">
                                            <button type="button" className="apply-filters-btn secondary"
                                                disabled={isLoading} aria-pressed={index === restoredEditorIndex}
                                                aria-describedby={index !== restoredEditorIndex && restoredRangeValidations[index]?.message ? `restored-layer-${index + 1}-error` : undefined}
                                                onClick={() => handleEditRestoredLayer(layer.client_id)}>
                                                Edit restored layer {index + 1}
                                            </button>
                                            {index === restoredEditorIndex && <span className="query-restored-layer-current">Editing this layer</span>}
                                            {index !== restoredEditorIndex && restoredRangeValidations[index]?.message && (
                                                <p id={`restored-layer-${index + 1}-error`} role="alert" aria-label={`Restored layer ${index + 1} validation`}>
                                                    {restoredRangeValidations[index].message}
                                                </p>
                                            )}
                                        </div>
                                    </li>)}
                                </ol>
                            </> : <p>All jobs. Add draft criteria to start a filtered search.</p>}
                            {restoredMultipleLayers && <p>To reuse all restored layers, choose New search. Discard draft clears the restored search before you narrow current results.</p>}
                        </section>}

                        {searchError && (
                            <p id="job-browser-search-error" className="filter-validation-message query-validation-message" role="alert">{searchError}</p>
                        )}

                    </div>
                </section>

                <RecentSearches
                    entries={searchHistory.entries}
                    error={searchHistory.error}
                    status={searchHistory.status}
                    facets={filterOptions}
                    onSelect={handleSelectHistory}
                    onClear={handleClearSearchHistory}
                    onRetry={handleRetrySearchHistory}
                />

                <SavedSearches
                    appliedScope={activeScope}
                    appliedMode={appliedRetrievalMode}
                    draftScope={editingLayerId ? replaceLayerInScope(activeScope, editingLayerId, draftLayer) : pendingSearchScope}
                    draftMode={retrievalMode}
                    editingLayerNumber={editingLayerId ? editingLayerNumber : null}
                    hasAppliedResults={Boolean(lastResultReadAt)}
                    isLoading={isLoading}
                    facets={filterOptions}
                    onSelect={handleSelectHistory}
                />

                <FilterPanel
                    expanded={filtersExpanded}
                    onToggle={() => setFiltersExpanded((value) => !value)}
                    filters={draftLayer.structured_filters}
                    onFilterChange={handleFilterChange}
                    onReset={handleResetDraft}
                    onDatePresetChange={handleDatePresetChange}
                    filterOptions={filterOptions}
                    isLoading={isLoading}
                    isFacetsLoading={isFacetsLoading}
                    facetsError={facetsError}
                    onRetryFacets={handleRetryFacets}
                    datePreset={draftDatePreset}
                    validationError={dateValidationError}
                    validationFields={dateValidation.fields}
                    pendingChangeCount={pendingChangeCount}
                />
            <p className="query-result-read-state" role="status" aria-label="Job result updates" aria-live="polite" aria-atomic="true">
                {resultAnnouncement}
            </p>
            <div className="job-results-area" role="region" aria-label="Job results" aria-busy={isLoading}>
                <div className="browser-result-toolbar">
                        <div className="query-console-results">
                            <div>
                                <span className="query-console-results-label">
                                    {resultKind === 'ranked' ? 'Ranked results' : 'Matched jobs'}
                                </span>
                                <strong>{lastResultReadAt ? pagination.total.toLocaleString() : '—'}</strong>
                            </div>
                            <div>
                                <span className="query-console-results-label">Page</span>
                                <strong>{lastResultReadAt ? `${pagination.page} / ${Math.max(pagination.totalPages || 1, 1)}` : '—'}</strong>
                            </div>
                        </div>

                        <div className="query-action-row query-export-row">
                            <button
                                type="button"
                                className="apply-filters-btn secondary"
                                onClick={handleExport}
                                disabled={!lastResultReadAt || isLoading || isExporting || exportBlocked || pagination.total === 0}
                            >
                                {isExporting ? 'Preparing CSV…' : lastResultReadAt ? `Export ${pagination.total} results` : 'Export results'}
                            </button>
                        </div>

                        <p className="query-export-note" role="status" aria-label="Export scope">
                            {resultKind === 'ranked'
                                ? `Exports the applied ranked set${rankedResultLimit !== null ? `, up to ${rankedResultLimit.toLocaleString()} results` : ''}`
                                : 'Exports all matching results'}; includes every page.
                            {exportMaxRows !== null && ` CSV limit: ${exportMaxRows.toLocaleString()} rows.`}
                            {knownOversizedExport && ` Current results exceed the limit; narrow the applied scope.`}
                        </p>
                        {exportBlocked && (
                            <button type="button" className="apply-filters-btn secondary query-export-recovery" onClick={handleOpenExportFilters} disabled={isLoading}>
                                Open export filters
                            </button>
                        )}
                        {(isExporting || exportStatus) && (
                            <p className="query-export-note" role="status" aria-label="CSV export">
                                {isExporting ? 'Preparing CSV…' : exportStatus}
                            </p>
                        )}

                        {(hasPendingChanges || hasModeChanges) && (
                            <p className="query-export-note" role="status">Unapplied changes. Export uses current results, not pending edits.</p>
                        )}
                        {lastResultReadAt && <p className="query-result-scope">
                            <strong>{appliedModeLabel} search</strong>
                            <span>{activeScope.layers.length > 0 ? `${activeScope.layers.length} applied layers` : 'All jobs'}</span>
                            <span>{jobs.length} jobs on this page</span>
                        </p>}
                        {exportError && (
                            <div className="filter-validation-message query-validation-message" role="alert" aria-label="CSV export">
                                <p>{exportError.message}</p>
                                <RequestDiagnostic requestId={exportError.requestId} />
                            </div>
                        )}
                </div>

                <p className="query-result-read-state" role="status" aria-label="Job results freshness" aria-live="off">
                    {lastResultReadAt ? <>
                        {(isLoading || error || searchError) && 'Showing the last loaded results. '}
                        Last loaded: {resultFreshness.dateTime ? (
                            <time
                                dateTime={resultFreshness.dateTime}
                                title={resultFreshness.label}
                            >
                                {resultFreshness.label}
                            </time>
                        ) : <span>{resultFreshness.label}</span>}.
                        {(isLoading || error || searchError) && ' Counts, page and applied layers describe these retained results.'}
                    </> : 'Job results have not loaded yet. Counts are unknown.'}
                </p>
                {resultRequest && (isLoading || error || searchError) && (
                    <section className="query-requested-scope glass-panel" aria-label="Requested job search">
                        <p><strong>{isLoading ? 'Updating results' : 'Search not applied'}</strong>{' · '}
                            {{ lexical: 'Keyword', semantic: 'Meaning', hybrid: 'Combined' }[resultRequest.requestedRetrievalMode]} search
                            {' · '}Requested page {resultRequest.page}
                        </p>
                        {resultRequest.scope.layers.length ? <ul>
                            {resultRequest.scope.layers.map((layer, index) => (
                                <li key={layer.client_id}>Layer {index + 1}: {summarizeJobBrowserLayer(layer, filterOptions).join('; ')}</li>
                            ))}
                        </ul> : <p>All jobs</p>}
                        <p>These are the submitted conditions. Later draft edits remain unapplied.</p>
                    </section>
                )}

                {activeScope.layers.length > 0 && (
                    <section
                        ref={appliedLayersRef}
                        className="scope-trail glass-panel"
                        aria-labelledby="applied-layers-heading"
                    >
                        <div className="scope-trail-header">
                            <h3 id="applied-layers-heading">Applied layers</h3>
                            <button
                                type="button"
                                className="scope-remove-btn scope-clear-btn"
                                onClick={handleClearAllLayers}
                                aria-disabled={isLoading || undefined}
                                aria-busy={isLoading}
                            >
                                Clear all layers
                            </button>
                        </div>
                        <p className="query-mode-note">Results match every layer. Editing changes one layer; removing it broadens the search.</p>
                        <div className="scope-trail-list">
                            {activeScope.layers.map((layer, index) => {
                                const layerTitleId = `applied-layer-${index + 1}-title`;
                                return (
                                    <article
                                        key={layer.client_id}
                                        className="scope-trail-item"
                                        role="group"
                                        aria-labelledby={layerTitleId}
                                    >
                                        <strong
                                            id={layerTitleId}
                                            className="scope-trail-item-title"
                                        >
                                            Layer {index + 1}
                                        </strong>
                                        <div className="scope-trail-actions">
                                            <button
                                                type="button"
                                                className="scope-remove-btn"
                                                onClick={() => handleEditLayer(layer.client_id)}
                                                aria-disabled={isLoading || undefined}
                                                aria-busy={isLoading}
                                            >
                                                Edit layer
                                            </button>
                                            <button
                                                type="button"
                                                className="scope-remove-btn"
                                                onClick={() => handleRemoveLayer(layer.client_id)}
                                                aria-disabled={isLoading || undefined}
                                                aria-busy={isLoading}
                                            >
                                                Remove layer
                                            </button>
                                        </div>
                                        <ul className="scope-trail-summary">
                                            {summarizeJobBrowserLayer(layer, filterOptions).map(
                                                (summary) => <li key={summary}>{summary}</li>,
                                            )}
                                        </ul>
                                    </article>
                                );
                            })}
                        </div>
                    </section>
                )}

                {error && (
                    <div className="error-message glass-panel query-result-read-error" role="alert" aria-label="Job results read">
                        <p>Could not update results: {error.message}</p>
                        <RequestDiagnostic requestId={error.requestId} />
                        <p>Retry the submitted search, or edit the draft and apply a new search.</p>
                        <button type="button" className="apply-filters-btn secondary" onClick={handleRetryJobResults} disabled={isLoading}>
                            Retry job results
                        </button>
                    </div>
                )}
                {isLoading && (
                    <div className="loading-state" role="status" aria-label="Loading job results" aria-live="off">
                        <Activity className="spinner" size={32} aria-hidden="true" />
                        <p>Querying jobs…</p>
                    </div>
                )}
                {lastResultReadAt && jobs.length === 0 ? (
                    <div className="no-results glass-panel" role="status" aria-label="Empty job results" aria-live="off">
                        <BrainCircuit size={48} className="empty-icon" aria-hidden="true" />
                        <h3>{emptyReadRetained ? 'Last loaded search found no jobs' : 'No Jobs Found'}</h3>
                        {emptyReadRetained ? <p>
                            {isLoading
                                ? 'Updating results. The last loaded empty search remains visible until this read succeeds.'
                                : 'The latest search did not succeed. Retry the submitted search, or edit the draft and apply a new search.'}
                        </p> : emptySavedCorpus ? <>
                            <p>No saved jobs are available to browse yet. Add a job manually, or open Scheduler to collect jobs. AI setup is optional.</p>
                            <div className="browser-empty-actions">
                                <a className="browser-empty-action" href="#add-job">Add a Manual Job</a>
                                <a className="browser-empty-action" href="#scheduler">Open Scheduler</a>
                            </div>
                        </> : <>
                            <p>{resultKind === 'ranked' || appliedRetrievalMode !== 'lexical'
                                ? 'No ranked matches were returned. Choose Keyword and submit a new search to browse saved jobs.'
                                : 'No jobs match the applied search. Edit the draft and choose New search, or remove an applied layer.'}</p>
                            <button className="browser-empty-action" type="button" onClick={handleEditEmptySearchDraft}>Edit search draft</button>
                        </>}
                    </div>
                ) : jobs.length > 0 ? (
                    <>
                        <div className="job-grid">
                            {jobs.map((job) => (
                                <article
                                    key={job.id}
                                    className="job-card glass-panel"
                                    aria-label={`${job.title} at ${job.company_name}`}
                                >
                                    <div className="job-card-header">
                                        <h3 className="job-title">{readableJoinedText(job.title)}</h3>
                                        <button
                                            ref={(element) => {
                                                if (element) viewButtonRefs.current.set(job.id, element);
                                                else viewButtonRefs.current.delete(job.id);
                                            }}
                                            type="button"
                                            className="view-btn"
                                            aria-label={`View ${job.title} at ${job.company_name}`}
                                            onClick={() => setSelectedJobId(job.id)}
                                        >
                                            <ExternalLink size={16} aria-hidden="true" />
                                            <span>View details</span>
                                        </button>
                                    </div>

                                    <p
                                        className="job-ai-freshness"
                                        data-freshness={AI_FRESHNESS_LABELS.has(job.job_intelligence_freshness)
                                            ? job.job_intelligence_freshness : 'unknown'}
                                    >
                                        {AI_FRESHNESS_LABELS.get(job.job_intelligence_freshness)
                                            || 'AI analysis status unavailable'}
                                    </p>

                                    <div className="job-meta-grid">
                                        <div className="meta-item">
                                            <Building2 size={16} className="meta-icon" />
                                            <span>{readableJoinedText(job.company_name)}</span>
                                        </div>
                                        <div className="meta-item">
                                            <MapPin size={16} className="meta-icon" />
                                            <span>{readableJoinedText(job.location)}</span>
                                        </div>
                                        <div className="meta-item meta-item-salary">
                                            <span>Salary: {readableJoinedText(formatSalaryDisplay(job))}</span>
                                        </div>
                                        {job.posted_date && (
                                            <div className="meta-item meta-item-date">
                                                <CalendarDays size={16} className="meta-icon" />
                                                <PostedDate postedDate={job.posted_date} compact />
                                            </div>
                                        )}
                                    </div>

                                    <div className="job-tags-area">
                                        {job.employment_types?.length > 0 ? (
                                            job.employment_types.map((employmentType) => (
                                                <span key={employmentType.code} className="tag type-tag">
                                                    {employmentType.label}
                                                </span>
                                            ))
                                        ) : (
                                            <span className="tag type-tag">Employment Type: Unknown</span>
                                        )}
                                        <span className="tag experience-tag">
                                            Experience: {formatExperienceDisplay(job).label}
                                        </span>
                                    </div>
                                </article>
                            ))}
                        </div>

                        <PaginationControl
                            page={pagination.page}
                            totalPages={pagination.totalPages}
                            totalItems={pagination.total}
                            isLoading={isLoading}
                            onPageChange={handlePageChange}
                            summaryText={`Page ${pagination.page} of ${Math.max(pagination.totalPages || 1, 1)} (${pagination.total} jobs)`}
                            hideWhenSinglePage
                        />
                    </>
                ) : null}
            </div>

            </div>

            {selectedJobId && (
                <JobDetailModal
                    jobId={selectedJobId}
                    apiUrl={API_BASE_URL}
                    capabilities={capabilities}
                    capabilitiesLoading={capabilitiesLoading}
                    onRestoreFocus={() => {
                        (viewButtonRefs.current.get(selectedJobId)
                            || queryConsoleRef.current?.querySelector('input:not(:disabled)')
                            || browserHeadingRef.current)?.focus();
                    }}
                    onJobUpdated={() => {
                        void fetchJobs({
                            scope: activeScope,
                            page: 1,
                            pageSize: pagination.pageSize,
                            refreshFacets: true,
                            requestedRetrievalMode: appliedRetrievalMode,
                        });
                    }}
                    onClose={() => setSelectedJobId(null)}
                />
            )}
        </div>
    );
}

export default JobBrowser;
