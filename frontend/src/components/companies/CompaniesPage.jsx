import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import PaginationControl from '../PaginationControl';
import CompanyDetailModal from './CompanyDetailModal';
import CompanySummaryCard from './CompanySummaryCard';
import useCompanyEnrichmentRun, { getRunOutcomeTone, getRunStatusLabel, hasCompanyAIDescription } from './useCompanyEnrichmentRun';
import { API_BASE_URL, apiPath } from '../../api/base';
import { apiFetchJson } from '../../api/client';
import './CompaniesPage.css';

const PAGE_SIZE = 25;
const STATUS_LABELS = { pending: 'Needs AI', ready: 'AI Ready', all: 'All' };

function listScopeLabel({ query, status, page }) {
  return `${STATUS_LABELS[status]} · ${query ? `Name contains “${query}”` : 'All company names'} · Page ${page}`;
}

function CompaniesPage() {
  const [listSnapshot, setListSnapshot] = useState(null);
  const [searchInput, setSearchInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('pending');
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedCompanyId, setSelectedCompanyId] = useState(null);
  const mountedRef = useRef(true);
  const listControllerRef = useRef(null);
  const searchRef = useRef(null);
  const headingRef = useRef(null);

  const loadCompanies = useCallback(async ({
    query = appliedQuery,
    status = statusFilter,
    pageNumber = page,
  } = {}) => {
    listControllerRef.current?.abort();
    const controller = new AbortController();
    listControllerRef.current = controller;
    const isCurrent = () => mountedRef.current && !controller.signal.aborted
      && listControllerRef.current === controller;
    setIsLoading(true);
    setError(null);

    try {
      const params = new URLSearchParams();
      params.append('status', status);
      params.append('page', String(pageNumber));
      params.append('page_size', String(PAGE_SIZE));
      if (query) {
        params.append('q', query);
      }

      const payload = await apiFetchJson(apiPath('/companies?' + params.toString()), {
        signal: controller.signal,
      });
      if (!isCurrent()) {
        return;
      }

      const nextTotalPages = Number(payload.total_pages || 0);
      const resolvedPage = nextTotalPages > 0 ? nextTotalPages : 1;

      if (pageNumber > resolvedPage) {
        setPage(resolvedPage);
        return;
      }

      setListSnapshot({ items: payload.items || [], totalPages: nextTotalPages,
        query, status, page: pageNumber });
      setError(null);
    } catch (loadError) {
      if (!isCurrent()) {
        return;
      }

      setError(loadError.message);
    } finally {
      if (isCurrent()) {
        setIsLoading(false);
        listControllerRef.current = null;
      }
    }
  }, [appliedQuery, page, statusFilter]);

  const {
    currentRun,
    actionError,
    runReadError,
    itemsReadError,
    isRefreshingRun,
    refreshRunStatus,
    actionMessage,
    isCreatingRun,
    hasActiveRun,
    hasQueuedRun,
    hasTerminalRun,
    progress,
    progressValue,
    remainingCount,
    batchButtonLabel,
    terminalMessage,
    webSearchEnabled,
    setWebSearchEnabled,
    webSearchCapability,
    runMode,
    setRunMode,
    requestedLimit,
    setRequestedLimit,
    createRun,
    retryFailed,
    getCompanyRunState,
  } = useCompanyEnrichmentRun({
    apiUrl: API_BASE_URL,
    appliedQuery,
    statusFilter,
    page,
    loadCompanies,
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      listControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    loadCompanies();
    return () => listControllerRef.current?.abort();
  }, [loadCompanies]);

  const companies = listSnapshot?.items || [];
  const requestedScope = { query: appliedQuery, status: statusFilter, page };
  const snapshotMatchesRequest = Boolean(listSnapshot && listSnapshot.query === appliedQuery
    && listSnapshot.status === statusFilter && listSnapshot.page === page);
  const selectedCompany = companies.find((company) => company.id === selectedCompanyId) || null;

  useEffect(() => {
    if (selectedCompanyId && !selectedCompany && !isLoading) {
      setSelectedCompanyId(null);
    }
  }, [isLoading, selectedCompany, selectedCompanyId]);

  const handleSearchSubmit = async (event) => {
    event.preventDefault();
    if (page === 1 && searchInput.trim() === appliedQuery) {
      await loadCompanies();
      return;
    }
    setPage(1);
    setAppliedQuery(searchInput.trim());
  };

  const handleStatusChange = async (event) => {
    setPage(1);
    setStatusFilter(event.target.value);
  };

  const handleCreateRun = async () => {
    await createRun();
  };

  const pageReadyCount = companies.filter((company) => hasCompanyAIDescription(company)).length;
  const selectedCompanyState = selectedCompany ? getCompanyRunState(selectedCompany) : null;

  return (
    <div className="companies-page">
      <section className="companies-hero glass-panel">
        <div className="companies-hero-copy">
          <p className="companies-eyebrow">Company Intelligence</p>
          <h2 ref={headingRef} tabIndex={-1}>Companies</h2>
          <p className="companies-subtitle">
            Find companies, review their descriptions, and generate missing company information.
          </p>

          <div className="companies-hero-stats">
            <div>
              <span>Visible results</span>
              <strong>{listSnapshot ? companies.length : '—'}</strong>
            </div>
            <div>
              <span>Descriptions ready on page</span>
              <strong>{listSnapshot ? pageReadyCount : '—'}</strong>
            </div>
          </div>

          {currentRun && hasActiveRun && (
            <div className="companies-progress">
              <div className="companies-progress-header">
                <span>Global backlog run</span>
                <strong>{hasQueuedRun ? 'Queued' : `${progressValue}%`}</strong>
              </div>
              <p className="companies-progress-mode">
                {currentRun.web_search_enabled
                  ? 'Web Search enabled'
                  : 'Web Search disabled'}
              </p>
              <p className="companies-progress-summary">
                {hasQueuedRun
                  ? 'Queued for execution'
                  : `Generating descriptions: ${progress.processed} / ${progress.total}`}
              </p>
              <div
                className="companies-progress-track"
                role="progressbar"
                aria-label="Company description progress"
                aria-valuemin="0"
                aria-valuemax="100"
                aria-valuenow={progressValue}
              >
                <div
                  className={`companies-progress-fill ${hasActiveRun ? 'live' : ''}`}
                  style={{ width: `${progressValue}%` }}
                />
              </div>
              <div className="companies-progress-meta">
                {!hasQueuedRun && <span>{`Success: ${currentRun.completed_items}`}</span>}
                {!hasQueuedRun && <span>{`Failed: ${currentRun.failed_items}`}</span>}
                <span>{`Remaining: ${remainingCount}`}</span>
              </div>
              {hasQueuedRun && !currentRun.current_company_name && (
                <p className="companies-progress-current">
                  Waiting for worker pickup...
                </p>
              )}
              {!hasQueuedRun && currentRun.current_company_name && (
                <p className="companies-progress-current">
                  {`Current company: ${currentRun.current_company_name}`}
                </p>
              )}
            </div>
          )}
          {currentRun && !hasActiveRun && (
            <div className={`companies-progress companies-run-outcome ${getRunOutcomeTone(currentRun.status)}`} role="status" aria-label="Latest Company run">
              <div className="companies-progress-header">
                <span>Latest run</span>
                <strong>{getRunStatusLabel(currentRun.status)}</strong>
              </div>
              <p className="companies-progress-summary">
                {terminalMessage}
              </p>
              <p className="companies-progress-mode">
                {currentRun.mode === 'regenerate_existing' ? 'Regenerate existing' : 'Generate missing'}
                {currentRun.web_search_enabled ? ' · Web Search enabled' : ' · Web Search disabled'}
              </p>
            </div>
          )}
        </div>

        <div className="companies-hero-actions">
          <form className="companies-search" onSubmit={handleSearchSubmit}>
            <label htmlFor="company-search" className="companies-search-label">
              Search companies
            </label>
            <div className="companies-filter-row">
              <input
                ref={searchRef}
                id="company-search"
                aria-label="Search companies"
                className="companies-search-input"
                type="text"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Search company names..."
                disabled={hasActiveRun || isCreatingRun}
              />
              <div className="companies-status-filter">
                <label htmlFor="company-status-filter">Status</label>
                <select
                  id="company-status-filter"
                  aria-label="Status"
                  value={statusFilter}
                  onChange={handleStatusChange}
                  disabled={hasActiveRun || isCreatingRun}
                >
                  {Object.entries(STATUS_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </div>
              <button className="companies-search-button" type="submit" disabled={hasActiveRun || isCreatingRun}>
                Search
              </button>
            </div>
          </form>

          <div className="companies-batch-group">
            <p className="companies-batch-hint">
              {runMode === 'regenerate_existing'
                ? 'Targets Companies with existing descriptions, oldest generated first.'
                : 'Targets Companies without AI descriptions, oldest created first.'}
            </p>
            <label className="companies-web-search-option" htmlFor="company-enrichment-mode">
              <span>Mode</span>
              <select
                id="company-enrichment-mode"
                value={runMode}
                onChange={(event) => setRunMode(event.target.value)}
                disabled={isLoading || isCreatingRun || hasActiveRun}
              >
                <option value="generate_missing">Generate missing</option>
                <option value="regenerate_existing">Regenerate existing</option>
              </select>
            </label>
            <label className="companies-web-search-option" htmlFor="company-enrichment-limit">
              <span>Run size</span>
              <input
                id="company-enrichment-limit"
                className="companies-run-size-input"
                type="number"
                min="1"
                step="1"
                value={requestedLimit}
                onChange={(event) => setRequestedLimit(event.target.value)}
                disabled={isLoading || isCreatingRun || hasActiveRun}
                aria-describedby="company-enrichment-limit-help"
              />
            </label>
            <p id="company-enrichment-limit-help" className="companies-run-size-help">
              50 is a safe default, not a maximum. The run processes up to the
              currently eligible Companies.
            </p>
            <label className="companies-web-search-option">
              <input
                type="checkbox"
                checked={webSearchEnabled}
                onChange={(event) => setWebSearchEnabled(event.target.checked)}
                disabled={
                  isLoading
                  || isCreatingRun
                  || hasActiveRun
                  || !webSearchCapability.available
                }
                aria-describedby="company-web-search-help"
              />
              <span>Use Web Search for this run</span>
            </label>
            <p
              id="company-web-search-help"
              className={
                webSearchCapability.available
                  ? 'companies-web-search-help'
                  : 'companies-web-search-help unavailable'
              }
            >
              {webSearchCapability.available
                ? 'Uses the configured Company profile to verify public company information.'
                : webSearchCapability.reason}
            </p>
            <button
              type="button"
              className="companies-batch-button"
              onClick={handleCreateRun}
              disabled={isLoading || isCreatingRun || hasActiveRun}
            >
              <Sparkles size={16} />
              <span>{batchButtonLabel}</span>
            </button>
            {hasTerminalRun && Number(currentRun?.failed_items || 0) > 0 && (
              <button
                type="button"
                className="companies-batch-button"
                onClick={retryFailed}
                disabled={isCreatingRun || hasActiveRun}
              >
                Retry failed items
              </button>
            )}
          </div>
        </div>
      </section>

      {error && (
        <div className="companies-error companies-list-error glass-panel" role="alert" aria-label="Company list read error">
          <p>{error}</p>
          <p>{listSnapshot ? 'Showing the last loaded Company results below.' : 'The Company list is unavailable.'}</p>
        </div>
      )}
      {actionError && <div className="companies-error glass-panel" role="alert">{actionError}</div>}
      {(runReadError || itemsReadError) && (
        <div className="companies-error glass-panel" role="alert">
          {runReadError && <p>Could not read run status: {runReadError}. {currentRun ? 'Showing the last known run status.' : 'The latest run status is unavailable.'}</p>}
          {itemsReadError && <p>Could not read item results: {itemsReadError}. Previously loaded item results are retained.</p>}
        </div>
      )}
      <div className="companies-run-refresh">
        <button type="button" onClick={() => loadCompanies()} disabled={isLoading}>
          {isLoading ? 'Refreshing companies...' : error ? 'Retry company list' : 'Refresh companies'}
        </button>
        <button type="button" onClick={refreshRunStatus} disabled={isRefreshingRun || isCreatingRun}>
          {isRefreshingRun ? 'Refreshing run status...' : 'Refresh run status'}
        </button>
      </div>
      {actionMessage && !hasTerminalRun && <div className="companies-status glass-panel" role="status">{actionMessage}</div>}

      <section className="companies-results" aria-label="Company results" aria-busy={isLoading}>
        {listSnapshot && <p className="companies-result-scope">Showing: {listScopeLabel(listSnapshot)}</p>}
        {listSnapshot && !snapshotMatchesRequest && (
          <p className="companies-result-scope">Requested: {listScopeLabel(requestedScope)}. Refresh to load these results.</p>
        )}
        {isLoading && <p role="status">{listSnapshot ? 'Refreshing companies. Last loaded results remain available.' : 'Loading companies...'}</p>}
        {listSnapshot && companies.length === 0 && !isLoading && (
          <div className="companies-empty glass-panel">
            <p>{snapshotMatchesRequest && !error ? 'No companies matched the current query.' : 'The last loaded search had no matching companies.'}</p>
          </div>
        )}
        {companies.length > 0 && <>
          <div className="companies-grid">
            {companies.map((company) => {
              const companyRunState = getCompanyRunState(company);

              return (
                <CompanySummaryCard
                  key={company.id}
                  company={company}
                  status={companyRunState.status}
                  statusLabel={companyRunState.statusLabel}
                  onClick={() => setSelectedCompanyId(company.id)}
                />
              );
            })}
          </div>

          <PaginationControl
            page={listSnapshot.page}
            totalPages={Math.max(listSnapshot.totalPages, 1)}
            totalItems={companies.length}
            isLoading={isLoading || !snapshotMatchesRequest}
            onPageChange={setPage}
            summaryText={`Page ${listSnapshot.page} of ${Math.max(listSnapshot.totalPages, 1)}`}
            hideWhenSinglePage
          />
        </>}
      </section>

      {selectedCompany && selectedCompanyState && (
        <CompanyDetailModal
          company={selectedCompany}
          statusLabel={selectedCompanyState.statusLabel}
          statusClassName={selectedCompanyState.status}
          descriptionText={selectedCompanyState.descriptionText}
          failureMessage={selectedCompanyState.failureMessage}
          listReadError={error}
          isRefreshingList={isLoading}
          onRetryList={() => loadCompanies()}
          onClose={() => setSelectedCompanyId(null)}
          onRestoreFocus={() => {
            const target = searchRef.current;
            if (target && !target.disabled) target.focus();
            else headingRef.current?.focus();
          }}
        />
      )}
    </div>
  );
}

export default CompaniesPage;
