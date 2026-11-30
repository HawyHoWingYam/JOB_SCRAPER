import { normalizeScopeForSubmit } from './jobBrowserScopeUtils';
import { isJobRetrievalMode } from '../utils/jobRetrievalMode';
import { isStoredJobBrowserScope } from './jobBrowserStoredScope';


export const JOB_BROWSER_SEARCH_HISTORY_KEY = 'job-browser-search-history:v1';
export const JOB_BROWSER_SEARCH_HISTORY_LIMIT = 5;
const HISTORY_VERSION = 1;
const READ_ERROR = 'Recent searches could not be loaded from this browser. Retry to read the stored history, or clear it. Your current search is still usable.';
const WRITE_ERROR = 'This search could not be saved to recent history. Your search results are available. Retry to read the stored history; this will not save or run the search again.';
const CLEAR_ERROR = 'Recent searches could not be cleared from this browser. Any previously loaded entries remain visible. Retry reading the history, or try Clear history again.';


export function getJobBrowserSearchHistoryStorage() {
    if (typeof window === 'undefined') return null;
    try {
        return window.localStorage;
    } catch {
        return null;
    }
}


function isValidHistoryEntry(entry) {
    return entry
        && typeof entry === 'object'
        && isStoredJobBrowserScope(entry.scope)
        && isJobRetrievalMode(entry.retrieval_mode)
        && typeof entry.submitted_at === 'string'
        && Number.isFinite(Date.parse(entry.submitted_at));
}


function normalizeHistoryEntry(entry) {
    return {
        scope: normalizeScopeForSubmit(entry.scope),
        retrieval_mode: entry.retrieval_mode,
        submitted_at: entry.submitted_at,
    };
}


export function readJobBrowserSearchHistory(storage) {
    if (!storage) return { entries: [], error: READ_ERROR };
    try {
        const raw = storage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY);
        if (raw === null) return { entries: [], error: null };
        const payload = JSON.parse(raw);
        if (payload?.version !== HISTORY_VERSION || !Array.isArray(payload?.entries)) {
            return { entries: [], error: READ_ERROR };
        }
        const entries = payload.entries
            .filter(isValidHistoryEntry)
            .map(normalizeHistoryEntry)
            .filter((entry, index, entries) => (
                entries.findIndex((other) => sameSearch(entry, other)) === index
            ))
            .slice(0, JOB_BROWSER_SEARCH_HISTORY_LIMIT);
        return { entries, error: null };
    } catch {
        return { entries: [], error: READ_ERROR };
    }
}


function criteriaKey(entry) {
    return JSON.stringify({
        mode: entry.retrieval_mode,
        layers: entry.scope.layers.map(({ text_expression, structured_filters }) => ({
            text_expression,
            structured_filters,
        })),
    });
}

function sameSearch(left, right) {
    return criteriaKey(left) === criteriaKey(right);
}


export function recordJobBrowserSearchHistory(
    storage,
    { scope, retrievalMode, submittedAt = new Date().toISOString() },
) {
    const current = readJobBrowserSearchHistory(storage);
    if (current.error) return { entries: current.entries, error: WRITE_ERROR };
    if (!isStoredJobBrowserScope(scope) || !isJobRetrievalMode(retrievalMode)
        || typeof submittedAt !== 'string' || !Number.isFinite(Date.parse(submittedAt))) {
        return { entries: current.entries, error: WRITE_ERROR };
    }
    const normalizedEntry = normalizeHistoryEntry({
        scope: normalizeScopeForSubmit(scope),
        retrieval_mode: retrievalMode,
        submitted_at: submittedAt,
    });
    const entries = [
        normalizedEntry,
        ...current.entries.filter((entry) => !sameSearch(entry, normalizedEntry)),
    ].slice(0, JOB_BROWSER_SEARCH_HISTORY_LIMIT);

    try {
        storage.setItem(JOB_BROWSER_SEARCH_HISTORY_KEY, JSON.stringify({
            version: HISTORY_VERSION,
            entries,
        }));
        return { entries, error: null };
    } catch {
        return { entries: current.entries, error: WRITE_ERROR };
    }
}


export function clearJobBrowserSearchHistory(storage) {
    if (!storage) return { entries: [], error: CLEAR_ERROR };
    try {
        storage.removeItem(JOB_BROWSER_SEARCH_HISTORY_KEY);
        return { entries: [], error: null };
    } catch {
        return { entries: [], error: CLEAR_ERROR };
    }
}
