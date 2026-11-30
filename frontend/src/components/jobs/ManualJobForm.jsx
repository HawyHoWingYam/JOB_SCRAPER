import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Loader, Search } from 'lucide-react';

import { apiPath } from '../../api/base';
import { apiFetchJson } from '../../api/client';
import { isComposingKeyEvent } from '../../utils/keyboardComposition';
import RequestDiagnostic from '../RequestDiagnostic';
import { normalizeRequestError } from '../requestDiagnosticUtils';
import { decodeCompanyLookupResponse } from '../companies/companyListResponse';
import { clearManualSave, manualSaveFormValue, readManualSave, retainManualSave } from './manualJobSaveRecovery';
import { useManualJobExitGuard } from './manualJobExitGuard';
import './AddJobPage.css';

const EMPTY_DETAILS = {
  salaryMin: '',
  salaryMax: '',
  salaryCurrency: 'HKD',
  location: '',
  employmentTypeCodes: [],
  postedDate: '',
  experienceMin: '',
  experienceMax: '',
};

const SALARY_CURRENCIES = ['HKD', 'USD', 'CNY', 'GBP', 'EUR', 'SGD', 'AUD', 'CAD', 'JPY'];
const EMPTY_COMPANY_READ = { query: null, status: 'idle', items: [], error: null };

function newIdempotencyKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `manual-job-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function logicalPayload(payload) {
  return JSON.stringify(Object.fromEntries(
    Object.entries(payload).filter(([key]) => key !== 'duplicate_confirmation'),
  ));
}

export default function ManualJobForm(props) {
  const scope = `${props.method || 'POST'}:${apiPath(props.endpoint || '/jobs/manual')}`;
  return <ManualJobFormFields key={scope} {...props} />;
}

function ManualJobFormFields({
  endpoint = '/jobs/manual',
  method = 'POST',
  initialValue = null,
  submitLabel = 'Add Job',
  onSuccess,
  onCancel,
  exitGuardRef,
}) {
  const url = apiPath(endpoint);
  const [recovery] = useState(() => {
    try {
      return { command: readManualSave(method, url), error: '' };
    } catch (error) {
      return { command: null, error: error.message };
    }
  });
  const formValue = recovery.command ? manualSaveFormValue(recovery.command) : initialValue;
  const [pendingSave, setPendingSave] = useState(recovery.command);
  const [recoveryError, setRecoveryError] = useState(recovery.error);
  const [title, setTitle] = useState(formValue?.title || '');
  const [description, setDescription] = useState(formValue?.description || '');
  const [companyMode, setCompanyMode] = useState(
    formValue?.company?.mode === 'new' ? 'new' : 'existing',
  );
  const [selectedCompany, setSelectedCompany] = useState(
    formValue?.company?.mode === 'existing' ? formValue.company.value : null,
  );
  const [companySearch, setCompanySearch] = useState(selectedCompany?.name || '');
  const [companyRead, setCompanyRead] = useState(EMPTY_COMPANY_READ);
  const companyReadRef = useRef(null);
  const companyInputRef = useRef(null);
  const isCurrentCompanyQuery = companyRead.query === companySearch.trim();
  const companySuggestions = isCurrentCompanyQuery ? companyRead.items : [];
  const companySearchError = isCurrentCompanyQuery ? companyRead.error : null;
  const isSearchingCompany = isCurrentCompanyQuery && companyRead.status === 'loading';
  const isCompanySearchEmpty = isCurrentCompanyQuery && companyRead.status === 'ready'
    && companySuggestions.length === 0 && !selectedCompany;
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const companySuggestionsId = `company-suggestions-${useId()}`;
  const companySearchErrorId = `company-search-error-${useId()}`;
  const companySearchResultsId = `company-search-results-${useId()}`;
  const employmentTypesErrorId = `employment-types-error-${useId()}`;
  const employmentTypesResultsId = `employment-types-results-${useId()}`;
  const [newCompany, setNewCompany] = useState({
    name: formValue?.company?.name || '',
    website: formValue?.company?.website || '',
    location: formValue?.company?.location || '',
  });
  const [details, setDetails] = useState({
    ...EMPTY_DETAILS,
    ...(formValue?.details || {}),
  });
  const [employmentTypeOptions, setEmploymentTypeOptions] = useState([]);
  const [employmentTypesError, setEmploymentTypesError] = useState(null);
  const [isLoadingEmploymentTypes, setIsLoadingEmploymentTypes] = useState(true);
  const isEmploymentTypesEmpty = !isLoadingEmploymentTypes && !employmentTypesError
    && employmentTypeOptions.length === 0;
  const [employmentTypesReadVersion, setEmploymentTypesReadVersion] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [fieldValidation, setFieldValidation] = useState(null);
  const fieldValidationId = `manual-validation-${useId()}`;
  const formRef = useRef(null);
  const optionalDetailsRef = useRef(null);
  const [duplicateReview, setDuplicateReview] = useState(null);
  const keyRef = useRef(recovery.command?.key || newIdempotencyKey());
  const attemptedPayloadRef = useRef(recovery.command
    ? logicalPayload(recovery.command.payload)
    : '');
  const requestRef = useRef(null);
  // Include incomplete and temporarily hidden input, not just a valid API payload.
  const draft = JSON.stringify({
    title, description, companyMode, companySearch,
    companyId: selectedCompany?.id || null,
    newCompany,
    details: {
      ...details,
      salaryMin: String(details.salaryMin), salaryMax: String(details.salaryMax),
      experienceMin: String(details.experienceMin), experienceMax: String(details.experienceMax),
      employmentTypeCodes: [...details.employmentTypeCodes].sort(),
    },
  });
  const { confirmExit, markSaved } = useManualJobExitGuard(draft, pendingSave, exitGuardRef);

  // A new validation object represents an explicit failed submit, including a
  // repeated failure. Lookup reads and unrelated edits must not reclaim focus.
  useLayoutEffect(() => {
    if (!fieldValidation || pendingSave || recoveryError || isSubmitting) return;
    if (fieldValidation.field === 'salary' || fieldValidation.field === 'experience') {
      optionalDetailsRef.current.open = true;
    }
    formRef.current?.elements.namedItem(fieldValidation.inputId)?.focus();
  }, [fieldValidation, pendingSave, recoveryError, isSubmitting]);

  const clearFieldValidation = field => {
    setFieldValidation(previous => previous?.field === field ? null : previous);
  };
  const validationProps = field => fieldValidation?.field === field
    ? { 'aria-invalid': true, 'aria-describedby': fieldValidationId } : {};
  const validationFeedback = field => fieldValidation?.field === field && (
    <p id={fieldValidationId} className="add-job-field-error" role="alert">{fieldValidation.message}</p>
  );

  useEffect(() => () => {
    requestRef.current?.abort();
    requestRef.current = null;
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoadingEmploymentTypes(true);
    apiFetchJson(apiPath('/jobs/filters?include_source_classifications=false&include_all_employment_types=true'), { signal: controller.signal })
      .then((payload) => {
        if (controller.signal.aborted) return;
        const options = payload?.employment_types;
        const seenCodes = new Set();
        if (!Array.isArray(options) || options.some(option => {
          if (typeof option?.code !== 'string' || !option.code.trim()
            || typeof option?.label !== 'string' || !option.label.trim() || seenCodes.has(option.code)) return true;
          seenCodes.add(option.code);
          return false;
        })) throw new Error('Employment types response is unavailable. Retry the lookup.');
        setEmploymentTypeOptions(options);
        setEmploymentTypesError(null);
        setIsLoadingEmploymentTypes(false);
      })
      .catch((error) => {
        if (error.name !== 'AbortError' && !controller.signal.aborted) {
          setEmploymentTypesError(normalizeRequestError(error));
          setIsLoadingEmploymentTypes(false);
        }
      });
    return () => controller.abort();
  }, [employmentTypesReadVersion]);

  const retryEmploymentTypes = () => {
    if (isLoadingEmploymentTypes) return;
    setIsLoadingEmploymentTypes(true);
    setEmploymentTypesReadVersion((value) => value + 1);
  };

  const cancelCompanyRead = useCallback(() => {
    const owner = companyReadRef.current;
    companyReadRef.current = null;
    if (owner) { clearTimeout(owner.timer); owner.controller.abort(); }
  }, []);

  const clearCompanyRead = () => {
    cancelCompanyRead();
    setCompanyRead(EMPTY_COMPANY_READ);
    setActiveSuggestion(-1);
  };

  const readCompanies = useCallback(async owner => {
    const isCurrent = () => companyReadRef.current === owner && !owner.controller.signal.aborted && !requestRef.current;
    if (!isCurrent()) return;
    setCompanyRead(previous => ({ query: owner.query, status: 'loading', items: [],
      error: previous.query === owner.query ? previous.error : null }));
    try {
      const params = new URLSearchParams({ q: owner.query, status: 'all', page_size: '10', page: '1', projection: 'lookup' });
      const payload = await apiFetchJson(apiPath(`/companies?${params}`), { signal: owner.controller.signal });
      if (!isCurrent()) return;
      decodeCompanyLookupResponse(payload);
      if (owner.retryButton && document.activeElement === owner.retryButton) companyInputRef.current?.focus();
      setCompanyRead({ query: owner.query, status: 'ready', items: payload.items, error: null });
      setActiveSuggestion(-1);
    } catch (error) {
      if (error.name !== 'AbortError' && isCurrent()) {
        setCompanyRead({ query: owner.query, status: 'error', items: [], error: normalizeRequestError(error) });
        setActiveSuggestion(-1);
      }
    } finally {
      if (companyReadRef.current === owner) companyReadRef.current = null;
    }
  }, []);

  useEffect(() => {
    setCompanyRead(EMPTY_COMPANY_READ);
    setActiveSuggestion(-1);
    if (pendingSave || recoveryError || companyMode !== 'existing' || selectedCompany || !companySearch.trim()) return undefined;
    const owner = { query: companySearch.trim(), controller: new AbortController() };
    companyReadRef.current = owner;
    owner.timer = setTimeout(() => { void readCompanies(owner); }, 300);
    return cancelCompanyRead;
  }, [cancelCompanyRead, readCompanies, companyMode, companySearch, pendingSave, recoveryError, selectedCompany]);

  const retryCompanySearch = event => {
    if (companyReadRef.current || requestRef.current || pendingSave || recoveryError || isSubmitting
      || companyMode !== 'existing' || selectedCompany || !companySearchError || !companySearch.trim()) return;
    const owner = { query: companySearch.trim(), controller: new AbortController(), retryButton: event.currentTarget };
    companyReadRef.current = owner;
    void readCompanies(owner);
  };

  const companyChoice = useMemo(() => {
    if (companyMode === 'existing') {
      return selectedCompany
        ? { mode: 'existing', company_id: selectedCompany.id }
        : null;
    }
    return newCompany.name.trim()
      ? {
          mode: 'new',
          name: newCompany.name.trim(),
          website: newCompany.website.trim() || null,
          location: newCompany.location.trim() || null,
        }
      : null;
  }, [companyMode, newCompany, selectedCompany]);

  const buildPayload = (confirmation = null) => ({
    company: companyChoice,
    title: title.trim(),
    description: description.trim() || null,
    salary_min: details.salaryMin === '' ? null : Number(details.salaryMin),
    salary_max: details.salaryMax === '' ? null : Number(details.salaryMax),
    salary_currency: details.salaryCurrency,
    location: details.location.trim() || null,
    employment_type_codes: details.employmentTypeCodes,
    posted_date: details.postedDate || null,
    experience_min_years: details.experienceMin === '' ? null : Number(details.experienceMin),
    experience_max_years: details.experienceMax === '' ? null : Number(details.experienceMax),
    ...(confirmation ? { duplicate_confirmation: confirmation } : {}),
  });

  const validate = (payload) => {
    if (!payload.title) return { field: 'title', inputId: 'job-title', message: 'Job title is required.' };
    if (!payload.company) return { field: 'company', inputId: companyMode === 'existing' ? 'company-search-input' : 'new-company-name', message: 'Company is required.' };
    if (
      payload.salary_min !== null && payload.salary_max !== null
      && payload.salary_min > payload.salary_max
    ) return { field: 'salary', inputId: 'salary-min', message: 'Salary minimum cannot exceed salary maximum.' };
    if (
      payload.experience_min_years !== null && payload.experience_max_years !== null
      && payload.experience_min_years > payload.experience_max_years
    ) return { field: 'experience', inputId: 'exp-min', message: 'Experience minimum cannot exceed experience maximum.' };
    return null;
  };

  const restoreCommand = (command) => {
    const value = manualSaveFormValue(command);
    setTitle(value.title);
    setDescription(value.description);
    setCompanyMode(value.company.mode);
    setSelectedCompany(value.company.value || null);
    setCompanySearch(value.company.value?.name || '');
    setNewCompany({ name: value.company.name || '', website: value.company.website || '', location: value.company.location || '' });
    setDetails(value.details);
    setPendingSave(command);
    keyRef.current = command.key;
    attemptedPayloadRef.current = logicalPayload(command.payload);
    setDuplicateReview(null);
    setFieldValidation(null);
  };

  const checkRecovery = () => {
    try {
      const command = readManualSave(method, url);
      if (command) restoreCommand(command);
      setRecoveryError('');
      setFormError('');
      setFieldValidation(null);
    } catch (error) {
      setRecoveryError(error.message);
    }
  };

  const submit = async (confirmation = null) => {
    if (requestRef.current || recoveryError) return;
    const payload = pendingSave?.payload || buildPayload(confirmation);
    const validationError = validate(payload);
    if (validationError) {
      setFormError('');
      setFieldValidation(validationError);
      return;
    }
    setFieldValidation(null);
    let command = pendingSave;
    if (!command) {
      const attempted = logicalPayload(buildPayload());
      if (attemptedPayloadRef.current && attemptedPayloadRef.current !== attempted) {
        keyRef.current = newIdempotencyKey();
      }
      attemptedPayloadRef.current = attempted;
      const proposed = { version: 1, method, url, key: keyRef.current, payload, companyName: selectedCompany?.name || newCompany.name.trim() };
      try {
        command = retainManualSave(proposed);
        restoreCommand(command);
        // A different form submitted first. Require explicit recovery of its save.
        if (command.key !== proposed.key) return;
      } catch (error) {
        setFormError(error.message);
        return;
      }
    }
    const controller = new AbortController();
    requestRef.current = controller;
    const isCurrent = () => requestRef.current === controller && !controller.signal.aborted;
    setIsSubmitting(true);
    setFormError('');
    try {
      const data = await apiFetchJson(url, {
        method,
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': command.key,
        },
        body: JSON.stringify(command.payload),
      });
      if (!isCurrent()) return;
      if (!data || typeof data.id !== 'string' || !data.id || typeof data.title !== 'string') {
        throw new Error('The save response could not be confirmed. Retry previous save.');
      }
      clearManualSave(command);
      markSaved();
      setPendingSave(null);
      keyRef.current = newIdempotencyKey();
      attemptedPayloadRef.current = '';
      setDuplicateReview(null);
      onSuccess?.(data);
    } catch (error) {
      if (!isCurrent()) return;
      const rejected = error.status >= 400 && error.status < 500
        && error.status !== 408 && error.code !== 'idempotency_key_conflict';
      if (rejected) {
        try {
          clearManualSave(command);
          setPendingSave(null);
        } catch (storageError) {
          setFormError(storageError.message);
          return;
        }
        if (error.code === 'duplicate_candidates') {
          setDuplicateReview(error.detail);
          return;
        }
      }
      setFormError(error.message || 'Failed to save Job. Please try again.');
    } finally {
      if (isCurrent()) {
        requestRef.current = null;
        setIsSubmitting(false);
      }
    }
  };

  const chooseSuggestion = (company) => {
    clearCompanyRead();
    clearFieldValidation('company');
    setSelectedCompany(company);
    setCompanySearch(company.name);
  };
  const isCompanyListOpen = companySuggestions.length > 0 && !selectedCompany;

  return (
    <form ref={formRef} className="add-job-form glass-panel" onSubmit={(event) => {
      event.preventDefault();
      submit();
    }}>
      {(pendingSave || recoveryError) && (
        <div className="add-job-duplicate-review" aria-label="Unconfirmed save">
          <AlertCircle size={18} />
          <div>
            <strong>Confirm your previous save</strong>
            <p>{recoveryError || 'A save was submitted from this tab. Retry previous save to confirm its result before changing these fields.'}</p>
            {recoveryError && <button type="button" onClick={checkRecovery}>Check saved command</button>}
          </div>
        </div>
      )}
      <fieldset className="add-job-fields" disabled={isSubmitting || Boolean(pendingSave) || Boolean(recoveryError)}>
      <div className="add-job-form-section">
        <h3>Job details</h3>
        <div className="add-job-field">
          <label htmlFor="job-title" className="add-job-label">Job Title *</label>
          <input id="job-title" className="add-job-input" value={title}
            {...validationProps('title')}
            onChange={(event) => { setTitle(event.target.value); clearFieldValidation('title'); }} disabled={isSubmitting} />
          {validationFeedback('title')}
        </div>

        <fieldset className="add-job-company-mode">
          <legend className="add-job-label">Company *</legend>
          <label><input type="radio" name="company-mode" checked={companyMode === 'existing'}
            onChange={() => { clearCompanyRead(); clearFieldValidation('company'); setCompanyMode('existing'); setDuplicateReview(null); }} /> Existing Company</label>
          <label><input type="radio" name="company-mode" checked={companyMode === 'new'}
            onChange={() => { clearCompanyRead(); clearFieldValidation('company'); setCompanyMode('new'); setDuplicateReview(null); }} /> New Company</label>
        </fieldset>

        {companyMode === 'existing' ? (
          <div className="add-job-field add-job-company-search">
            <label htmlFor="company-search-input" className="add-job-label">Search Company</label>
            <div className="add-job-company-input-wrapper">
              <Search size={16} className="add-job-company-search-icon" />
              <input ref={companyInputRef} id="company-search-input" className="add-job-input add-job-company-input"
                role="combobox" aria-autocomplete="list" aria-expanded={isCompanyListOpen}
                aria-controls={companySuggestionsId}
                aria-invalid={fieldValidation?.field === 'company' ? true : undefined}
                aria-describedby={[
                  fieldValidation?.field === 'company' ? fieldValidationId : null,
                  companySearchError ? companySearchErrorId : isCompanySearchEmpty ? companySearchResultsId : null,
                ].filter(Boolean).join(' ') || undefined}
                aria-activedescendant={isCompanyListOpen && activeSuggestion >= 0
                  ? `${companySuggestionsId}-option-${activeSuggestion}` : undefined}
                value={companySearch} disabled={isSubmitting}
                onChange={(event) => { clearCompanyRead(); clearFieldValidation('company'); setCompanySearch(event.target.value); setSelectedCompany(null); }}
                onKeyDown={(event) => {
                  if (isComposingKeyEvent(event) || !companySuggestions.length) return;
                  if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    setActiveSuggestion((value) => (value + 1) % companySuggestions.length);
                  } else if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    setActiveSuggestion((value) => (value <= 0 ? companySuggestions.length - 1 : value - 1));
                  } else if (event.key === 'Enter' && activeSuggestion >= 0) {
                    event.preventDefault();
                    chooseSuggestion(companySuggestions[activeSuggestion]);
                  }
                }} />
              {isSearchingCompany && <Loader size={16} className="add-job-spinner" aria-hidden="true" />}
            </div>
            {validationFeedback('company')}
            {isSearchingCompany && <p className="add-job-field-note" role="status">
              {companySearchError ? 'Retrying company search…' : 'Searching companies…'}
            </p>}
            {companySearchError && (
              <div id={companySearchErrorId} className="add-job-field-error" role="alert" aria-label="Company search read error">
                <span>{companySearchError.message}</span>
                <RequestDiagnostic key={companySearchError.requestId} requestId={companySearchError.requestId} />
                <button type="button" className="add-job-field-retry add-job-company-retry"
                  aria-disabled={isSearchingCompany} aria-busy={isSearchingCompany} onClick={retryCompanySearch}>
                  Retry company search
                </button>
              </div>
            )}
            {isCompanySearchEmpty && (
              <p id={companySearchResultsId} className="add-job-field-note" role="status" aria-label="Company search results">
                No company suggestions found for “{companyRead.query}”. Try another name or choose New Company.
              </p>
            )}
            <ul id={companySuggestionsId} className="add-job-suggestions" role="listbox"
              aria-label="Company suggestions" hidden={!isCompanyListOpen}>
              {companySuggestions.map((company, index) => (
                <li id={`${companySuggestionsId}-option-${index}`} key={company.id}
                  className="add-job-suggestion-item" role="option"
                  aria-selected={activeSuggestion === index}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveSuggestion(index)}
                  onClick={() => chooseSuggestion(company)}>
                  <span className="add-job-suggestion-name">{company.name}</span>
                  <span className="add-job-suggestion-industry">
                    {company.location || 'Location unavailable'}
                  </span>
                </li>
              ))}
            </ul>
            {selectedCompany && <p className="add-job-selected-company">Selected: {selectedCompany.name}</p>}
          </div>
        ) : (
          <div className="add-job-new-company-grid">
            <div className="add-job-field"><label htmlFor="new-company-name" className="add-job-label">Company Name *</label>
              <input id="new-company-name" className="add-job-input" value={newCompany.name}
                {...validationProps('company')}
                onChange={(event) => { setNewCompany({ ...newCompany, name: event.target.value }); clearFieldValidation('company'); }} />
              {validationFeedback('company')}</div>
            <div className="add-job-field"><label htmlFor="new-company-website" className="add-job-label">Website</label>
              <input id="new-company-website" className="add-job-input" value={newCompany.website}
                placeholder="example.com" onChange={(event) => setNewCompany({ ...newCompany, website: event.target.value })} /></div>
            <div className="add-job-field"><label htmlFor="new-company-location" className="add-job-label">Company Location</label>
              <input id="new-company-location" className="add-job-input" value={newCompany.location}
                onChange={(event) => setNewCompany({ ...newCompany, location: event.target.value })} /></div>
          </div>
        )}

        <div className="add-job-field">
          <label htmlFor="job-description" className="add-job-label">Description</label>
          <p className="add-job-field-note">Optional for saving · Required for AI enrichment</p>
          <textarea id="job-description" className="add-job-textarea" rows={7}
            value={description} onChange={(event) => setDescription(event.target.value)} />
        </div>
      </div>

      <details ref={optionalDetailsRef} className="add-job-optional-details">
        <summary>Optional job details</summary>
        <div className="add-job-row">
          <div className="add-job-field"><label htmlFor="salary-min" className="add-job-label">Salary Min</label>
            <input id="salary-min" type="number" min="0" className="add-job-input" value={details.salaryMin}
              {...validationProps('salary')}
              onChange={(event) => { setDetails({ ...details, salaryMin: event.target.value }); clearFieldValidation('salary'); }} /></div>
          <div className="add-job-field"><label htmlFor="salary-max" className="add-job-label">Salary Max</label>
            <input id="salary-max" type="number" min="0" className="add-job-input" value={details.salaryMax}
              {...validationProps('salary')}
              onChange={(event) => { setDetails({ ...details, salaryMax: event.target.value }); clearFieldValidation('salary'); }} /></div>
          <div className="add-job-field"><label htmlFor="salary-currency" className="add-job-label">Currency</label>
            <select id="salary-currency" className="add-job-select" value={details.salaryCurrency}
              onChange={(event) => setDetails({ ...details, salaryCurrency: event.target.value })}>
              {SALARY_CURRENCIES.map((currency) => <option key={currency} value={currency}>{currency}</option>)}
            </select></div>
        </div>
        {validationFeedback('salary')}
        <div className="add-job-row">
          <div className="add-job-field"><label htmlFor="job-location" className="add-job-label">Job Location</label>
            <input id="job-location" className="add-job-input" value={details.location}
              onChange={(event) => setDetails({ ...details, location: event.target.value })} /></div>
          <div className="add-job-field"><label htmlFor="posted-date" className="add-job-label">Posted Date</label>
            <input id="posted-date" type="date" className="add-job-input" value={details.postedDate}
              onChange={(event) => setDetails({ ...details, postedDate: event.target.value })} /></div>
        </div>
        <div className="add-job-field">
          <label htmlFor="employment-types" className="add-job-label">Employment Types</label>
          {isLoadingEmploymentTypes && (
            <p className="add-job-field-note" role="status">Loading employment types…</p>
          )}
          <select id="employment-types" className="add-job-select add-job-multi-select" multiple
            aria-label="Employment Types" aria-busy={isLoadingEmploymentTypes}
            aria-describedby={employmentTypesError ? employmentTypesErrorId : isEmploymentTypesEmpty ? employmentTypesResultsId : undefined}
            value={details.employmentTypeCodes}
            onChange={(event) => setDetails({ ...details, employmentTypeCodes: Array.from(event.target.selectedOptions, (option) => option.value) })}>
            {employmentTypeOptions.map((option) => <option key={option.code} value={option.code}>{option.label}</option>)}
          </select>
          {isEmploymentTypesEmpty && (
            <p id={employmentTypesResultsId} className="add-job-field-note" role="status" aria-label="Employment types options">
              No employment type options are currently available. Existing selections are retained.
            </p>
          )}
          {employmentTypesError && (
            <div id={employmentTypesErrorId} className="add-job-field-error" role="alert" aria-label="Employment types read error">
              <span>{employmentTypesError.message}</span>
              <RequestDiagnostic key={employmentTypesError.requestId} requestId={employmentTypesError.requestId} />
              <button type="button" className="add-job-field-retry"
                onClick={retryEmploymentTypes} disabled={isLoadingEmploymentTypes}>
                Retry employment types
              </button>
            </div>
          )}
        </div>
        <div className="add-job-row">
          <div className="add-job-field"><label htmlFor="exp-min" className="add-job-label">Exp. Min (years)</label>
            <input id="exp-min" type="number" min="0" className="add-job-input" value={details.experienceMin}
              {...validationProps('experience')}
              onChange={(event) => { setDetails({ ...details, experienceMin: event.target.value }); clearFieldValidation('experience'); }} /></div>
          <div className="add-job-field"><label htmlFor="exp-max" className="add-job-label">Exp. Max (years)</label>
            <input id="exp-max" type="number" min="0" className="add-job-input" value={details.experienceMax}
              {...validationProps('experience')}
              onChange={(event) => { setDetails({ ...details, experienceMax: event.target.value }); clearFieldValidation('experience'); }} /></div>
        </div>
        {validationFeedback('experience')}
      </details>
      </fieldset>

      {duplicateReview && (
        <div className="add-job-duplicate-review" role="alert">
          <AlertCircle size={18} />
          <div>
            <strong>Possible duplicate found</strong>
            <p>Review the matching Company or Job before deliberately creating another record.</p>
            {(duplicateReview.company_candidates || []).map((item) => <p key={item.id}>Company: {item.name}</p>)}
            {(duplicateReview.job_candidates || []).map((item) => <p key={item.id}>Job: {item.title}</p>)}
            <button type="button" onClick={() => submit(duplicateReview.confirmation)} disabled={isSubmitting || Boolean(pendingSave) || Boolean(recoveryError)}>
              Add anyway
            </button>
          </div>
        </div>
      )}
      {formError && <p className="add-job-field-error" role="alert">{formError}</p>}
      <div className="add-job-form-actions">
        {onCancel && <button type="button" className="add-job-add-company-cancel" onClick={() => {
          if (confirmExit()) onCancel();
        }}>Cancel</button>}
        <button type="submit" className="add-job-submit-button" disabled={isSubmitting || Boolean(recoveryError)}>
          {isSubmitting ? <><Loader size={16} className="add-job-spinner" /> Saving…</> : pendingSave ? 'Retry previous save' : submitLabel}
        </button>
      </div>
    </form>
  );
}
