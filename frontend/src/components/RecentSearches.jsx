import React, { useRef, useState } from 'react';
import { History, Trash2 } from 'lucide-react';
import { summarizeJobBrowserLayer } from './jobBrowserLayerSummary';
import { getDateEvidencePresentation } from '../utils/dateEvidenceDisplay';


const RETRIEVAL_MODE_LABELS = {
    lexical: 'Keyword',
    semantic: 'Meaning',
    hybrid: 'Combined',
};


function summarizeSearch(entry, facets) {
    if (!entry.scope.layers.length) return ['All jobs'];
    return entry.scope.layers.flatMap((layer) => summarizeJobBrowserLayer(layer, facets));
}


function getSubmittedAtPresentation(value) {
    const presentation = getDateEvidencePresentation(value);
    if (!presentation) return { dateTime: null, label: 'Submitted time unavailable' };
    return { dateTime: presentation.dateTime, label: `Submitted ${presentation.absolute}` };
}


function RecentSearches({ entries, error, status, facets, onSelect, onClear, onRetry }) {
    const [isOpen, setIsOpen] = useState(false);
    const summaryRef = useRef(null);
    const recover = (event, operation) => {
        const ownsFocus = document.activeElement === event.currentTarget;
        if (operation() && ownsFocus) summaryRef.current?.focus();
    };

    return (
        <details
            className="recent-searches glass-panel"
            onToggle={(event) => setIsOpen(event.currentTarget.open)}
        >
            <summary ref={summaryRef} className="recent-searches-summary">
                <span className="recent-searches-title">
                    <History size={16} aria-hidden="true" />
                    Recent searches
                </span>
                <span className="recent-searches-count">
                    {error ? entries.length ? `${entries.length} previously loaded` : 'Unavailable'
                        : entries.length ? `${entries.length} saved locally` : 'None yet'}
                </span>
            </summary>
            {isOpen && <div className="recent-searches-body">
                <p className="query-mode-note">
                    Only searches you submit are retained locally in this browser.
                    Selecting one restores a draft; it does not run the search.
                </p>
                {error && <div className="recent-searches-recovery">
                    <p role="alert" aria-label="Recent search history">{error}</p>
                    <button type="button" className="apply-filters-btn secondary"
                        onClick={event => recover(event, onRetry)}>Retry recent searches</button>
                </div>}
                {status && <p role="status" aria-label="Recent search history">{status}</p>}
                {entries.length > 0 ? (
                    <ol className="recent-searches-list">
                        {entries.map((entry, index) => {
                            const summary = summarizeSearch(entry, facets);
                            const submittedAt = getSubmittedAtPresentation(entry.submitted_at);
                            return (
                                <li key={`${entry.submitted_at}-${index}`}>
                                    <button
                                        type="button"
                                        className="recent-search-item"
                                        onClick={() => onSelect(entry)}
                                    >
                                        <span className="recent-search-item-heading">
                                            <strong>{RETRIEVAL_MODE_LABELS[entry.retrieval_mode]} search</strong>
                                            <small>
                                                {submittedAt.dateTime ? (
                                                    <time dateTime={submittedAt.dateTime} title={submittedAt.label}>
                                                        {submittedAt.label}
                                                    </time>
                                                ) : submittedAt.label}
                                            </small>
                                        </span>
                                        <span className="recent-search-item-summary">
                                            {summary.join(' · ')}
                                        </span>
                                    </button>
                                </li>
                            );
                        })}
                    </ol>
                ) : !error && (
                    <p className="recent-searches-empty">No submitted searches yet.</p>
                )}
                {(entries.length > 0 || error) && (
                    <button
                        type="button"
                        className="apply-filters-btn secondary recent-searches-clear"
                        onClick={event => recover(event, onClear)}
                    >
                        <Trash2 size={16} aria-hidden="true" />
                        Clear history
                    </button>
                )}
            </div>}
        </details>
    );
}

export default RecentSearches;
