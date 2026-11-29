import type { JobsRouteSearch } from '@/router';
import type {
  AlternateSourceItem,
  CountryCode,
  EffectiveCurrency,
  ExtendedFilterOptionsResponse,
  ExtendedJobSearchFacets,
  IndustryFacetEntry,
  IndustryOption,
  JobDetailRecord,
  JobListItem,
  JobSearchFacetOption,
  JobsFilterState,
  LegacySingleSourceSite,
  RecentSearchEntry,
  RequestErrorInfo,
  RetrievalMode,
  SavedSearchEntry,
  SkillOption,
  SourceSiteKey,
} from './types';

export const SOURCE_OPTIONS: ReadonlyArray<{ id: SourceSiteKey; label: string }> = [
  { id: 'jobsdb', label: 'JobsDB' },
  { id: 'ctgoodjobs', label: 'CTGoodJobs' },
  { id: 'offertoday', label: 'OfferToday' },
  { id: 'jobstreet_sg', label: 'JobStreet SG' },
  { id: 'linkedin', label: 'LinkedIn' },
  { id: 'manual', label: 'Manual' },
  { id: 'social_post', label: 'Social Post' },
];

export const RETRIEVAL_MODE_OPTIONS: ReadonlyArray<{
  value: RetrievalMode;
  label: string;
}> = [
  { value: 'hybrid', label: 'Hybrid' },
  { value: 'lexical', label: 'Lexical' },
  { value: 'semantic', label: 'Semantic' },
];

export const COUNTRY_OPTIONS: ReadonlyArray<{ value: CountryCode; label: string }> = [
  { value: 'ALL', label: 'All' },
  { value: 'HK', label: 'HK' },
  { value: 'SG', label: 'SG' },
];

export const CURRENCY_OPTIONS: ReadonlyArray<{
  value: EffectiveCurrency;
  label: string;
}> = [
  { value: '', label: 'Any currency' },
  { value: 'HKD', label: 'HKD' },
  { value: 'SGD', label: 'SGD' },
  { value: 'USD', label: 'USD' },
];

const SOURCE_LABEL_MAP: Record<string, string> = {
  jobsdb: 'JobsDB',
  ctgoodjobs: 'CTGoodJobs',
  offertoday: 'OfferToday',
  jobstreet_sg: 'JobStreet SG',
  linkedin: 'LinkedIn',
  manual: 'Manual',
  social_post: 'Social Post',
};

const VALID_SOURCE_KEYS = new Set<string>(SOURCE_OPTIONS.map((item) => item.id));
const LEGACY_SINGLE_SOURCES = new Set<LegacySingleSourceSite>([
  'jobsdb',
  'ctgoodjobs',
  'offertoday',
  'manual',
]);

export const DEFAULT_JOBS_FILTERS: JobsFilterState = {
  q: '',
  retrievalMode: 'hybrid',
  country: 'ALL',
  directOnly: false,
  industryL1: '',
  industryL2: '',
  sources: [],
  skillIds: [],
  companyId: '',
  companyName: '',
  categoryIds: [],
  currency: '',
  salaryMin: '',
  salaryMax: '',
  experienceMin: '',
  experienceMax: '',
  postedDateFrom: '',
  postedDateTo: '',
};

export const SAVED_SEARCHES_STORAGE_KEY = 'job_intelligence.jobs.saved_searches.v1';
export const RECENT_SEARCHES_STORAGE_KEY = 'job_intelligence.jobs.recent_searches.v1';
const MAX_SAVED_SEARCHES = 20;
const MAX_RECENT_SEARCHES = 8;

function splitCsvParam(raw?: string): string[] {
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  );
}

export function normalizeCountry(raw?: string | null): CountryCode {
  const upper = String(raw ?? '').trim().toUpperCase();
  if (upper === 'HK' || upper === 'SG') return upper;
  return 'ALL';
}

export function normalizeCurrency(raw?: string | null): EffectiveCurrency {
  const upper = String(raw ?? '').trim().toUpperCase();
  if (upper === 'HKD' || upper === 'SGD' || upper === 'USD') return upper;
  return '';
}

export function filtersFromRouteSearch(search: JobsRouteSearch): JobsFilterState {
  const sources = splitCsvParam(search.source_site).filter((value): value is SourceSiteKey =>
    VALID_SOURCE_KEYS.has(value.toLowerCase()),
  );

  return {
    ...DEFAULT_JOBS_FILTERS,
    q: search.q?.trim() ?? '',
    country: normalizeCountry(search.country),
    directOnly: Boolean(search.direct_only),
    industryL1: search.industry?.trim() ?? '',
    industryL2: search.sub_industry?.trim() ?? '',
    sources: sources.map((item) => item.toLowerCase() as SourceSiteKey),
    skillIds: splitCsvParam(search.skill_ids),
    companyId: search.company_id?.trim() ?? '',
    companyName: '',
    categoryIds: splitCsvParam(search.category),
    currency: normalizeCurrency(search.currency),
    salaryMin:
      typeof search.min_salary === 'number' && Number.isFinite(search.min_salary)
        ? String(search.min_salary)
        : '',
    salaryMax:
      typeof search.max_salary === 'number' && Number.isFinite(search.max_salary)
        ? String(search.max_salary)
        : '',
  };
}

export function routeSearchFromFilters(
  filters: JobsFilterState,
  extras?: { drawer?: 'add' | 'edit'; job_id?: string },
): JobsRouteSearch {
  const next: JobsRouteSearch = {};
  if (filters.q.trim()) next.q = filters.q.trim();
  if (filters.country !== 'ALL') next.country = filters.country;
  if (filters.directOnly) next.direct_only = true;
  if (filters.industryL1) next.industry = filters.industryL1;
  if (filters.industryL2) next.sub_industry = filters.industryL2;
  if (filters.sources.length > 0) next.source_site = filters.sources.join(',');
  if (filters.skillIds.length > 0) next.skill_ids = filters.skillIds.join(',');
  if (filters.companyId) next.company_id = filters.companyId;
  if (filters.categoryIds.length > 0) next.category = filters.categoryIds.join(',');
  if (filters.currency) next.currency = filters.currency;

  const parsedMin = parseOptionalNonNegativeInt(filters.salaryMin);
  if (parsedMin !== null) next.min_salary = parsedMin;
  const parsedMax = parseOptionalNonNegativeInt(filters.salaryMax);
  if (parsedMax !== null) next.max_salary = parsedMax;

  if (extras?.drawer) next.drawer = extras.drawer;
  if (extras?.job_id) next.job_id = extras.job_id;
  return next;
}

export function parseOptionalNonNegativeInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.floor(value);
}

export interface JobSearchRequestPayload {
  scope: {
    layers: Array<{
      client_id: string;
      text_expression: string;
      structured_filters: Record<string, unknown>;
    }>;
  };
  retrieval_mode: RetrievalMode;
  page: number;
  page_size: number;
  include_facets: boolean;
}

export function buildJobSearchRequest(
  filters: JobsFilterState,
  page: number,
  pageSize: number,
): JobSearchRequestPayload {
  const structuredFilters: Record<string, unknown> = {};

  if (filters.country !== 'ALL') {
    structuredFilters.country = filters.country;
  }
  if (filters.directOnly) {
    structuredFilters.employer_kind = 'direct';
  }
  if (filters.industryL1) {
    structuredFilters.company_industry_l1 = filters.industryL1;
  }
  if (filters.industryL2) {
    structuredFilters.company_industry_l2 = filters.industryL2;
  }
  if (filters.sources.length > 0) {
    structuredFilters.source_sites = filters.sources;
    if (
      filters.sources.length === 1 &&
      LEGACY_SINGLE_SOURCES.has(filters.sources[0] as LegacySingleSourceSite)
    ) {
      structuredFilters.source_site = filters.sources[0];
    }
    if (filters.sources.length === 1 && filters.sources[0] === 'social_post') {
      structuredFilters.job_origin = 'social_post';
    }
  }
  if (filters.skillIds.length > 0) {
    structuredFilters.skill_ids = filters.skillIds;
  }
  if (filters.companyId) {
    structuredFilters.company_id = filters.companyId;
  }
  if (filters.categoryIds.length > 0) {
    structuredFilters.source_classification_ids = filters.categoryIds;
  }
  if (filters.currency) {
    structuredFilters.effective_currency = filters.currency;
  }

  const salaryMin = parseOptionalNonNegativeInt(filters.salaryMin);
  const salaryMax = parseOptionalNonNegativeInt(filters.salaryMax);
  if (salaryMin !== null) {
    structuredFilters.normalized_monthly_salary_min = salaryMin;
    structuredFilters.salary_min = salaryMin;
  }
  if (salaryMax !== null) {
    structuredFilters.normalized_monthly_salary_max = salaryMax;
    structuredFilters.salary_max = salaryMax;
  }

  const expMin = parseOptionalNonNegativeInt(filters.experienceMin);
  const expMax = parseOptionalNonNegativeInt(filters.experienceMax);
  if (expMin !== null) {
    structuredFilters.experience_years_from = expMin;
  }
  if (expMax !== null) {
    structuredFilters.experience_years_to = expMax;
  }

  if (filters.postedDateFrom.trim()) {
    structuredFilters.posted_date_from = filters.postedDateFrom.trim();
  }
  if (filters.postedDateTo.trim()) {
    structuredFilters.posted_date_to = filters.postedDateTo.trim();
  }

  const textExpression = filters.q.trim();
  const hasFilters =
    Boolean(textExpression) || Object.keys(structuredFilters).length > 0;

  return {
    scope: {
      layers: hasFilters
        ? [
            {
              client_id: 'primary',
              text_expression: textExpression,
              structured_filters: structuredFilters,
            },
          ]
        : [],
    },
    retrieval_mode: filters.retrievalMode,
    page,
    page_size: pageSize,
    include_facets: true,
  };
}

export function hasActiveFilters(filters: JobsFilterState): boolean {
  return (
    Boolean(filters.q.trim()) ||
    filters.country !== 'ALL' ||
    filters.directOnly ||
    Boolean(filters.industryL1) ||
    Boolean(filters.industryL2) ||
    filters.sources.length > 0 ||
    filters.skillIds.length > 0 ||
    Boolean(filters.companyId) ||
    filters.categoryIds.length > 0 ||
    Boolean(filters.currency) ||
    Boolean(filters.salaryMin.trim()) ||
    Boolean(filters.salaryMax.trim()) ||
    Boolean(filters.experienceMin.trim()) ||
    Boolean(filters.experienceMax.trim()) ||
    Boolean(filters.postedDateFrom.trim()) ||
    Boolean(filters.postedDateTo.trim())
  );
}

export function countActiveFacetFilters(filters: JobsFilterState): number {
  let count = 0;
  if (filters.country !== 'ALL') count += 1;
  if (filters.directOnly) count += 1;
  if (filters.industryL1 || filters.industryL2) count += 1;
  count += filters.sources.length;
  count += filters.skillIds.length;
  if (filters.companyId) count += 1;
  count += filters.categoryIds.length;
  if (filters.currency || filters.salaryMin.trim() || filters.salaryMax.trim()) {
    count += 1;
  }
  if (filters.experienceMin.trim() || filters.experienceMax.trim()) count += 1;
  if (filters.postedDateFrom.trim() || filters.postedDateTo.trim()) count += 1;
  return count;
}

export function formatSourceLabel(raw?: string | null): string {
  if (!raw) return 'Source';
  const normalized = raw.trim().toLowerCase();
  return SOURCE_LABEL_MAP[normalized] ?? raw;
}

export function resolveJobSourceKey(job: JobListItem | JobDetailRecord): string | null {
  if (job.job_origin === 'social_post' || job.origin === 'social_post') {
    return 'social_post';
  }
  if (job.source_site) return job.source_site.toLowerCase();
  if (job.origin === 'manual' || job.job_origin === 'manual') return 'manual';
  const pathSource = job.source_classification_paths?.[0]?.source_site;
  if (pathSource) return pathSource.toLowerCase();
  const jobIdPrefix = job.job_id?.split(':')[0]?.toLowerCase();
  if (jobIdPrefix && SOURCE_LABEL_MAP[jobIdPrefix]) return jobIdPrefix;
  return null;
}

export function resolveJobCountry(job: JobListItem | JobDetailRecord): string | null {
  if (job.country) return job.country.toUpperCase();
  const source = resolveJobSourceKey(job);
  if (source === 'jobstreet_sg') return 'SG';
  const loc = (job.location ?? '').toLowerCase();
  if (loc.includes('singapore')) return 'SG';
  if (loc.includes('hong kong') || loc.includes('kowloon') || loc.includes('central')) {
    return 'HK';
  }
  return null;
}

export interface FormattedSalary {
  text: string;
  currency: string | null;
  inferred: boolean;
  inferredBadge: string | null;
}

function formatCompactMoney(amount: number): string {
  if (amount >= 1000 && amount % 1000 === 0) {
    return `${amount / 1000}k`;
  }
  return amount.toLocaleString('en-US');
}

export function formatJobSalary(
  job: JobListItem | JobDetailRecord,
): FormattedSalary | null {
  const currency =
    (job.effective_currency ?? job.salary_currency ?? '').trim().toUpperCase() || null;
  const inferred = Boolean(job.currency_inferred);

  const normMin =
    typeof job.normalized_monthly_salary_min === 'number'
      ? job.normalized_monthly_salary_min
      : null;
  const normMax =
    typeof job.normalized_monthly_salary_max === 'number'
      ? job.normalized_monthly_salary_max
      : null;
  const rawMin = typeof job.salary_min === 'number' ? job.salary_min : null;
  const rawMax = typeof job.salary_max === 'number' ? job.salary_max : null;

  const minVal = normMin ?? rawMin;
  const maxVal = normMax ?? rawMax;

  if (minVal !== null || maxVal !== null) {
    const rangeText =
      minVal !== null && maxVal !== null && minVal !== maxVal
        ? `${formatCompactMoney(minVal)}–${formatCompactMoney(maxVal)}`
        : minVal !== null
          ? `${formatCompactMoney(minVal)}+`
          : `Up to ${formatCompactMoney(maxVal as number)}`;
    const prefix = currency ? `${currency} ` : '';
    const suffix = normMin !== null || normMax !== null || inferred ? '/mo' : '';
    return {
      text: `${prefix}${rangeText}${suffix}`,
      currency,
      inferred,
      inferredBadge: inferred && currency ? `~${currency}/mo` : inferred ? '~inferred' : null,
    };
  }

  if (job.salary_range && job.salary_range.trim()) {
    return {
      text: job.salary_range.trim(),
      currency,
      inferred,
      inferredBadge: inferred && currency ? `~${currency}/mo` : inferred ? '~inferred' : null,
    };
  }

  return null;
}

export function getAlternateSources(
  job: JobListItem | JobDetailRecord,
): AlternateSourceItem[] {
  const combined = [
    ...(job.alternate_sources ?? []),
    ...(job.suspected_duplicates ?? []),
  ];
  const seen = new Set<string>();
  const result: AlternateSourceItem[] = [];
  for (const item of combined) {
    const key =
      item.id ||
      item.job_id ||
      item.original_job_url ||
      item.url ||
      `${item.source_site ?? ''}:${item.title ?? ''}`;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

export interface JobSkillChip {
  id: string;
  label: string;
}

export function getJobSkillChips(job: JobListItem | JobDetailRecord): JobSkillChip[] {
  const chips: JobSkillChip[] = [];
  const seen = new Set<string>();

  for (const item of job.skill_state?.skills ?? []) {
    const id = item.code || item.name;
    if (!id || seen.has(id.toLowerCase())) continue;
    seen.add(id.toLowerCase());
    chips.push({ id, label: item.name || item.code });
  }

  for (const rawSkill of job.skills ?? []) {
    const trimmed = String(rawSkill ?? '').trim();
    if (!trimmed || seen.has(trimmed.toLowerCase())) continue;
    seen.add(trimmed.toLowerCase());
    chips.push({ id: trimmed.toLowerCase(), label: trimmed });
  }

  return chips;
}

export function isSocialPostJob(job: JobListItem | JobDetailRecord): boolean {
  return (
    job.job_origin === 'social_post' ||
    job.origin === 'social_post' ||
    job.source_site === 'social_post' ||
    Boolean(job.hiring_contact_evidence)
  );
}

export function isManualEditableJob(job: JobListItem | JobDetailRecord): boolean {
  return (
    Boolean(job.manual_editable) ||
    job.origin === 'manual' ||
    job.job_origin === 'manual' ||
    job.source_site === 'manual'
  );
}

export function getSafeHttpUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function formatExperienceRange(
  minYears?: number | null,
  maxYears?: number | null,
): string | null {
  if (typeof minYears === 'number' && typeof maxYears === 'number') {
    return minYears === maxYears
      ? `${minYears} yr${minYears === 1 ? '' : 's'}`
      : `${minYears}–${maxYears} yrs`;
  }
  if (typeof minYears === 'number') return `${minYears}+ yrs`;
  if (typeof maxYears === 'number') return `Up to ${maxYears} yrs`;
  return null;
}

export function formatShortDate(raw?: string | null): string | null {
  if (!raw) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw.slice(0, 10);
  return parsed.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function stripHtmlToSnippet(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildIndustryOptions(
  facets?: ExtendedJobSearchFacets | null,
  filterMeta?: ExtendedFilterOptionsResponse | null,
): IndustryOption[] {
  const byKey = new Map<string, IndustryOption>();

  const register = (l1Raw: string, l2Raw: string | null, count?: number) => {
    const l1 = l1Raw.trim();
    const l2 = l2Raw ? l2Raw.trim() : null;
    if (!l1) return;
    const key = l2 ? `${l1}::${l2}` : `${l1}::`;
    const existing = byKey.get(key);
    byKey.set(key, {
      key,
      l1,
      l2,
      label: l2 ? `${l1} › ${l2}` : l1,
      count: count ?? existing?.count,
    });
  };

  const ingest = (
    items?: Array<JobSearchFacetOption | IndustryFacetEntry | string> | null,
  ) => {
    for (const item of items ?? []) {
      if (typeof item === 'string') {
        const parts = item.split(/\s*(?:>|›|\/)\s*/).filter(Boolean);
        if (parts.length >= 2) {
          register(parts[0], parts.slice(1).join(' / '));
        } else if (parts.length === 1) {
          register(parts[0], null);
        }
        continue;
      }

      const facetLike = item as JobSearchFacetOption & IndustryFacetEntry;
      if (facetLike.l1) {
        register(facetLike.l1, facetLike.l2 ?? null, facetLike.count);
        continue;
      }
      if (facetLike.path) {
        const parts = facetLike.path.split(/\s*(?:>|›|\/)\s*/).filter(Boolean);
        if (parts.length >= 2) {
          register(parts[0], parts.slice(1).join(' / '), facetLike.count);
        } else if (parts.length === 1) {
          register(parts[0], null, facetLike.count);
        }
        continue;
      }
      if (facetLike.parent_label && facetLike.label) {
        register(facetLike.parent_label, facetLike.label, facetLike.count);
        continue;
      }
      if (facetLike.label) {
        register(facetLike.label, null, facetLike.count);
      }
    }
  };

  ingest(filterMeta?.company_industries);
  ingest(filterMeta?.industries);
  ingest(facets?.company_industries);
  ingest(facets?.industries);

  return Array.from(byKey.values()).sort((a, b) => {
    if (a.l1 !== b.l1) return a.l1.localeCompare(b.l1);
    if (!a.l2 && b.l2) return -1;
    if (a.l2 && !b.l2) return 1;
    return (a.l2 ?? '').localeCompare(b.l2 ?? '');
  });
}

export function mergeSkillOptions(
  treeSkills: SkillOption[],
  facetSkills?: JobSearchFacetOption[] | null,
  filterMetaSkills?: ExtendedFilterOptionsResponse['skills'],
): SkillOption[] {
  const byId = new Map<string, SkillOption>();

  for (const item of treeSkills) {
    byId.set(item.id.toLowerCase(), item);
  }
  for (const item of filterMetaSkills ?? []) {
    const id = (item.code ?? item.id ?? item.name ?? '').trim();
    if (!id) continue;
    const key = id.toLowerCase();
    if (!byId.has(key)) {
      byId.set(key, {
        id,
        code: id,
        name: (item.name ?? id).trim(),
        category: item.category ?? null,
      });
    }
  }
  for (const facet of facetSkills ?? []) {
    const id = facet.id.trim();
    if (!id) continue;
    const key = id.toLowerCase();
    const existing = byId.get(key);
    byId.set(key, {
      id: existing?.id ?? id,
      code: existing?.code ?? id,
      name: existing?.name ?? facet.label,
      category: existing?.category ?? null,
      count: facet.count,
    });
  }

  return Array.from(byId.values()).sort((a, b) => {
    if (typeof b.count === 'number' && typeof a.count === 'number' && b.count !== a.count) {
      return b.count - a.count;
    }
    return a.name.localeCompare(b.name);
  });
}

export function summarizeFilterState(filters: JobsFilterState): string {
  const parts: string[] = [];
  if (filters.q.trim()) parts.push(`“${filters.q.trim()}”`);
  if (filters.country !== 'ALL') parts.push(filters.country);
  if (filters.directOnly) parts.push('Direct only');
  if (filters.industryL2) {
    parts.push(`${filters.industryL1} › ${filters.industryL2}`);
  } else if (filters.industryL1) {
    parts.push(filters.industryL1);
  }
  if (filters.sources.length > 0) {
    parts.push(filters.sources.map(formatSourceLabel).join(', '));
  }
  if (filters.skillIds.length > 0) {
    parts.push(`Skills: ${filters.skillIds.join(', ')}`);
  }
  if (filters.companyName || filters.companyId) {
    parts.push(`Company: ${filters.companyName || filters.companyId}`);
  }
  if (filters.currency || filters.salaryMin || filters.salaryMax) {
    const curr = filters.currency || 'Any';
    const range = [filters.salaryMin, filters.salaryMax].filter(Boolean).join('–');
    parts.push(range ? `${curr} ${range}/mo` : curr);
  }
  return parts.length > 0 ? parts.join(' · ') : 'All jobs';
}

export function readSavedSearches(): SavedSearchEntry[] {
  try {
    const raw = window.localStorage.getItem(SAVED_SEARCHES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is SavedSearchEntry =>
          Boolean(entry) &&
          typeof entry.id === 'string' &&
          typeof entry.name === 'string' &&
          Boolean(entry.filters),
      )
      .map((entry) => ({
        ...entry,
        filters: { ...DEFAULT_JOBS_FILTERS, ...entry.filters },
      }));
  } catch {
    return [];
  }
}

export function writeSavedSearches(entries: SavedSearchEntry[]): SavedSearchEntry[] {
  const trimmed = entries.slice(0, MAX_SAVED_SEARCHES);
  try {
    window.localStorage.setItem(SAVED_SEARCHES_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Graceful degradation when localStorage is unavailable or full.
  }
  return trimmed;
}

export function readRecentSearches(): RecentSearchEntry[] {
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is RecentSearchEntry =>
          Boolean(entry) &&
          typeof entry.id === 'string' &&
          typeof entry.label === 'string' &&
          Boolean(entry.filters),
      )
      .map((entry) => ({
        ...entry,
        filters: { ...DEFAULT_JOBS_FILTERS, ...entry.filters },
      }));
  } catch {
    return [];
  }
}

export function recordRecentSearch(filters: JobsFilterState): RecentSearchEntry[] {
  if (!hasActiveFilters(filters)) return readRecentSearches();
  const label = summarizeFilterState(filters);
  const current = readRecentSearches();
  const signature = JSON.stringify(filters);
  const deduped = current.filter(
    (entry) => JSON.stringify(entry.filters) !== signature,
  );
  const next: RecentSearchEntry[] = [
    {
      id: `recent-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      label,
      filters: { ...filters },
      executedAt: new Date().toISOString(),
    },
    ...deduped,
  ].slice(0, MAX_RECENT_SEARCHES);

  try {
    window.localStorage.setItem(RECENT_SEARCHES_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota issues.
  }
  return next;
}

export function extractRequestError(
  error: unknown,
  fallbackMessage = 'Unable to load job data right now.',
): RequestErrorInfo {
  if (!error || typeof error !== 'object') {
    return {
      message: fallbackMessage,
      requestId: null,
      status: null,
      code: null,
    };
  }

  const candidate = error as {
    message?: unknown;
    requestId?: unknown;
    status?: unknown;
    code?: unknown;
  };
  const message =
    typeof candidate.message === 'string' && candidate.message.trim()
      ? candidate.message.trim()
      : fallbackMessage;
  const requestId =
    typeof candidate.requestId === 'string' && candidate.requestId.trim()
      ? candidate.requestId.trim()
      : null;
  const status = typeof candidate.status === 'number' ? candidate.status : null;
  const code =
    typeof candidate.code === 'string' && candidate.code.trim()
      ? candidate.code.trim()
      : null;

  return { message, requestId, status, code };
}
