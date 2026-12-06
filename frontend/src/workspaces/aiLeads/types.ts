import type { components } from '@/api/generated/schema';
import {
  FALLBACK_SOURCE_CATALOG,
  formatSourceDisplayLabel,
} from '@/lib/sourceCatalog';

export type AiLeadsTab = 'jobs' | 'employers' | 'leads';
export type ExecutionMode = 'interactive' | 'batch';
export type LeadStatus = 'pending_review' | 'promoted' | 'dismissed';

export type SocialHiringLead =
  components['schemas']['SocialHiringLeadItemSchema'];
export type OutboundJobMatch =
  components['schemas']['OutboundJobMatchSchema'];
export type LinkedInSocialBrowserStatus =
  components['schemas']['LinkedInSocialBrowserStatusSchema'];
export type SocialCaptureConfig =
  components['schemas']['SocialCaptureConfigSchema'];
export type SocialCaptureConfigUpdate =
  components['schemas']['SocialCaptureConfigUpdateSchema'];
export type SocialCaptureRun =
  components['schemas']['SocialCaptureRunSchema'];
export type SocialCaptureRunListResponse =
  components['schemas']['SocialCaptureRunListResponseSchema'];
export type SocialCaptureTriggerRequest =
  components['schemas']['SocialCaptureTriggerRequestSchema'];
export type SocialCaptureTriggerResponse =
  components['schemas']['SocialCaptureTriggerResponseSchema'];
export type LeadListResponse = components['schemas']['LeadListResponseSchema'];
export type LeadPromoteRequest =
  components['schemas']['LeadPromoteRequestSchema'];
export type LeadPromoteResponse =
  components['schemas']['LeadPromoteResponseSchema'];
export type LeadDismissResponse =
  components['schemas']['LeadDismissResponseSchema'];
export type HiringContactEvidence =
  components['schemas']['HiringContactEvidenceSchema'];
export type PendingSelectionScope =
  components['schemas']['PendingSelectionScopeSchema'];
export type CompanyEnrichmentRunRequest =
  components['schemas']['CompanyEnrichmentRunRequest'];

export interface AiExcludedDetail {
  source_classification_id?: string | null;
  source_classification_name?: string | null;
  count: number;
  reason?: string | null;
  job_ids?: string[];
}

export interface JobEnrichmentRun {
  id: string;
  source_type?: string | null;
  trigger_crawl_job_id?: string | null;
  status: string;
  total_items: number;
  pending_items: number;
  completed_items: number;
  failed_items: number;
  cancelled_items?: number;
  excluded_items?: number;
  excluded_details?: AiExcludedDetail[];
  started_at?: string | null;
  completed_at?: string | null;
  created_at?: string | null;
  stop_requested_at?: string | null;
  current_job_title?: string | null;
  in_progress_items?: number;
  last_failed_job_title?: string | null;
  execution_mode?: ExecutionMode | string | null;
  provider_batch_id?: string | null;
  prefect_flow_run_id?: string | null;
  prefect_ui_url?: string | null;
  error_message?: string | null;
}

export interface JobEnrichmentRunsResponse {
  runs: JobEnrichmentRun[];
}

export interface JobEnrichmentRunItem {
  id: string;
  run_id: string;
  job_id: string;
  position: number;
  status: string;
  started_at?: string | null;
  completed_at?: string | null;
  created_at?: string | null;
  error_message?: string | null;
  error_code?: string | null;
  attempt_count?: number;
}

export interface JobEnrichmentRunItemsResponse {
  items: JobEnrichmentRunItem[];
  total?: number;
  page?: number;
  page_size?: number;
}

export interface AiOverviewResponse {
  total_jobs: number;
  enriched_jobs: number;
  eligible_enriched_jobs?: number;
  ai_eligible_jobs?: number;
  ineligible_jobs?: number;
  pending_jobs: number;
  manual_pending_jobs?: number;
  needs_job_description?: number;
  running_runs: number;
  active_runs: number;
  failed_jobs: number;
  failed_items: number;
  last_completed_run?: JobEnrichmentRun | null;
}

export interface PendingSubclassificationOption {
  id: string;
  source_site: string;
  name: string;
  breadcrumb?: string;
}

export interface PendingClassificationOption {
  id: string;
  source_site: string;
  name: string;
  subclassifications?: string[];
  subclassification_options?: PendingSubclassificationOption[];
}

export interface PendingSourceFilterOption {
  source_site: string;
  classifications: PendingClassificationOption[];
}

export interface AiPendingFilterOptionsResponse {
  sources: PendingSourceFilterOption[];
}

export interface AiPendingPreviewResponse {
  matching_pending_count: number;
  selected_item_count: number;
  effective_item_count: number;
  excluded_item_count: number;
  excluded_items?: AiExcludedDetail[];
}

export interface CompanyEnrichmentRunRecord {
  id: string;
  status: string;
  total_items: number;
  pending_items: number;
  completed_items: number;
  failed_items: number;
  mode: string;
  requested_limit: number;
  web_search_enabled: boolean;
  execution_mode?: ExecutionMode | string | null;
  provider_batch_id?: string | null;
  prefect_flow_run_id?: string | null;
  prefect_ui_url?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  current_company_id?: string | null;
  current_company_name?: string | null;
  error_message?: string | null;
  created_at?: string | null;
}

export interface CompanyEnrichmentRunItemRecord {
  id: string;
  run_id: string;
  company_id: string;
  position: number;
  status: string;
  error_message?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  created_at?: string | null;
}

export interface CompanyEnrichmentRunItemsResponse {
  items: CompanyEnrichmentRunItemRecord[];
}

export interface AiCapabilitiesPayload {
  ai?: {
    jobs?: {
      available?: boolean;
      is_ready?: boolean;
      provider?: string | null;
      model?: string | null;
      reason?: string | null;
    };
    companies?: {
      available?: boolean;
      is_ready?: boolean;
      provider?: string | null;
      model?: string | null;
      reason?: string | null;
      web_search?: {
        available?: boolean;
        reason?: string | null;
        last_test_status?: string | null;
      };
    };
  };
}

export interface EmployerSearchMatch {
  id: string;
  name: string;
  location?: string | null;
  canonical_employer_id?: string | null;
  canonical_employer_name?: string | null;
  employer_kind?: 'direct' | 'agency' | string | null;
}

export type LeadDiscoveryProviderName =
  | 'linkedin_cdp'
  | 'serper'
  | 'brave'
  | 'apify';

export interface LeadDiscoveryProviderInfo {
  configured: boolean;
  env_var: string;
  status?: string;
}

export interface LeadDiscoveryProvidersResponse {
  configured_providers: string[];
  default_provider: string;
  providers: Record<string, LeadDiscoveryProviderInfo>;
  linkedin_live_browser?: {
    available: boolean;
    status: string;
    browser_profile_path?: string | null;
  };
  linkedin_social_browser?: LinkedInSocialBrowserStatus;
  manual_ingest_available?: boolean;
}

export interface LeadTriageTriggerRequest {
  queries?: string[];
  provider?: LeadDiscoveryProviderName | null;
  limit_per_query?: number;
  date_posted?: 'past-24h' | 'past-week' | 'past-month' | 'any' | null;
  include_pending?: boolean;
  retry_failed?: boolean;
}

export interface LeadTriageTriggerResponse {
  status: string;
  triggered?: boolean;
  execution?: string;
  provider?: string;
  queries?: string[];
  include_pending?: boolean;
  flow_run_id?: string | null;
  prefect_ui_url?: string | null;
  reason?: string | null;
  discovered_count?: number;
  ingested_count?: number;
  triaged_count?: number;
  leads_created?: number;
  auto_promoted_count?: number;
}

export interface ManualSocialPostIngestItem {
  post_url: string;
  raw_text?: string | null;
  author_name?: string | null;
  author_headline?: string | null;
}

export interface ManualSocialPostIngestRequest {
  posts: ManualSocialPostIngestItem[];
  run_triage?: boolean;
}

export interface ManualSocialPostIngestSkipped {
  post_url: string;
  reason: string;
  message: string;
}

export interface ManualSocialPostIngestResponse {
  ingested_count: number;
  duplicate_count: number;
  skipped: ManualSocialPostIngestSkipped[];
  post_ids: string[];
  triage_results: Array<Record<string, unknown>>;
  leads_created: number;
  auto_promoted_count: number;
}

export interface ApiErrorSummary {
  message: string;
  status: number | null;
  requestId: string | null;
}

export function extractApiError(error: unknown): ApiErrorSummary {
  if (error && typeof error === 'object') {
    const record = error as {
      message?: unknown;
      status?: unknown;
      requestId?: unknown;
    };
    return {
      message:
        typeof record.message === 'string' && record.message.trim()
          ? record.message.trim()
          : 'Request failed. Please try again.',
      status:
        typeof record.status === 'number' && Number.isFinite(record.status)
          ? record.status
          : null,
      requestId:
        typeof record.requestId === 'string' && record.requestId.trim()
          ? record.requestId.trim()
          : null,
    };
  }
  return {
    message:
      typeof error === 'string' && error.trim()
        ? error.trim()
        : 'Request failed. Please try again.',
    status: null,
    requestId: null,
  };
}

export function formatSourceSiteLabel(sourceSite?: string | null): string {
  return formatSourceDisplayLabel(sourceSite, FALLBACK_SOURCE_CATALOG, {
    pluralSocialPost: true,
    emptyFallback: 'Unknown',
  });
}
