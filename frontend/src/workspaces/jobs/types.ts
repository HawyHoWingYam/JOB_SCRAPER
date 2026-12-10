import type { components } from '@/api/generated/schema';
import type { KnownSourceOriginKey } from '@/lib/sourceCatalog';

export type RetrievalMode = 'hybrid' | 'lexical' | 'semantic';

export type JobsSortBy =
  | 'relevance'
  | 'posted_date_desc'
  | 'posted_date_asc'
  | 'salary_desc'
  | 'salary_asc'
  | 'created_at_desc'
  | 'experience_asc'
  | 'experience_desc';

export type CountryCode = 'ALL' | 'HK' | 'SG';

export type SourceSiteKey = KnownSourceOriginKey | (string & {});

export type BackendSourceSite = KnownSourceOriginKey;

export type EffectiveCurrency = '' | 'HKD' | 'SGD' | 'USD';

export type EmploymentTypeCode =
  | 'full_time'
  | 'part_time'
  | 'permanent'
  | 'contract'
  | 'temporary'
  | 'internship'
  | 'freelance';

export interface HiringContactEvidence {
  author_name?: string | null;
  author_headline?: string | null;
  author_profile_url?: string | null;
  post_url?: string | null;
  application_cta?: string | null;
}

export type AlternateJobSourceDto =
  components['schemas']['AlternateJobSourceSchema'];

export interface AlternateSourceItem {
  id?: string | null;
  job_id?: string | null;
  source_site?: string | null;
  country_code?: string | null;
  title?: string | null;
  posted_date?: string | null;
  similarity?: number | null;
  company_name?: string | null;
  original_job_url?: string | null;
  url?: string | null;
}

export type BaseJobWithCompany = components['schemas']['JobWithCompanySchema'];
export type BaseJobDetail = components['schemas']['JobDetailSchema'];
export type BaseJobSearchRequest = components['schemas']['JobSearchRequestSchema'];
export type BaseJobSearchFilters = components['schemas']['JobSearchFiltersSchema'];
export type BaseJobSearchResponse = components['schemas']['JobSearchResponse'];
export type BaseJobSearchFacets = components['schemas']['JobSearchFacetsSchema'];
export type BaseFilterOptionsResponse =
  components['schemas']['FilterOptionsResponse'];
export type JobRecommendationItem =
  components['schemas']['JobRecommendationSchema'];
export type JobRecommendationsResponse =
  components['schemas']['JobRecommendationsResponse'];
export type ManualJobCreatePayload =
  components['schemas']['ManualJobCreateSchema'];
export type SourceClassificationOption =
  components['schemas']['SourceClassificationOption'];
export type EmploymentTypeOption =
  components['schemas']['EmploymentTypeOption'];
export type JobSearchFacetOption =
  components['schemas']['JobSearchFacetOptionSchema'];

export interface JobStageExtensions {
  company_id?: string | null;
  source_site?: string | null;
  origin?: string | null;
  job_origin?: string | null;
  country?: string | null;
  ai_summary?: string | null;
  skills?: string[] | null;
  skill_state?: components['schemas']['CurrentJobSkillStateSchema'] | null;
  effective_currency?: string | null;
  company_industry_l1?: string | null;
  company_industry_l2?: string | null;
  suspected_duplicates?: AlternateSourceItem[] | null;
  alternate_sources?: AlternateSourceItem[] | null;
  hiring_contact_evidence?: HiringContactEvidence | null;
  manual_editable?: boolean | null;
  original_job_url?: string | null;
}

export type JobListItem = Omit<BaseJobWithCompany, 'alternate_sources'> &
  JobStageExtensions;

export type JobDetailRecord = Omit<
  BaseJobDetail,
  'skills' | 'alternate_sources'
> &
  JobStageExtensions;

export interface IndustryFacetEntry {
  l1?: string | null;
  l2?: string | null;
  parent_label?: string | null;
  label?: string | null;
  id?: string | null;
  count?: number;
}

export interface ExtendedJobSearchFacets
  extends Omit<BaseJobSearchFacets, 'company_industries'> {
  skills?: JobSearchFacetOption[];
  companies?: JobSearchFacetOption[];
  company_industries?: Array<JobSearchFacetOption | IndustryFacetEntry | string>;
  industries?: Array<JobSearchFacetOption | IndustryFacetEntry | string>;
}

export interface ExtendedJobSearchResponse
  extends Omit<BaseJobSearchResponse, 'jobs' | 'facets'> {
  jobs: JobListItem[];
  facets?: ExtendedJobSearchFacets | null;
}

export interface ExtendedFilterOptionsResponse extends BaseFilterOptionsResponse {
  company_industries?: Array<IndustryFacetEntry | string>;
  skills?: Array<{ id?: string; code?: string; name?: string; category?: string | null }>;
}

export interface JobsFilterState {
  q: string;
  retrievalMode: RetrievalMode;
  sortBy: JobsSortBy;
  country: CountryCode;
  directOnly: boolean;
  foldDuplicates: boolean;
  industryL1: string;
  industryL2: string;
  sources: SourceSiteKey[];
  skillIds: string[];
  companyId: string;
  companyName: string;
  categoryIds: string[];
  currency: EffectiveCurrency;
  salaryMin: string;
  salaryMax: string;
  experienceMin: string;
  experienceMax: string;
  postedDateFrom: string;
  postedDateTo: string;
}

export interface IndustryOption {
  key: string;
  code: string;
  parentCode: string | null;
  level: 1 | 2;
  l1: string;
  l1Label: string;
  l2: string | null;
  l2Label: string | null;
  label: string;
  labelZh?: string;
  count?: number;
}

export interface SkillOption {
  id: string;
  code: string;
  name: string;
  category?: string | null;
  count?: number;
}

export interface CompanyOption {
  id: string;
  name: string;
  location?: string | null;
  count?: number;
}

export interface SavedSearchEntry {
  id: string;
  name: string;
  filters: JobsFilterState;
  createdAt: string;
}

export interface RecentSearchEntry {
  id: string;
  label: string;
  filters: JobsFilterState;
  executedAt: string;
}

export interface RequestErrorInfo {
  message: string;
  requestId: string | null;
  status: number | null;
  code: string | null;
}

export interface JobSearchQueryResult {
  data: ExtendedJobSearchResponse;
  requestId: string | null;
}

export interface JobDetailQueryResult {
  data: JobDetailRecord;
  requestId: string | null;
}
