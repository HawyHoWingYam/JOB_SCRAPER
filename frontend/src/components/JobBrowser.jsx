import React, { useEffect, useRef, useState } from 'react';
import { Building2, MapPin, CalendarDays, BrainCircuit, ExternalLink, Activity } from 'lucide-react';
import SearchBar from './SearchBar';
import FilterPanel from './FilterPanel';
import PaginationControl from './PaginationControl';
import JobDetailModal from './JobDetailModal';
import { API_BASE_URL, apiPath } from '../api/base';
import { apiFetchBlobResponse, apiFetchJson } from '../api/client';
import { fetchCapabilities } from '../api/capabilities';
import { hashForJobsRoute, parseJobsRoute } from '../appRoute';
import {
    createEmptyJobBrowserLayer,
    createEmptyJobBrowserScope,
    appendLayerToScope,
    hasPendingLayerChanges,
    normalizeLayerForSubmit,
    removeLayerFromScope,
    replaceLayerInScope,
    replaceScopeWithLayer,
} from './jobBrowserScopeUtils';
import {
    clearJobBrowserSession,
    readJobBrowserSession,
    writeJobBrowserSession,
} from './jobBrowserSessionStorage';
import { summarizeJobBrowserLayer } from './jobBrowserLayerSummary';
import { formatExperienceDisplay } from '../utils/experienceDisplay';
import { formatSalaryDisplay } from '../utils/salaryDisplay';
import {
    countPendingQueryChanges,
    getDatePresetForQuery,
    getDatePresetRange,
    getDateValidationError,
} from './jobBrowserQueryUtils';
import './JobBrowser.css';

function hasQueryValue(value) {
    if (Array.isArray(value)) {
        return value.length > 0;
    }
    return value !== '' && value != null;
}

function formatPostedDate(value) {
    if (!value) {
        return null;
    }

    return new Date(value).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
    });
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
    const exportAbortControllerRef = useRef(null);
    const lastWrittenRouteHashRef = useRef(null);
    const viewButtonRefs = useRef(new Map());
    const queryConsoleRef = useRef(null);
    const browserHeadingRef = useRef(null);
    const [jobs, setJobs] = useState([]);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState(null);
    const [searchError, setSearchError] = useState('');
    const [exportError, setExportError] = useState('');
    const [exportRejection, setExportRejection] = useState(null);
    const [exportStatus, setExportStatus] = useState('');
    const [exportMaxRows, setExportMaxRows] = useState(null);
    const [rankedResultLimit, setRankedResultLimit] = useState(null);
    const [exportFilterFocusRevision, setExportFilterFocusRevision] = useState(0);
    const [isExporting, setIsExporting] = useState(false);
    const [draftLayer, setDraftLayer] = useState(createEmptyJobBrowserLayer);
    const [activeScope, setActiveScope] = useState(createEmptyJobBrowserScope);
    const [editingLayerId, setEditingLayerId] = useState(null);
    const [filtersExpanded, setFiltersExpanded] = useState(false);
    const [filterOptions, setFilterOptions] = useState({
        sources: [],
        employment_types: [],
        source_classifications: [],
    });
    const [isFacetsLoading, setIsFacetsLoading] = useState(false);
    const [facetsError, setFacetsError] = useState('');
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
    const [capabilitiesError, setCapabilitiesError] = useState('');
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
    const unappliedChangeCount = pendingChangeCount + Number(hasModeChanges);
    const editingLayerNumber = activeScope.layers.findIndex((layer) => layer.client_id === editingLayerId) + 1;
    const appliedModeLabel = { lexical: 'Keyword', semantic: 'Meaning', hybrid: 'Combined' }[appliedRetrievalMode];
    const draftDatePreset = getDatePresetForQuery(draftLayer.structured_filters);
    const dateValidationError = getDateValidationError(draftLayer.structured_filters);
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
        setFacetsError('');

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
            setFilterOptions(data);
            return true;
        } catch (err) {
            if (!isLatestRequest() || err?.name === 'AbortError') return false;
            setFacetsError(err.message);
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
        requestedRetrievalMode = retrievalMode,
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
        const isLatestRequest = () => (
            searchRequestSequenceRef.current === requestSequence
            && !controller.signal.aborted
        );

        setIsLoading(true);
        if (refreshFacets) {
            setIsFacetsLoading(false);
            setFacetsError('');
        }
        setError(null);
        if (!exportRejection) setExportError('');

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

            setJobs(data.jobs);
            setResultKind(data.result_kind || 'exhaustive');
            setExportMaxRows(Number.isSafeInteger(data.export_max_rows) && data.export_max_rows > 0 ? data.export_max_rows : null);
            setRankedResultLimit(Number.isSafeInteger(data.result_limit) && data.result_limit > 0 ? data.result_limit : null);
            setExportRejection(null);
            setExportError('');
            setPagination((prev) => ({
                ...prev,
                page: data.total === 0 ? 1 : resolvedPage,
                pageSize,
                total: data.total,
                totalPages: data.total_pages
            }));
            const committedScope = data.applied_scope || scope;
            if (commitScope) {
                setActiveScope(committedScope);
                setAppliedRetrievalMode(requestedRetrievalMode);
                writeJobBrowserSession(
                    getJobBrowserSessionStorage(),
                    committedScope,
                );
                if (clearDraft) {
                    setDraftLayer(createEmptyJobBrowserLayer());
                }
            }

            setSearchError('');
            if (refreshFacets) {
                void fetchFacets({
                    scope: committedScope,
                    retrievalMode: requestedRetrievalMode,
                });
            }
            return true;
        } catch (err) {
            if (!isLatestRequest() || err?.name === 'AbortError') {
                return false;
            }
            if (err.status === 422 && err.code === 'invalid_search_expression') {
                setSearchError(err.message || 'Search expression is invalid.');
                return false;
            }
            setError(err.message);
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
        if (lastWrittenRouteHashRef.current === normalizedRouteHash) {
            lastWrittenRouteHashRef.current = null;
            return;
        }

        const routeScope = createScopeFromRouteHash(normalizedRouteHash);
        const scope = routeScope.layers.length > 0
            ? routeScope
            : readJobBrowserSession(getJobBrowserSessionStorage())
                || createEmptyJobBrowserScope();
        setSelectedJobId(null);
        setEditingLayerId(null);
        setDraftLayer(createEmptyJobBrowserLayer());
        fetchJobs({
            scope,
            page: 1,
            pageSize: pagination.pageSize,
            commitScope: true,
            clearDraft: true,
        });
        // fetchJobs intentionally follows the route boundary, not render identity.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [routeHash]);

    useEffect(() => {
        let cancelled = false;
        const controller = new AbortController();
        setCapabilitiesLoading(true);
        setCapabilitiesError('');

        fetchCapabilities({ signal: controller.signal })
            .then((payload) => {
                if (!cancelled) {
                    setCapabilities(payload);
                    setCapabilitiesLoading(false);
                }
            })
            .catch((err) => {
                if (!cancelled) {
                    setCapabilities(null);
                    setCapabilitiesError(err.message || 'Search availability could not be checked.');
                    setCapabilitiesLoading(false);
                }
            });

        return () => {
            cancelled = true;
            controller.abort();
        };
    }, [capabilitiesRevision]);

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

    const handleDiscardDraft = () => {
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

    const handleSearchAllJobs = async () => {
        if (dateValidationError || draftModeUnavailable) {
            return;
        }

        const scope = isLayerEmpty(draftLayer)
            ? createEmptyJobBrowserScope()
            : replaceScopeWithLayer(createEmptyJobBrowserScope(), {
                ...draftLayer,
                client_id: 'root',
            });

        const succeeded = await fetchJobs({
            scope,
            page: 1,
            pageSize: pagination.pageSize,
            commitScope: true,
            clearDraft: true,
        });
        if (succeeded) syncRouteToScope(scope);
    };

    const handleSearchWithinResults = async () => {
        if (dateValidationError || draftModeUnavailable || isLayerEmpty(draftLayer)) {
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

        const succeeded = await fetchJobs({
            scope,
            page: 1,
            pageSize: pagination.pageSize,
            commitScope: true,
            clearDraft: true,
        });
        if (succeeded) syncRouteToScope(scope);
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
        const layer = activeScope.layers.find(
            (candidate) => candidate.client_id === clientId,
        );
        if (!layer) return;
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
        if (!editingLayerId || dateValidationError || draftModeUnavailable || isLayerEmpty(draftLayer)) {
            return;
        }
        const nextScope = replaceLayerInScope(
            activeScope,
            editingLayerId,
            draftLayer,
        );
        const succeeded = await fetchJobs({
            scope: nextScope,
            page: 1,
            pageSize: pagination.pageSize,
            commitScope: true,
            clearDraft: true,
        });
        if (succeeded) {
            setEditingLayerId(null);
            syncRouteToScope(nextScope);
        }
    };

    const handleRemoveLayer = async (clientId) => {
        const nextScope = removeLayerFromScope(activeScope, clientId);
        const succeeded = await fetchJobs({
            scope: nextScope,
            page: 1,
            pageSize: pagination.pageSize,
            commitScope: true,
        });
        if (succeeded) {
            if (editingLayerId === clientId) {
                setEditingLayerId(null);
                setDraftLayer(createEmptyJobBrowserLayer());
            }
            syncRouteToScope(nextScope);
        }
    };

    const handleClearAllLayers = async () => {
        const nextScope = createEmptyJobBrowserScope();
        const succeeded = await fetchJobs({
            scope: nextScope,
            page: 1,
            pageSize: pagination.pageSize,
            commitScope: true,
            clearDraft: true,
        });
        if (succeeded) {
            setEditingLayerId(null);
            clearJobBrowserSession(getJobBrowserSessionStorage());
            syncRouteToScope(nextScope);
        }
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
        const isCurrent = () => exportAbortControllerRef.current === controller
            && !controller.signal.aborted;
        setIsExporting(true);
        setExportError('');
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
                setExportError(maxRows !== null
                    ? `Export${total !== null ? ` contains ${total.toLocaleString()} rows and` : ''} exceeds the ${maxRows.toLocaleString()}-row limit. Narrow the applied scope before exporting.`
                    : err.message || 'Export is too large. Narrow the applied scope before exporting.');
                return;
            }
            setExportError(err.code === 'REQUEST_TIMEOUT'
                ? 'Export timed out after 60 seconds. Try again.' : err.message);
        } finally {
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
                            {editingLayerId && `Editing layer ${editingLayerNumber} · `}
                            {unappliedChangeCount > 0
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
                        />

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
                                {capabilitiesError ? <p>Search availability could not be checked: {capabilitiesError}</p> : (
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
                                <button type="button" onClick={() => setCapabilitiesRevision((revision) => revision + 1)}>Retry search availability</button>
                            </div>
                        )}

                        <div className="query-action-row">
                            {editingLayerId ? (
                                <button
                                    type="button"
                                    className="apply-filters-btn"
                                    onClick={handleSaveLayer}
                                    disabled={isLoading || Boolean(dateValidationError) || draftModeUnavailable || isLayerEmpty(draftLayer)}
                                >
                                    Apply layer changes
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    className="apply-filters-btn"
                                    onClick={handleSearchAllJobs}
                                    disabled={isLoading || Boolean(dateValidationError) || draftModeUnavailable}
                                >
                                    New search
                                </button>
                            )}
                            {!editingLayerId && (
                                <button
                                    type="button"
                                    className="apply-filters-btn secondary"
                                    onClick={handleSearchWithinResults}
                                    disabled={isLoading || Boolean(dateValidationError) || draftModeUnavailable || activeScope.layers.length === 0 || isLayerEmpty(draftLayer)}
                                    title={activeScope.layers.length === 0 ? 'Start a new search before narrowing its results' : 'Keep every current layer and intersect these criteria'}
                                >
                                    Narrow current results
                                </button>
                            )}
                            {(editingLayerId || hasPendingChanges || hasModeChanges) && (
                                <button
                                    type="button"
                                    className="apply-filters-btn secondary"
                                    onClick={handleDiscardDraft}
                                    disabled={isLoading}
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

                        {searchError && (
                            <p className="filter-validation-message query-validation-message" role="alert">{searchError}</p>
                        )}

                    </div>
                </section>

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
                    onRetryFacets={() => {
                        void fetchFacets({
                            scope: activeScope,
                            retrievalMode: appliedRetrievalMode,
                        });
                    }}
                    datePreset={draftDatePreset}
                    validationError={dateValidationError}
                    pendingChangeCount={pendingChangeCount}
                />
            <div className="job-results-area">
                <div className="browser-result-toolbar">
                        <div className="query-console-results">
                            <div>
                                <span className="query-console-results-label">
                                    {resultKind === 'ranked' ? 'Ranked results' : 'Matched jobs'}
                                </span>
                                <strong>{pagination.total.toLocaleString()}</strong>
                            </div>
                            <div>
                                <span className="query-console-results-label">Page</span>
                                <strong>{pagination.page} / {Math.max(pagination.totalPages || 1, 1)}</strong>
                            </div>
                        </div>

                        <div className="query-action-row query-export-row">
                            <button
                                type="button"
                                className="apply-filters-btn secondary"
                                onClick={handleExport}
                                disabled={isLoading || isExporting || exportBlocked || pagination.total === 0}
                            >
                                {isExporting ? 'Preparing CSV…' : `Export ${pagination.total} results`}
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
                        <p className="query-result-scope">
                            <strong>{appliedModeLabel} search</strong>
                            <span>{activeScope.layers.length > 0 ? `${activeScope.layers.length} applied layers` : 'All jobs'}</span>
                            <span>{jobs.length} jobs on this page</span>
                        </p>
                        {exportError && (
                            <p className="filter-validation-message query-validation-message" role="alert" aria-label="CSV export">{exportError}</p>
                        )}
                </div>

                {activeScope.layers.length > 0 && (
                    <section
                        className="scope-trail glass-panel"
                        aria-labelledby="applied-layers-heading"
                    >
                        <div className="scope-trail-header">
                            <h3 id="applied-layers-heading">Applied layers</h3>
                            <button
                                type="button"
                                className="scope-remove-btn scope-clear-btn"
                                onClick={handleClearAllLayers}
                                disabled={isLoading}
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
                                                disabled={isLoading}
                                            >
                                                Edit layer
                                            </button>
                                            <button
                                                type="button"
                                                className="scope-remove-btn"
                                                onClick={() => handleRemoveLayer(layer.client_id)}
                                                disabled={isLoading}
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
                    <div className="error-message glass-panel" role="alert">
                        Could not update results: {error}
                    </div>
                )}
                {isLoading ? (
                    <div className="loading-state" role="status" aria-label="Loading job results" aria-live="polite">
                        <Activity className="spinner" size={32} aria-hidden="true" />
                        <p>Querying jobs…</p>
                    </div>
                ) : jobs.length === 0 && !error ? (
                    <div className="no-results glass-panel" role="status" aria-label="Empty job results" aria-live="polite">
                        <BrainCircuit size={48} className="empty-icon" aria-hidden="true" />
                        <h3>No Jobs Found</h3>
                        <p>Try a broader search or remove an applied filter.</p>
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
                                        <h3 className="job-title">{job.title}</h3>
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
                                        </button>
                                    </div>

                                    <div className="job-meta-grid">
                                        <div className="meta-item">
                                            <Building2 size={16} className="meta-icon" />
                                            <span>{job.company_name}</span>
                                        </div>
                                        <div className="meta-item">
                                            <MapPin size={16} className="meta-icon" />
                                            <span>{job.location}</span>
                                        </div>
                                        <div className="meta-item meta-item-salary">
                                            <span>Salary: {formatSalaryDisplay(job)}</span>
                                        </div>
                                        {job.posted_date && (
                                            <div className="meta-item meta-item-date">
                                                <CalendarDays size={16} className="meta-icon" />
                                                <span>Posted {formatPostedDate(job.posted_date)}</span>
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
