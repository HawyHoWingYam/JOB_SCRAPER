import React, { useRef } from 'react';
import { Search, X } from 'lucide-react';
import { isComposingKeyEvent } from '../utils/keyboardComposition';

function SearchBar({ value, onChange, onSubmit, isLoading, placeholder, errorMessageId }) {
    const inputRef = useRef(null);
    const handleClear = (event) => {
        if (isLoading) return;
        if (document.activeElement === event.currentTarget) inputRef.current?.focus();
        onChange('');
    };

    const handleKeyDown = (event) => {
        if (isComposingKeyEvent(event)) return;
        if (event.key === 'Enter' && onSubmit && !isLoading) {
            event.preventDefault();
            onSubmit();
        }
    };

    return (
        <div className="search-bar premium-search">
            <Search className="search-icon" size={20} />
            <input
                ref={inputRef}
                type="text"
                aria-label="Search Job Description"
                aria-invalid={errorMessageId ? true : undefined}
                aria-describedby={errorMessageId}
                placeholder={placeholder || 'Search Job Description...'}
                value={value || ''}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={handleKeyDown}
                readOnly={isLoading}
                aria-busy={isLoading}
                className="premium-input search-input"
            />
            {value && (
                <button
                    type="button"
                    className="clear-search-btn"
                    onClick={handleClear}
                    disabled={isLoading}
                    aria-label="Clear draft text"
                    title="Clear draft text"
                >
                    <X size={16} />
                </button>
            )}
        </div>
    );
}

export default SearchBar;
