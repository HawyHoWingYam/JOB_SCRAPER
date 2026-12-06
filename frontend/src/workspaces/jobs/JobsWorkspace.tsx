import * as React from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import {
  AlertCircle,
  Download,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { Badge, Button, Input, NativeSelect, TechnicalDetails } from '@/components/ui';
import type { JobsRouteSearch } from '@/router';
import { JobDetailPane } from './JobDetailPane';
import { JobIntakeSheet } from './JobIntakeSheet';
import { JobsFacetRail } from './JobsFacetRail';
import { JobsVirtualList } from './JobsVirtualList';
import {
  DEFAULT_JOBS_FILTERS,
  RETRIEVAL_MODE_OPTIONS,
  buildIndustryOptions,
  countActiveFacetFilters,
  extractRequestError,
  filtersFromRouteSearch,
  formatSourceLabel,
  hasActiveFilters,
  mergeSkillOptions,
  readRecentSearches,
  readSavedSearches,
  recordRecentSearch,
  resolveIndustryFilterLabel,
  routeSearchFromFilters,
  writeSavedSearches,
} from './jobsModel';
import {
  exportJobsCsv,
  useCompanyIndustriesQuery,
  useJobFiltersMetaQuery,
  useJobsSearchQuery,
  useSkillTreeQuery,
} from './useJobsSearch';
import type {
  JobDetailRecord,
  JobListItem,
  JobsFilterState,
  RecentSearchEntry,
  RequestErrorInfo,
  RetrievalMode,
  SavedSearchEntry,
} from './types';

const PAGE_SIZE = 25;
const SEARCH_DEBOUNCE_MS = 220;

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  if (target.closest('[role="combobox"], [role="dialog"]')) return true;
  return false;
}

function getRouteFilterSignature(search: JobsRouteSearch): string {
  return JSON.stringify({
    q: search.q ?? '',
    retrieval_mode: search.retrieval_mode ?? 'hybrid',
    source_site: search.source_site ?? '',
    country: search.country ?? '',
    skill_ids: search.skill_ids ?? '',
    company_id: search.company_id ?? '',
    company_name: search.company_name ?? '',
    industry: search.industry ?? '',
    sub_industry: search.sub_industry ?? '',
    direct_only: Boolean(search.direct_only),
    fold_duplicates: search.fold_duplicates !== false,
    currency: search.currency ?? '',
    min_salary: search.min_salary ?? null,
    max_salary: search.max_salary ?? null,
    category: search.category ?? '',
  });
}

interface ActiveChip {
  key: string;
  label: string;
  onRemove: () => void;
}

export function JobsWorkspace() {
  const routeSearch = useSearch({ strict: false }) as JobsRouteSearch;
  const navigate = useNavigate();

  const initialFilters = React.useMemo(
    () => filtersFromRouteSearch(routeSearch),
    // Initialize once from current route search; external route changes sync below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const [draftFilters, setDraftFilters] =
    React.useState<JobsFilterState>(initialFilters);
  const [appliedFilters, setAppliedFilters] =
    React.useState<JobsFilterState>(initialFilters);
  const draftFiltersRef = React.useRef<JobsFilterState>(initialFilters);
  const [page, setPage] = React.useState(1);
  const [railOpen, setRailOpen] = React.useState(true);
  const [selectedJobId, setSelectedJobId] = React.useState<string | null>(
    routeSearch.job_id ?? null,
  );
  const [pinnedJobId, setPinnedJobId] = React.useState<string | null>(
    routeSearch.job_id ?? null,
  );
  const [editingJob, setEditingJob] = React.useState<JobDetailRecord | null>(
    null,
  );
  const [savedSearches, setSavedSearches] = React.useState<SavedSearchEntry[]>(
    () => readSavedSearches(),
  );
  const [recentSearches, setRecentSearches] = React.useState<
    RecentSearchEntry[]
  >(() => readRecentSearches());
  const [isExporting, setIsExporting] = React.useState(false);
  const [exportError, setExportError] = React.useState<RequestErrorInfo | null>(
    null,
  );

  const debounceTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const lastRouteSignatureRef = React.useRef<string>(
    getRouteFilterSignature(routeSearch),
  );

  const drawerMode: 'add' | 'edit' = editingJob ? 'edit' : 'add';
  const isDrawerOpen =
    routeSearch.drawer === 'add' ||
    routeSearch.intake === '1' ||
    Boolean(editingJob);

  const syncRouteSearch = React.useCallback(
    (
      nextFilters: JobsFilterState,
      extras?: { drawer?: 'add' | 'edit'; intake?: string; job_id?: string },
      { replace = true }: { replace?: boolean } = {},
    ) => {
      const nextRouteSearch = routeSearchFromFilters(nextFilters, extras);
      const nextSignature = getRouteFilterSignature(nextRouteSearch);
      const extrasChanged =
        (extras?.drawer ?? undefined) !== routeSearch.drawer ||
        (extras?.intake ?? undefined) !== routeSearch.intake ||
        (extras?.job_id ?? undefined) !== routeSearch.job_id;
      if (nextSignature === lastRouteSignatureRef.current && !extrasChanged) {
        return;
      }
      lastRouteSignatureRef.current = nextSignature;
      void navigate({
        to: '/jobs',
        search: nextRouteSearch,
        replace,
        resetScroll: false,
      });
    },
    [navigate, routeSearch.drawer, routeSearch.intake, routeSearch.job_id],
  );

  const commitFilters = React.useCallback(
    (nextFilters: JobsFilterState) => {
      setAppliedFilters(nextFilters);
      setPage(1);
      setPinnedJobId(null);
      if (hasActiveFilters(nextFilters)) {
        setRecentSearches(recordRecentSearch(nextFilters));
      }
      syncRouteSearch(
        nextFilters,
        {
          drawer: routeSearch.drawer,
          intake: routeSearch.intake,
        },
        { replace: false },
      );
    },
    [routeSearch.drawer, routeSearch.intake, syncRouteSearch],
  );

  const updateImmediate = React.useCallback(
    (patch: Partial<JobsFilterState>) => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      const next = { ...draftFiltersRef.current, ...patch };
      draftFiltersRef.current = next;
      setDraftFilters(next);
      commitFilters(next);
    },
    [commitFilters],
  );

  const updateDebounced = React.useCallback(
    (patch: Partial<JobsFilterState>) => {
      const next = { ...draftFiltersRef.current, ...patch };
      draftFiltersRef.current = next;
      setDraftFilters(next);
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        commitFilters(draftFiltersRef.current);
      }, SEARCH_DEBOUNCE_MS);
    },
    [commitFilters],
  );

  const flushSearchNow = React.useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    commitFilters(draftFiltersRef.current);
  }, [commitFilters]);

  const handleResetFilters = React.useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const next: JobsFilterState = {
      ...DEFAULT_JOBS_FILTERS,
      retrievalMode: draftFiltersRef.current.retrievalMode,
    };
    draftFiltersRef.current = next;
    setDraftFilters(next);
    commitFilters(next);
  }, [commitFilters]);

  React.useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  // Sync external URL navigation (e.g., from Overview or Companies workspace links)
  const incomingSignature = getRouteFilterSignature(routeSearch);
  React.useEffect(() => {
    if (incomingSignature === lastRouteSignatureRef.current) return;
    lastRouteSignatureRef.current = incomingSignature;
    const synced = filtersFromRouteSearch(routeSearch);
    draftFiltersRef.current = synced;
    setDraftFilters(synced);
    setAppliedFilters(synced);
    setPage(1);
    if (routeSearch.job_id) {
      setSelectedJobId(routeSearch.job_id);
      setPinnedJobId(routeSearch.job_id);
    }
  }, [incomingSignature, routeSearch]);

  // Sync direct /jobs?job_id=<new> navigation even when filter params are unchanged
  React.useEffect(() => {
    if (!routeSearch.job_id) return;
    setSelectedJobId(routeSearch.job_id);
    setPinnedJobId(routeSearch.job_id);
  }, [routeSearch.job_id]);

  const searchQuery = useJobsSearchQuery(appliedFilters, page, PAGE_SIZE);
  const filterMetaQuery = useJobFiltersMetaQuery();
  const skillTreeQuery = useSkillTreeQuery();
  const companyIndustriesQuery = useCompanyIndustriesQuery();
  const industryCatalog = companyIndustriesQuery.data;

  const searchData = searchQuery.data?.data ?? null;
  const searchRequestId = searchQuery.data?.requestId ?? null;
  const jobs = React.useMemo(() => searchData?.jobs ?? [], [searchData?.jobs]);
  const total = searchData?.total ?? 0;
  const totalPages = searchData?.total_pages ?? 1;
  const facets = searchData?.facets ?? null;

  const industryOptions = React.useMemo(
    () => buildIndustryOptions(industryCatalog, facets, filterMetaQuery.data),
    [facets, filterMetaQuery.data, industryCatalog],
  );
  const skillOptions = React.useMemo(
    () =>
      mergeSkillOptions(
        skillTreeQuery.data ?? [],
        facets?.skills,
        filterMetaQuery.data?.skills,
      ),
    [facets?.skills, filterMetaQuery.data?.skills, skillTreeQuery.data],
  );

  // Keep a valid job selected in the Master-Detail preview pane
  const effectiveSelectedJobId = React.useMemo(() => {
    if (pinnedJobId) return pinnedJobId;
    if (selectedJobId && jobs.some((job) => job.id === selectedJobId)) {
      return selectedJobId;
    }
    return jobs[0]?.id ?? null;
  }, [jobs, pinnedJobId, selectedJobId]);

  const selectedSummary = React.useMemo<JobListItem | null>(
    () => jobs.find((job) => job.id === effectiveSelectedJobId) ?? null,
    [effectiveSelectedJobId, jobs],
  );

  // J / K keyboard stepping across job rows
  React.useEffect(() => {
    if (isDrawerOpen || jobs.length === 0) return undefined;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        isTypingTarget(event.target)
      ) {
        return;
      }

      const key = event.key.toLowerCase();
      if (key !== 'j' && key !== 'k') return;

      event.preventDefault();
      const currentIndex = jobs.findIndex(
        (job) => job.id === effectiveSelectedJobId,
      );
      if (key === 'j') {
        const nextIndex =
          currentIndex < 0 ? 0 : Math.min(jobs.length - 1, currentIndex + 1);
        const nextJob = jobs[nextIndex];
        if (nextJob) {
          setPinnedJobId(null);
          setSelectedJobId(nextJob.id);
        }
      } else {
        const prevIndex =
          currentIndex <= 0 ? 0 : Math.max(0, currentIndex - 1);
        const prevJob = jobs[prevIndex];
        if (prevJob) {
          setPinnedJobId(null);
          setSelectedJobId(prevJob.id);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [effectiveSelectedJobId, isDrawerOpen, jobs]);

  const handleSelectJob = React.useCallback((job: JobListItem) => {
    setPinnedJobId(null);
    setSelectedJobId(job.id);
  }, []);

  const handleSelectJobById = React.useCallback((jobId: string) => {
    setSelectedJobId(jobId);
    setPinnedJobId(jobId);
  }, []);

  const handleToggleSkillFilter = React.useCallback(
    (skillId: string) => {
      const exists = draftFilters.skillIds.some(
        (item) => item.toLowerCase() === skillId.toLowerCase(),
      );
      const nextSkills = exists
        ? draftFilters.skillIds.filter(
            (item) => item.toLowerCase() !== skillId.toLowerCase(),
          )
        : [...draftFilters.skillIds, skillId];
      updateImmediate({ skillIds: nextSkills });
    },
    [draftFilters.skillIds, updateImmediate],
  );

  const handleFilterByCompany = React.useCallback(
    (companyId: string, companyName: string) => {
      updateImmediate({ companyId, companyName });
    },
    [updateImmediate],
  );

  const handleNavigateToCompany = React.useCallback(
    (companyName: string, companyId?: string | null) => {
      void navigate({
        to: '/companies',
        search: {
          q: companyName,
          ...(companyId ? { company_id: companyId } : {}),
        },
        resetScroll: false,
      });
    },
    [navigate],
  );

  const handleOpenAddDrawer = () => {
    setEditingJob(null);
    syncRouteSearch(appliedFilters, { drawer: 'add' });
  };

  const handleOpenEditDrawer = (job: JobDetailRecord) => {
    setEditingJob(job);
  };

  const handleDrawerOpenChange = (open: boolean) => {
    if (!open) {
      setEditingJob(null);
      if (routeSearch.drawer || routeSearch.intake) {
        syncRouteSearch(appliedFilters);
      }
    } else {
      syncRouteSearch(appliedFilters, { drawer: 'add' });
    }
  };

  const handleManualJobSaved = (savedJob: JobDetailRecord) => {
    setEditingJob(null);
    if (savedJob?.id) {
      setSelectedJobId(savedJob.id);
      setPinnedJobId(savedJob.id);
    }
  };

  const handleSaveSearch = (name: string) => {
    const entry: SavedSearchEntry = {
      id: `saved-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      name,
      filters: { ...draftFilters },
      createdAt: new Date().toISOString(),
    };
    setSavedSearches((prev) => writeSavedSearches([entry, ...prev]));
  };

  const handleDeleteSavedSearch = (id: string) => {
    setSavedSearches((prev) =>
      writeSavedSearches(prev.filter((item) => item.id !== id)),
    );
  };

  const handleExecuteSavedSearch = (savedFilters: JobsFilterState) => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const next = { ...DEFAULT_JOBS_FILTERS, ...savedFilters };
    draftFiltersRef.current = next;
    setDraftFilters(next);
    commitFilters(next);
  };

  const handleExportCsv = async () => {
    setIsExporting(true);
    setExportError(null);
    try {
      await exportJobsCsv(appliedFilters);
    } catch (error) {
      setExportError(extractRequestError(error, 'Failed to export CSV.'));
    } finally {
      setIsExporting(false);
    }
  };

  const activeFacetCount = countActiveFacetFilters(draftFilters);
  const searchError = searchQuery.error
    ? extractRequestError(searchQuery.error, 'Could not load job search results.')
    : null;

  const skillNameMap = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const item of skillOptions) {
      map.set(item.id.toLowerCase(), item.name);
    }
    return map;
  }, [skillOptions]);

  const resolvedCompanyName = React.useMemo(() => {
    if (!draftFilters.companyId) return '';
    if (draftFilters.companyName.trim()) {
      return draftFilters.companyName.trim();
    }
    if (appliedFilters.companyId === draftFilters.companyId) {
      const exactMatch = jobs.find(
        (job) =>
          job.company_id === draftFilters.companyId &&
          Boolean(job.company_name?.trim()),
      );
      if (exactMatch?.company_name) return exactMatch.company_name.trim();
      const firstNamed = jobs.find((job) => Boolean(job.company_name?.trim()));
      if (firstNamed?.company_name) return firstNamed.company_name.trim();
    }
    return '';
  }, [
    appliedFilters.companyId,
    draftFilters.companyId,
    draftFilters.companyName,
    jobs,
  ]);

  const effectiveFacetFilters = React.useMemo<JobsFilterState>(() => {
    if (
      draftFilters.companyId &&
      !draftFilters.companyName &&
      resolvedCompanyName
    ) {
      return {
        ...draftFilters,
        companyName: resolvedCompanyName,
      };
    }
    return draftFilters;
  }, [draftFilters, resolvedCompanyName]);

  const activeChips = React.useMemo<ActiveChip[]>(() => {
    const chips: ActiveChip[] = [];
    if (draftFilters.country !== 'ALL') {
      chips.push({
        key: 'country',
        label: `Country: ${draftFilters.country}`,
        onRemove: () => updateImmediate({ country: 'ALL' }),
      });
    }
    if (draftFilters.directOnly) {
      chips.push({
        key: 'direct-only',
        label: 'Direct Employers Only',
        onRemove: () => updateImmediate({ directOnly: false }),
      });
    }
    if (!draftFilters.foldDuplicates) {
      chips.push({
        key: 'fold-duplicates',
        label: 'Duplicates: Unfolded',
        onRemove: () => updateImmediate({ foldDuplicates: true }),
      });
    }
    if (draftFilters.industryL1 || draftFilters.industryL2) {
      const industryLabel = resolveIndustryFilterLabel(
        draftFilters.industryL1,
        draftFilters.industryL2,
        industryCatalog,
      );
      chips.push({
        key: 'industry',
        label: `Industry: ${industryLabel}`,
        onRemove: () => updateImmediate({ industryL1: '', industryL2: '' }),
      });
    }
    for (const source of draftFilters.sources) {
      chips.push({
        key: `source:${source}`,
        label: `Source: ${formatSourceLabel(source)}`,
        onRemove: () =>
          updateImmediate({
            sources: draftFilters.sources.filter((item) => item !== source),
          }),
      });
    }
    for (const skillId of draftFilters.skillIds) {
      chips.push({
        key: `skill:${skillId}`,
        label: `Skill: ${skillNameMap.get(skillId.toLowerCase()) ?? skillId}`,
        onRemove: () => handleToggleSkillFilter(skillId),
      });
    }
    if (draftFilters.companyId) {
      chips.push({
        key: 'company',
        label: `Company: ${resolvedCompanyName || draftFilters.companyId}`,
        onRemove: () => updateImmediate({ companyId: '', companyName: '' }),
      });
    }
    if (draftFilters.categoryIds.length > 0) {
      chips.push({
        key: 'category',
        label: `Category: ${draftFilters.categoryIds[0]}`,
        onRemove: () => updateImmediate({ categoryIds: [] }),
      });
    }
    if (
      draftFilters.currency ||
      draftFilters.salaryMin.trim() ||
      draftFilters.salaryMax.trim()
    ) {
      const currencyPart = draftFilters.currency || 'Any';
      const rangePart = [
        draftFilters.salaryMin.trim(),
        draftFilters.salaryMax.trim(),
      ]
        .filter(Boolean)
        .join('–');
      chips.push({
        key: 'salary',
        label: rangePart
          ? `Salary: ${currencyPart} ${rangePart}/mo`
          : `Currency: ${currencyPart}`,
        onRemove: () =>
          updateImmediate({ currency: '', salaryMin: '', salaryMax: '' }),
      });
    }
    if (draftFilters.experienceMin.trim() || draftFilters.experienceMax.trim()) {
      chips.push({
        key: 'experience',
        label: `Experience: ${draftFilters.experienceMin || '0'}–${draftFilters.experienceMax || '+'} yrs`,
        onRemove: () =>
          updateImmediate({ experienceMin: '', experienceMax: '' }),
      });
    }
    if (draftFilters.postedDateFrom || draftFilters.postedDateTo) {
      chips.push({
        key: 'posted',
        label: `Posted: ${draftFilters.postedDateFrom || '...'} to ${draftFilters.postedDateTo || '...'}`,
        onRemove: () =>
          updateImmediate({ postedDateFrom: '', postedDateTo: '' }),
      });
    }
    return chips;
  }, [
    draftFilters,
    handleToggleSkillFilter,
    industryCatalog,
    resolvedCompanyName,
    skillNameMap,
    updateImmediate,
  ]);

  return (
    <div className="flex flex-col gap-3.5">
      {/* Top Sticky Search Bar */}
      <header className="sticky top-0 z-20 flex flex-col gap-2.5 rounded-lg border border-border-subtle bg-surface-1/95 p-3 backdrop-blur">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            aria-label={railOpen ? 'Collapse filters' : 'Expand filters'}
            aria-expanded={railOpen}
            onClick={() => setRailOpen((prev) => !prev)}
            className="h-9 min-h-9 shrink-0 gap-1.5"
          >
            {railOpen ? (
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            ) : (
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            )}
            <span>Filters</span>
            {activeFacetCount > 0 && (
              <Badge variant="default" className="px-1.5 py-0 text-[11px]">
                {activeFacetCount}
              </Badge>
            )}
          </Button>

          <form
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              flushSearchNow();
            }}
            className="relative flex min-w-[220px] flex-1 items-center"
          >
            <Search
              className="pointer-events-none absolute left-3 h-4 w-4 text-ink-muted"
              aria-hidden="true"
            />
            <Input
              aria-label="Search jobs"
              placeholder="Search title, company, or description (EN / 中文)..."
              value={draftFilters.q}
              onChange={(event) => updateDebounced({ q: event.target.value })}
              className="pr-8 pl-9"
            />
            {draftFilters.q && (
              <button
                type="button"
                aria-label="Clear search query"
                onClick={() => updateImmediate({ q: '' })}
                className="absolute right-2 inline-flex h-6 w-6 min-h-0 items-center justify-center rounded border-0 bg-transparent p-0 text-ink-muted hover:bg-surface-2 hover:text-ink-primary"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </form>

          <div className="w-[124px] shrink-0">
            <NativeSelect
              aria-label="Retrieval mode"
              value={draftFilters.retrievalMode}
              onChange={(event) =>
                updateImmediate({
                  retrievalMode: event.target.value as RetrievalMode,
                })
              }
            >
              {RETRIEVAL_MODE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </NativeSelect>
          </div>

          <Button
            variant="secondary"
            size="md"
            disabled={isExporting}
            onClick={() => void handleExportCsv()}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            {isExporting ? 'Exporting...' : 'Export CSV'}
          </Button>

          <Button variant="primary" size="md" onClick={handleOpenAddDrawer}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Job
          </Button>
        </div>

        {/* Active filter chips */}
        {activeChips.length > 0 && (
          <div
            aria-label="Active filters"
            className="flex flex-wrap items-center gap-1.5 border-t border-border-subtle pt-2"
          >
            {activeChips.map((chip) => (
              <Badge key={chip.key} variant="secondary" className="gap-1 pr-1">
                <span>{chip.label}</span>
                <button
                  type="button"
                  aria-label={`Remove ${chip.label}`}
                  onClick={chip.onRemove}
                  className="inline-flex h-4 w-4 min-h-0 items-center justify-center rounded-full border-0 bg-transparent p-0 text-ink-muted hover:bg-surface-3 hover:text-ink-primary"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </Badge>
            ))}
            <button
              type="button"
              onClick={handleResetFilters}
              className="ml-1 min-h-6 border-0 bg-transparent px-1.5 py-0 text-xs font-medium text-brand hover:underline"
            >
              Reset filters
            </button>
          </div>
        )}

        {/* Inline CSV export error (only shown on actual failure) */}
        {exportError && (
          <div
            role="alert"
            className="flex flex-col gap-2 rounded-md border border-status-danger/40 bg-status-danger/10 px-3 py-2 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-ink-primary">
                <AlertCircle
                  className="h-3.5 w-3.5 shrink-0 text-status-danger"
                  aria-hidden="true"
                />
                <span>{exportError.message}</span>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void handleExportCsv()}
              >
                Retry
              </Button>
            </div>
            {exportError.requestId && (
              <TechnicalDetails>
                <span className="font-mono">
                  Diagnostic ID: {exportError.requestId}
                </span>
              </TechnicalDetails>
            )}
          </div>
        )}
      </header>

      {/* Master-Detail Explorer Body */}
      <div className="flex flex-col gap-3.5 lg:flex-row lg:items-start">
        {railOpen && (
          <JobsFacetRail
            filters={effectiveFacetFilters}
            facets={facets}
            filterMeta={filterMetaQuery.data}
            industryCatalog={industryCatalog}
            industryOptions={industryOptions}
            skillOptions={skillOptions}
            savedSearches={savedSearches}
            recentSearches={recentSearches}
            onChangeImmediate={updateImmediate}
            onChangeDebounced={updateDebounced}
            onResetFilters={handleResetFilters}
            onSaveSearch={handleSaveSearch}
            onDeleteSavedSearch={handleDeleteSavedSearch}
            onExecuteSavedSearch={handleExecuteSavedSearch}
          />
        )}

        <JobsVirtualList
          jobs={jobs}
          total={total}
          page={page}
          pageSize={PAGE_SIZE}
          totalPages={totalPages}
          selectedJobId={effectiveSelectedJobId}
          isLoading={searchQuery.isLoading}
          isFetching={searchQuery.isFetching}
          error={searchError}
          onSelectJob={handleSelectJob}
          onPageChange={setPage}
          onRetry={() => void searchQuery.refetch()}
          onResetFilters={handleResetFilters}
        />

        <JobDetailPane
          selectedJobId={effectiveSelectedJobId}
          selectedSummary={selectedSummary}
          activeSkillIds={draftFilters.skillIds}
          industryCatalog={industryCatalog}
          searchRequestId={searchRequestId}
          onFilterByCompany={handleFilterByCompany}
          onNavigateToCompany={handleNavigateToCompany}
          onToggleSkillFilter={handleToggleSkillFilter}
          onSelectJobById={handleSelectJobById}
          onEditJob={handleOpenEditDrawer}
        />
      </div>

      {/* Slide-over + Add Job / Edit Job Drawer */}
      <JobIntakeSheet
        open={isDrawerOpen}
        mode={drawerMode}
        editingJob={editingJob}
        employmentTypeOptions={filterMetaQuery.data?.employment_types}
        onOpenChange={handleDrawerOpenChange}
        onSaved={handleManualJobSaved}
      />
    </div>
  );
}

export default JobsWorkspace;
