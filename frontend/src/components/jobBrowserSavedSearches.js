import { normalizeScopeForSubmit } from './jobBrowserScopeUtils';
import { isStoredJobBrowserScope } from './jobBrowserStoredScope';
import { isJobRetrievalMode } from '../utils/jobRetrievalMode';

export const JOB_BROWSER_SAVED_SEARCHES_KEY = 'job-browser-saved-searches:v1';
export const JOB_BROWSER_SAVED_SEARCHES_LIMIT = 10;
export const JOB_BROWSER_SAVED_SEARCH_NAME_LIMIT = 80;
const STORAGE_ERROR = 'Saved searches could not be accessed in this browser. Your search and stored entries have not been changed.';
const FORMAT_ERROR = 'Stored saved searches use an unreadable or unsupported format. The stored data has not been changed.';
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const nonempty = value => typeof value === 'string' && Boolean(value.trim());

function validEntry(entry) {
    return object(entry) && nonempty(entry.id) && nonempty(entry.name)
        && entry.name.length <= JOB_BROWSER_SAVED_SEARCH_NAME_LIMIT
        && isJobRetrievalMode(entry.retrieval_mode) && entry.date_policy === 'fixed'
        && entry.ordering === 'server_default' && typeof entry.saved_at === 'string'
        && Number.isFinite(Date.parse(entry.saved_at)) && isStoredJobBrowserScope(entry.scope);
}

export function readJobBrowserSavedSearches(storage) {
    if (!storage) return { entries: [], error: STORAGE_ERROR, storageUnavailable: true };
    try {
        const raw = storage.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY);
        if (raw === null) return { entries: [], error: null, storageUnavailable: false };
        const value = JSON.parse(raw);
        if (value?.version !== 1 || !Array.isArray(value.entries)
            || value.entries.length > JOB_BROWSER_SAVED_SEARCHES_LIMIT
            || !value.entries.every(validEntry)
            || new Set(value.entries.map(entry => entry.id)).size !== value.entries.length
            || new Set(value.entries.map(entry => entry.name.trim().toLowerCase())).size !== value.entries.length) {
            return { entries: [], error: FORMAT_ERROR, storageUnavailable: true };
        }
        return { error: null, storageUnavailable: false, entries: value.entries.map(entry => ({
            ...entry, name: entry.name.trim(), scope: normalizeScopeForSubmit(entry.scope),
        })) };
    } catch {
        return { entries: [], error: STORAGE_ERROR, storageUnavailable: true };
    }
}

function writeEntries(storage, entries) {
    try {
        storage.setItem(JOB_BROWSER_SAVED_SEARCHES_KEY, JSON.stringify({ version: 1, entries }));
        return { entries, error: null, storageUnavailable: false };
    } catch {
        return { error: STORAGE_ERROR, storageUnavailable: true };
    }
}

export function saveJobBrowserSearch(storage, { name, scope, retrievalMode }) {
    const label = typeof name === 'string' ? name.trim() : '';
    if (!label || label.length > JOB_BROWSER_SAVED_SEARCH_NAME_LIMIT) {
        return { error: `Enter a search name between 1 and ${JOB_BROWSER_SAVED_SEARCH_NAME_LIMIT} characters.` };
    }
    if (!isJobRetrievalMode(retrievalMode) || !isStoredJobBrowserScope(scope)) {
        return { error: 'These search criteria could not be saved. Review the draft or apply a valid search first.' };
    }
    const current = readJobBrowserSavedSearches(storage);
    if (current.error) return { error: current.error, storageUnavailable: true };
    if (current.entries.some(entry => entry.name.toLowerCase() === label.toLowerCase())) {
        return { ...current, error: 'A saved search already uses this name. Choose another name or remove the existing entry first.' };
    }
    if (current.entries.length >= JOB_BROWSER_SAVED_SEARCHES_LIMIT) {
        return { ...current, error: `You have ${JOB_BROWSER_SAVED_SEARCHES_LIMIT} saved searches. Remove an entry before saving another.` };
    }
    let id = globalThis.crypto?.randomUUID?.() || `saved-${Date.now()}`;
    while (current.entries.some(entry => entry.id === id)) id += '-new';
    const entry = { id, name: label, scope: normalizeScopeForSubmit(scope),
        retrieval_mode: retrievalMode, saved_at: new Date().toISOString(),
        date_policy: 'fixed', ordering: 'server_default' };
    return writeEntries(storage, [entry, ...current.entries]);
}

export function removeJobBrowserSavedSearch(storage, id) {
    const current = readJobBrowserSavedSearches(storage);
    if (current.error) return { error: current.error, storageUnavailable: true };
    return writeEntries(storage, current.entries.filter(entry => entry.id !== id));
}
