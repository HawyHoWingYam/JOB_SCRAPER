import { normalizeScopeForSubmit } from './jobBrowserScopeUtils';
import { isJobRetrievalMode } from '../utils/jobRetrievalMode';
import { isStoredJobBrowserScope } from './jobBrowserStoredScope';


export const JOB_BROWSER_SESSION_KEY = 'job-browser-applied-scope:v1';
const SESSION_VERSION = 1;
const RESTORATION_ERROR = 'This tab’s saved search criteria could not be restored. They have not been applied. Review the draft and choose New search to replace the stored criteria.';

function normalizeSessionPage(page) {
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

export function writeJobBrowserSession(storage, scope, retrievalMode = 'lexical', page = 1) {
  if (!storage || !isJobRetrievalMode(retrievalMode)) return;
  const normalizedScope = normalizeScopeForSubmit(scope);
  const acceptedPage = normalizeSessionPage(page);
  try {
    if (normalizedScope.layers.length === 0 && acceptedPage === 1) {
      storage.removeItem(JOB_BROWSER_SESSION_KEY);
      return;
    }
    storage.setItem(JOB_BROWSER_SESSION_KEY, JSON.stringify({
      version: SESSION_VERSION,
      scope: normalizedScope,
      retrieval_mode: retrievalMode,
      page: acceptedPage,
    }));
  } catch {
    // Optional tab restoration must not interrupt an accepted search.
  }
}


export function readJobBrowserSessionResult(storage) {
  const empty = { state: null, error: null };
  if (!storage) return empty;
  let raw;
  try {
    raw = storage.getItem(JOB_BROWSER_SESSION_KEY);
  } catch {
    return empty;
  }
  if (raw == null) return empty;
  try {
    const payload = JSON.parse(raw);
    if (payload?.version !== SESSION_VERSION || !isStoredJobBrowserScope(payload?.scope)) {
      return { state: null, error: RESTORATION_ERROR };
    }
    const retrievalMode = payload.retrieval_mode === undefined ? 'lexical' : payload.retrieval_mode;
    if (!isJobRetrievalMode(retrievalMode)) return { state: null, error: RESTORATION_ERROR };
    // Page is only a navigation hint; invalid metadata cannot discard criteria.
    return { state: { scope: normalizeScopeForSubmit(payload.scope), retrievalMode,
      page: normalizeSessionPage(payload.page) }, error: null };
  } catch {
    return { state: null, error: RESTORATION_ERROR };
  }
}


export function readJobBrowserSessionState(storage) {
  return readJobBrowserSessionResult(storage).state;
}


export function readJobBrowserSession(storage) {
  return readJobBrowserSessionState(storage)?.scope || null;
}


export function clearJobBrowserSession(storage) {
  try {
    storage?.removeItem(JOB_BROWSER_SESSION_KEY);
  } catch {
    // The current applied scope can still be cleared when storage is blocked.
  }
}
