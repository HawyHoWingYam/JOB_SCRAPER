import React, { useRef, useState } from 'react';
import { getJobBrowserSearchHistoryStorage } from './jobBrowserSearchHistory';
import { summarizeJobBrowserLayer } from './jobBrowserLayerSummary';
import {
    JOB_BROWSER_SAVED_SEARCH_NAME_LIMIT, JOB_BROWSER_SAVED_SEARCHES_LIMIT,
    readJobBrowserSavedSearches, removeJobBrowserSavedSearch, saveJobBrowserSearch,
} from './jobBrowserSavedSearches';

const MODE_LABELS = { lexical: 'Keyword', semantic: 'Meaning', hybrid: 'Combined' };

export default function SavedSearches({ appliedScope, appliedMode, draftScope, draftMode,
    editingLayerNumber, hasAppliedResults, isLoading, facets, onSelect }) {
    const [state, setState] = useState(() => readJobBrowserSavedSearches(getJobBrowserSearchHistoryStorage()));
    const [name, setName] = useState('');
    const [source, setSource] = useState('applied');
    const [status, setStatus] = useState('');
    const [isOpen, setIsOpen] = useState(false);
    const nameInput = useRef(null);
    const scope = source === 'applied' ? appliedScope : draftScope;
    const mode = source === 'applied' ? appliedMode : draftMode;
    const unavailable = source === 'applied' ? !hasAppliedResults : isLoading;
    const update = result => {
        if (result.error) {
            const failure = result.storageUnavailable ? { error: result.error, storageUnavailable: true } : result;
            setState(current => ({ ...current, ...failure }));
            setStatus('');
            return false;
        }
        setState(result); return true;
    };
    const retry = event => {
        const ownsFocus = document.activeElement === event.currentTarget;
        if (update(readJobBrowserSavedSearches(getJobBrowserSearchHistoryStorage()))) {
            setStatus('Saved searches reloaded from this browser.');
            if (ownsFocus) nameInput.current?.focus();
        }
    };
    const save = event => {
        event.preventDefault();
        if (unavailable) return;
        if (update(saveJobBrowserSearch(getJobBrowserSearchHistoryStorage(), { name, scope, retrievalMode: mode }))) {
            setStatus(`Saved “${name.trim()}” in this browser.`); setName('');
        }
    };
    const remove = (entry, event) => {
        const ownsFocus = document.activeElement === event.currentTarget;
        if (update(removeJobBrowserSavedSearch(getJobBrowserSearchHistoryStorage(), entry.id))) {
            setStatus(`Removed “${entry.name}” from saved searches.`);
            if (ownsFocus) nameInput.current?.focus();
        }
    };
    return <details className="saved-searches recent-searches glass-panel" onToggle={event => setIsOpen(event.currentTarget.open)}>
        <summary className="recent-searches-summary">
            <span className="recent-searches-title">Saved searches</span>
            <span className="saved-searches-count">{state.storageUnavailable
                ? state.entries.length ? `${state.entries.length} previously loaded` : 'Unavailable'
                : `${state.entries.length} named locally`}</span>
        </summary>
        {isOpen && <div className="recent-searches-body">
            <p className="query-mode-note">Keep up to {JOB_BROWSER_SAVED_SEARCHES_LIMIT} named searches in this browser. Restoring one fills a draft; choose New search to apply it.</p>
            <p className="query-mode-note">Dates are saved as exact dates, including presets. They do not advance on restore. Results use the current server ordering.</p>
            <p className="query-mode-note">Labels use the current filter catalog. Unavailable catalog entries keep their original codes; unavailable search modes must be reviewed before applying.</p>
            <form className="saved-search-form" onSubmit={save}>
                <fieldset className="saved-search-source">
                    <legend>Save criteria from</legend>
                    {[['applied', 'Applied results'], ['draft', editingLayerNumber ? 'Layer changes draft' : 'New search draft']].map(([value, label]) => (
                        <label key={value}><input type="radio" name="saved-search-source" value={value} checked={source === value}
                            onChange={() => { setSource(value); setStatus(''); }} /><span>{label}</span></label>
                    ))}
                </fieldset>
                <p className="query-mode-note">{source === 'applied'
                    ? 'Uses the last successful results’ criteria and mode. Unapplied draft changes are not included.'
                    : editingLayerNumber ? `Includes the proposed changes to layer ${editingLayerNumber} and all other applied layers. Saving does not apply them.`
                        : 'Uses every layer that New search will submit. Saving does not run or validate the search.'}</p>
                <section aria-label="Criteria to save" className="saved-search-preview">
                    <strong>{MODE_LABELS[mode]} search</strong>
                    {scope.layers.length ? <ol>{scope.layers.map((layer, index) => <li key={`${layer.client_id}-${index}`}>
                        <strong>Layer {index + 1}</strong>: {summarizeJobBrowserLayer(layer, facets).join('; ')}
                    </li>)}</ol> : <p>All jobs</p>}
                </section>
                <label htmlFor="saved-search-name">Search name</label>
                <input ref={nameInput} id="saved-search-name" value={name} maxLength={JOB_BROWSER_SAVED_SEARCH_NAME_LIMIT}
                    required onChange={event => setName(event.target.value)} aria-describedby={state.error ? 'saved-search-error' : undefined} />
                <button type="submit" className="apply-filters-btn secondary" disabled={unavailable}>Save named search</button>
                {unavailable && <p className="query-mode-note">{source === 'applied' ? 'Apply a search successfully before saving its criteria.' : 'Wait for the current result request before saving this draft.'}</p>}
            </form>
            {state.error && <div className="recent-searches-recovery">
                <p id="saved-search-error" role="alert" aria-label="Saved searches">{state.error}</p>
                <p className="query-mode-note">Retry only reloads stored searches. It does not repeat saving or removal.</p>
                <button type="button" className="apply-filters-btn secondary" onClick={retry}>Retry saved searches</button>
            </div>}
            {status && <p role="status" aria-label="Saved searches">{status}</p>}
            {state.entries.length ? <ol className="recent-searches-list saved-search-list">
                {state.entries.map(entry => <li key={entry.id}>
                    <button type="button" className="recent-search-item" disabled={isLoading} onClick={() => {
                        if (onSelect(entry) !== false) setStatus(`Restored “${entry.name}” as a draft. Choose New search to apply it.`);
                    }}>
                        <span className="recent-search-item-heading"><strong>Restore {entry.name}</strong><small>{MODE_LABELS[entry.retrieval_mode]} search</small></span>
                        <span className="recent-search-item-summary">{entry.scope.layers.length
                            ? entry.scope.layers.map((layer, index) => `Layer ${index + 1}: ${summarizeJobBrowserLayer(layer, facets).join('; ')}`).join(' · ')
                            : 'All jobs'}</span>
                    </button>
                    <button type="button" className="apply-filters-btn secondary saved-search-remove" aria-label={`Remove saved search ${entry.name}`}
                        onClick={event => remove(entry, event)}>Remove</button>
                </li>)}
            </ol> : !state.error && <p>No named searches saved yet.</p>}
        </div>}
    </details>;
}
