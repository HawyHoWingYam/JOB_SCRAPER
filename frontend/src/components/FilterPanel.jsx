import React, { useLayoutEffect, useRef } from 'react';
import { CalendarRange, ChevronDown, FilterX } from 'lucide-react';
import {
    CheckboxFacetSelector,
    HierarchyFacetSelector,
} from './FilterSelectorCard';
import RequestDiagnostic from './RequestDiagnostic';
import { requestErrorMessage } from './requestDiagnosticUtils';
import { MIN_CALENDAR_DATE, MAX_CALENDAR_DATE } from '../utils/calendarDate';

const SOURCE_OPTIONS = [
    { value: '', label: 'All Sources' },
    { value: 'jobsdb', label: 'JobsDB' },
    { value: 'ctgoodjobs', label: 'CTGoodJobs' },
    { value: 'offertoday', label: 'OfferToday' },
    { value: 'manual', label: 'Manual Entry' },
];

function hasFilterValue(value) {
    return value !== '' && value != null;
}

function formatSourceLabel(value) {
    const match = SOURCE_OPTIONS.find((option) => option.value === value);
    return match?.label || value;
}

function sourceClassificationLabel(option) {
    return `${formatSourceLabel(option.source)} · ${option.path || option.label}`;
}

function normalizeEmploymentTypeOption(option) {
    if (typeof option === 'string') {
        return {
            key: `legacy:${option}`,
            id: `legacy:${option}`,
            label: option,
            value: `legacy:${option}`,
            legacyLabel: option,
        };
    }
    if (
        option
        && typeof option === 'object'
        && (typeof option.code === 'string' || typeof option.id === 'string')
        && typeof option.label === 'string'
    ) {
        // Facet IDs are governed codes; legacy filter metadata uses `code`.
        const code = option.code ?? option.id;
        return {
            key: `code:${code}`,
            id: code,
            label: option.label,
            value: code,
            code,
            count: option.count,
        };
    }
    return null;
}

function FilterPanel({
    filters,
    onFilterChange,
    onReset,
    onDatePresetChange,
    filterOptions,
    isLoading,
    isFacetsLoading = false,
    facetsError = null,
    onRetryFacets,
    datePreset,
    validationError,
    validationFields = [],
    pendingChangeCount,
    expanded = true,
    onToggle,
}) {
    const dateFromRef = useRef(null);
    const dateToRef = useRef(null);
    const experienceFromRef = useRef(null);
    const experienceToRef = useRef(null);
    const pendingFocusRef = useRef(null);
    const facetErrorMessage = requestErrorMessage(facetsError);
    const facetControlsDisabled = isLoading || isFacetsLoading || Boolean(facetErrorMessage);
    const validationErrorId = 'job-browser-range-error';
    const dateDescription = validationFields.some((field) => field.startsWith('posted_date_'))
        ? `posting-window-help ${validationErrorId}` : 'posting-window-help';
    const firstValidationField = validationFields[0];

    useLayoutEffect(() => {
        const pending = pendingFocusRef.current;
        if (!expanded || !pending) return;
        const refs = {
            posted_date_from: dateFromRef,
            posted_date_to: dateToRef,
            experience_years_from: experienceFromRef,
            experience_years_to: experienceToRef,
        };
        const element = refs[pending.field]?.current;
        if (element && (document.activeElement === document.body || document.activeElement === pending.trigger)) {
            element.focus();
            pendingFocusRef.current = null;
        }
    }, [expanded, validationError]);

    const handleCorrectRange = () => {
        if (!firstValidationField) return;
        const refs = {
            posted_date_from: dateFromRef,
            posted_date_to: dateToRef,
            experience_years_from: experienceFromRef,
            experience_years_to: experienceToRef,
        };
        if (!expanded) {
            pendingFocusRef.current = { field: firstValidationField, trigger: document.activeElement };
            onToggle?.();
        } else {
            refs[firstValidationField]?.current?.focus();
        }
    };

    const handleDatePresetButton = (preset) => {
        if (preset === 'custom') {
            dateFromRef.current?.focus();
            return;
        }
        onDatePresetChange(preset);
    };
    const handleExperiencePresetButton = () => {
        onFilterChange({
            ...filters,
            experience_years_from: '5',
            experience_years_to: '',
        });
    };
    const handleChange = (field, value) => {
        onFilterChange({
            ...filters,
            [field]: value,
        });
    };
    const employmentTypeOptions = (filterOptions.employment_types || [])
        .map(normalizeEmploymentTypeOption)
        .filter(Boolean);
    const sourceOptions = filterOptions.sources?.length
        ? [SOURCE_OPTIONS[0], ...filterOptions.sources.map((option) => ({
            value: option.id,
            label: `${option.label} (${option.count} jobs)`,
            count: option.count,
        }))]
        : SOURCE_OPTIONS;
    const sourceClassificationOptions = (
        filterOptions.source_classifications || []
    ).map((option) => ({
        ...option,
        displayLabel: sourceClassificationLabel(option),
    }));

    const handleEmploymentTypeChange = (selectedValues) => {
        const selectedOptions = employmentTypeOptions.filter((option) =>
            selectedValues.includes(option.id),
        );
        onFilterChange({
            ...filters,
            employment_type_codes: selectedOptions
                .map((option) => option.code)
                .filter(Boolean),
            employment_type:
                selectedOptions.find((option) => option.legacyLabel)
                    ?.legacyLabel || '',
        });
    };

    const activeFilters = [
        filters.source_site && `Source: ${formatSourceLabel(filters.source_site)}`,
        filters.source_classification_ids?.length > 0 &&
            `Source Classification Paths: ${filters.source_classification_ids
                .map((id) => {
                    const option = filterOptions.source_classifications?.find(
                        (item) => item.id === id,
                    );
                    return option ? sourceClassificationLabel(option) : id;
                })
                .join(', ')}`,
        filters.employment_type_codes?.length > 0 &&
            `Employment Type: ${filters.employment_type_codes
                .map((code) =>
                    employmentTypeOptions.find((option) => option.code === code)
                        ?.label || code,
                )
                .join(', ')}`,
        filters.employment_type && `Employment Type: ${filters.employment_type}`,
        filters.posted_date_from && `Date from: ${filters.posted_date_from}`,
        filters.posted_date_to && `Date to: ${filters.posted_date_to}`,
        hasFilterValue(filters.experience_years_from) && `Experience from: ${filters.experience_years_from} years`,
        hasFilterValue(filters.experience_years_to) && `Experience to: ${filters.experience_years_to} years`,
    ].filter(Boolean);

    const datePresetOptions = [
        { id: 'any_time', label: 'Any time' },
        { id: 'today', label: 'Today' },
        { id: 'last_7_days', label: 'Last 7 days' },
        { id: 'last_30_days', label: 'Last 30 days' },
        { id: 'this_month', label: 'This month' },
        { id: 'custom', label: 'Custom' },
    ];

    return (
        <div className="filter-workspace">
            <section className="filter-deck glass-panel">
                <div className="filter-deck-header">
                    <div>
                        {onToggle ? (
                            <button
                                type="button"
                                className="filter-deck-toggle"
                                aria-label="Filters"
                                aria-expanded={expanded}
                                aria-controls="job-browser-draft-filters"
                                onClick={onToggle}
                            >
                                <ChevronDown size={18} aria-hidden="true" />
                                Filters
                                {activeFilters.length > 0 && <span>{activeFilters.length} selected</span>}
                            </button>
                        ) : <h3>Filters</h3>}
                        <p className="filter-card-hint">
                            Source, employment, posting dates and experience. Apply with the search.
                        </p>
                    </div>
                    <div className="filter-deck-actions" hidden={!expanded}>
                        <button
                            type="button"
                            className="clear-filters-btn"
                            onClick={onReset}
                            disabled={isLoading}
                            title="Reset draft filters"
                        >
                            <FilterX size={16} />
                            <span>Reset filters</span>
                        </button>
                    </div>
                </div>

                {isFacetsLoading && (
                    <p
                        className="filter-facet-state"
                        role="status"
                        aria-label="Refreshing filter counts"
                    >
                        Refreshing filter counts…
                    </p>
                )}
                {facetErrorMessage && (
                    <div className="filter-facet-state error" role="alert">
                        <span>{facetErrorMessage}</span>
                        <RequestDiagnostic requestId={facetsError?.requestId} />
                        <button type="button" onClick={onRetryFacets}>
                            Retry filter counts
                        </button>
                    </div>
                )}

                <div id="job-browser-draft-filters" className="filter-draft-fields" hidden={!expanded}>
                    <div className="filter-chip-row" aria-label="Draft filters">
                        {activeFilters.length === 0 ? (
                            <span className="filter-chip filter-chip-empty">No filters selected</span>
                        ) : (
                            activeFilters.map((filter) => (
                                <span key={filter} className="filter-chip">
                                    {filter}
                                </span>
                            ))
                        )}
                        {pendingChangeCount > 0 && (
                            <span className="filter-chip filter-chip-pending">
                                {pendingChangeCount} pending change{pendingChangeCount === 1 ? '' : 's'}
                            </span>
                        )}
                    </div>

                    <div className="filter-grid">
                        <label className="filter-field">
                            <span className="filter-label">Source</span>
                            <select
                                className="premium-select"
                                value={filters.source_site || ''}
                                onChange={(e) => handleChange('source_site', e.target.value)}
                                disabled={facetControlsDisabled}
                            >
                                {sourceOptions.map((option) => (
                                    <option
                                        key={option.value || 'all'}
                                        value={option.value}
                                        disabled={option.count === 0 && filters.source_site !== option.value}
                                    >
                                        {option.label}
                                    </option>
                                ))}
                            </select>
                        </label>

                        <HierarchyFacetSelector
                            title="Source Classification Paths"
                            options={sourceClassificationOptions}
                            selectedIds={filters.source_classification_ids || []}
                            onChange={(ids) => handleChange('source_classification_ids', ids)}
                            disabled={facetControlsDisabled}
                            groupBySource
                        />

                        <CheckboxFacetSelector
                            title="Employment Type"
                            options={employmentTypeOptions}
                            selectedIds={[
                                ...(filters.employment_type_codes || []),
                                ...(filters.employment_type
                                    ? [`legacy:${filters.employment_type}`]
                                    : []),
                            ]}
                            onChange={handleEmploymentTypeChange}
                            disabled={facetControlsDisabled}
                        />

                        <label className="filter-field">
                            <span className="filter-label">Date From</span>
                            <input
                                ref={dateFromRef}
                                className="premium-input"
                                type="date"
                                min={MIN_CALENDAR_DATE}
                                max={MAX_CALENDAR_DATE}
                                value={filters.posted_date_from || ''}
                                onChange={(e) => handleChange('posted_date_from', e.target.value)}
                                disabled={isLoading}
                                aria-invalid={validationFields.includes('posted_date_from') || undefined}
                                aria-describedby={dateDescription}
                            />
                        </label>

                        <label className="filter-field">
                            <span className="filter-label">Date To</span>
                            <input
                                ref={dateToRef}
                                className="premium-input"
                                type="date"
                                min={MIN_CALENDAR_DATE}
                                max={MAX_CALENDAR_DATE}
                                value={filters.posted_date_to || ''}
                                onChange={(e) => handleChange('posted_date_to', e.target.value)}
                                disabled={isLoading}
                                aria-invalid={validationFields.includes('posted_date_to') || undefined}
                                aria-describedby={dateDescription}
                            />
                        </label>

                        <label className="filter-field">
                            <span className="filter-label">Job experience from</span>
                            <input
                                ref={experienceFromRef}
                                className="premium-input"
                                type="number"
                                inputMode="numeric"
                                min="0"
                                step="1"
                                value={filters.experience_years_from ?? ''}
                                onChange={(e) => handleChange('experience_years_from', e.target.value)}
                                disabled={isLoading}
                                aria-invalid={validationFields.includes('experience_years_from') || undefined}
                                aria-describedby={validationFields.includes('experience_years_from') ? validationErrorId : undefined}
                            />
                        </label>

                        <label className="filter-field">
                            <span className="filter-label">Job experience to</span>
                            <input
                                ref={experienceToRef}
                                className="premium-input"
                                type="number"
                                inputMode="numeric"
                                min="0"
                                step="1"
                                value={filters.experience_years_to ?? ''}
                                onChange={(e) => handleChange('experience_years_to', e.target.value)}
                                disabled={isLoading}
                                aria-invalid={validationFields.includes('experience_years_to') || undefined}
                                aria-describedby={validationFields.includes('experience_years_to') ? validationErrorId : undefined}
                            />
                        </label>

                        <div className="filter-field filter-field-wide">
                            <span className="filter-label">Experience Matching</span>
                            <div className="filter-preset-row" role="group" aria-label="Experience presets">
                                <button
                                    type="button"
                                    className={`filter-preset-btn${filters.experience_years_from === '5' && !hasFilterValue(filters.experience_years_to) ? ' is-active' : ''}`}
                                    onClick={handleExperiencePresetButton}
                                    disabled={isLoading}
                                    aria-pressed={filters.experience_years_from === '5' && !hasFilterValue(filters.experience_years_to)}
                                >
                                    At least 5 years
                                </button>
                            </div>
                            <div className="filter-date-note">
                                <span>
                                    Matches postings whose original experience range overlaps this query range.
                                    Explicitly unspecified postings count as 0–1 years.
                                    This shortcut changes unapplied draft filters; submit with New search or Apply layer changes.
                                </span>
                            </div>
                        </div>

                        <div className="filter-field filter-field-wide">
                            <span className="filter-label">Posting Window</span>
                            <div className="filter-preset-row" role="group" aria-label="Posting window presets">
                                {datePresetOptions.map((preset) => (
                                    <button
                                        key={preset.id}
                                        type="button"
                                        className={`filter-preset-btn${preset.id !== 'custom' && datePreset === preset.id ? ' is-active' : ''}`}
                                        onClick={() => handleDatePresetButton(preset.id)}
                                        disabled={isLoading}
                                        aria-pressed={preset.id === 'custom' ? undefined : datePreset === preset.id}
                                    >
                                        {preset.id === 'custom' ? 'Edit dates' : preset.label}
                                    </button>
                                ))}
                            </div>
                            <div className="filter-date-note">
                                <CalendarRange size={16} />
                                <span id="posting-window-help">Based on the job post calendar date. Presets use your browser's calendar date, include both endpoints and change unapplied draft filters.</span>
                            </div>
                        </div>
                    </div>
                </div>
                {validationError && (
                    <div className="filter-validation-message" role="alert">
                        <p id={validationErrorId}>{validationError}</p>
                        <button type="button" onClick={handleCorrectRange} disabled={isLoading}>
                            Correct range
                        </button>
                    </div>
                )}
            </section>
        </div>
    );
}

export default FilterPanel;
