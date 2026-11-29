import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { apiPath } from '@/api/base';
import { apiFetchJson } from '@/api/client';
import type { AiSettingsResponse } from '@/workspaces/settings/types';
import type {
  AiCapabilitiesPayload,
  AiOverviewResponse,
  AiPendingFilterOptionsResponse,
  AiPendingPreviewResponse,
  CompanyEnrichmentRunItemsResponse,
  CompanyEnrichmentRunRecord,
  CompanyEnrichmentRunRequest,
  EmployerSearchMatch,
  ExecutionMode,
  JobEnrichmentRun,
  JobEnrichmentRunItemsResponse,
  JobEnrichmentRunsResponse,
  LeadDiscoveryProvidersResponse,
  LeadDismissResponse,
  LeadListResponse,
  LeadPromoteRequest,
  LeadPromoteResponse,
  LeadStatus,
  LeadTriageTriggerRequest,
  LeadTriageTriggerResponse,
  ManualSocialPostIngestRequest,
  ManualSocialPostIngestResponse,
  PendingSelectionScope,
} from './types';

export const DEFAULT_AI_POLL_INTERVAL_MS = 2500;

export const aiLeadsKeys = {
  all: ['ai-leads'] as const,
  overview: () => ['ai-leads', 'overview'] as const,
  pendingFilters: () => ['ai-leads', 'pending-filters'] as const,
  jobRuns: () => ['ai-leads', 'job-runs'] as const,
  jobRunItems: (runId: string, status?: string) =>
    ['ai-leads', 'job-run-items', runId, status ?? 'all'] as const,
  capabilities: () => ['ai-leads', 'capabilities'] as const,
  companyCurrentRun: () => ['ai-leads', 'company-run', 'current'] as const,
  companyRunItems: (runId: string) =>
    ['ai-leads', 'company-run-items', runId] as const,
  leads: (status: LeadStatus, page: number, pageSize: number) =>
    ['ai-leads', 'leads', status, page, pageSize] as const,
  leadsRoot: () => ['ai-leads', 'leads'] as const,
  leadProviders: () => ['ai-leads', 'lead-providers'] as const,
  aiSettings: () => ['settings', 'ai'] as const,
  employerSearch: (query: string) =>
    ['ai-leads', 'employer-search', query] as const,
};

const ACTIVE_JOB_RUN_STATUSES = new Set([
  'pending',
  'running',
  'stopping',
  'waiting',
]);

const ACTIVE_COMPANY_RUN_STATUSES = new Set(['pending', 'running']);

export function isActiveJobRun(
  run: Pick<JobEnrichmentRun, 'status'> | null | undefined,
): boolean {
  if (!run) return false;
  return ACTIVE_JOB_RUN_STATUSES.has(String(run.status || '').toLowerCase());
}

export function hasActiveJobRuns(
  runs: JobEnrichmentRun[] | null | undefined,
): boolean {
  if (!Array.isArray(runs)) return false;
  return runs.some((run) => isActiveJobRun(run));
}

export function isActiveCompanyRun(
  run: Pick<CompanyEnrichmentRunRecord, 'status'> | null | undefined,
): boolean {
  if (!run) return false;
  return ACTIVE_COMPANY_RUN_STATUSES.has(
    String(run.status || '').toLowerCase(),
  );
}

export function useAiOverviewQuery(options?: {
  pollIntervalMs?: number;
  hasActiveRuns?: boolean;
}) {
  const pollIntervalMs =
    options?.pollIntervalMs ?? DEFAULT_AI_POLL_INTERVAL_MS;

  return useQuery<AiOverviewResponse>({
    queryKey: aiLeadsKeys.overview(),
    queryFn: async ({ signal }) => {
      return (await apiFetchJson(
        apiPath('/ai/overview?include_excluded_job_ids=false'),
        { signal },
      )) as AiOverviewResponse;
    },
    refetchInterval: (query) => {
      const activeCount = Number(query.state.data?.active_runs ?? 0);
      return activeCount > 0 || options?.hasActiveRuns ? pollIntervalMs : false;
    },
    retry: false,
  });
}

export function useAiPendingFilterOptionsQuery() {
  return useQuery<AiPendingFilterOptionsResponse>({
    queryKey: aiLeadsKeys.pendingFilters(),
    queryFn: async ({ signal }) => {
      const payload = (await apiFetchJson(
        apiPath('/ai/pending/filter-options'),
        { signal },
      )) as AiPendingFilterOptionsResponse | null;
      return {
        sources: Array.isArray(payload?.sources) ? payload.sources : [],
      };
    },
    staleTime: 60_000,
    retry: false,
  });
}

export function useAiRunsQuery(options?: { pollIntervalMs?: number }) {
  const pollIntervalMs =
    options?.pollIntervalMs ?? DEFAULT_AI_POLL_INTERVAL_MS;

  return useQuery<JobEnrichmentRun[]>({
    queryKey: aiLeadsKeys.jobRuns(),
    queryFn: async ({ signal }) => {
      const payload = (await apiFetchJson(
        apiPath(
          '/ai/runs?limit=20&include_job_ids=false&include_excluded_job_ids=false',
        ),
        { signal },
      )) as JobEnrichmentRunsResponse | null;
      return Array.isArray(payload?.runs) ? payload.runs : [];
    },
    refetchInterval: (query) =>
      hasActiveJobRuns(query.state.data) ? pollIntervalMs : false,
    retry: false,
  });
}

export function useAiRunItemsQuery(
  runId: string | null,
  options?: { status?: string; enabled?: boolean },
) {
  const enabled = Boolean(runId) && (options?.enabled ?? true);
  return useQuery<JobEnrichmentRunItemsResponse>({
    queryKey: aiLeadsKeys.jobRunItems(runId ?? '', options?.status),
    enabled,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams();
      if (options?.status && options.status !== 'all') {
        params.set('status', options.status);
      }
      const queryStr = params.toString();
      const suffix = queryStr ? `?${queryStr}` : '';
      const payload = (await apiFetchJson(
        apiPath(`/ai/runs/${encodeURIComponent(runId!)}/items${suffix}`),
        { signal },
      )) as JobEnrichmentRunItemsResponse | null;
      return {
        items: Array.isArray(payload?.items) ? payload.items : [],
        total: payload?.total,
        page: payload?.page,
        page_size: payload?.page_size,
      };
    },
    retry: false,
  });
}

export function useAiPendingPreviewMutation() {
  return useMutation<
    AiPendingPreviewResponse,
    unknown,
    { filters: PendingSelectionScope; limit: number }
  >({
    mutationFn: async ({ filters, limit }) => {
      return (await apiFetchJson(apiPath('/ai/pending/preview'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filters,
          limit,
          all_pending_acknowledged: true,
        }),
      })) as AiPendingPreviewResponse;
    },
  });
}

export function useLaunchAiRunMutation() {
  const queryClient = useQueryClient();
  return useMutation<
    JobEnrichmentRun | { status: 'empty'; run: null },
    unknown,
    {
      filters: PendingSelectionScope;
      limit: number;
      executionMode: ExecutionMode;
    }
  >({
    mutationFn: async ({ filters, limit, executionMode }) => {
      return (await apiFetchJson(apiPath('/ai/runs'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filters,
          limit,
          all_pending_acknowledged: true,
          execution_mode: executionMode,
        }),
      })) as JobEnrichmentRun | { status: 'empty'; run: null };
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: aiLeadsKeys.jobRuns() });
      void queryClient.invalidateQueries({ queryKey: aiLeadsKeys.overview() });
    },
  });
}

export function useStopAiRunMutation() {
  const queryClient = useQueryClient();
  return useMutation<JobEnrichmentRun, unknown, string>({
    mutationFn: async (runId) => {
      return (await apiFetchJson(
        apiPath(`/ai/runs/${encodeURIComponent(runId)}/stop`),
        { method: 'POST' },
      )) as JobEnrichmentRun;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: aiLeadsKeys.jobRuns() });
      void queryClient.invalidateQueries({ queryKey: aiLeadsKeys.overview() });
    },
  });
}

export function useRetryFailedAiRunMutation() {
  const queryClient = useQueryClient();
  return useMutation<JobEnrichmentRun, unknown, string>({
    mutationFn: async (runId) => {
      return (await apiFetchJson(
        apiPath(`/ai/runs/${encodeURIComponent(runId)}/retry-failed`),
        { method: 'POST' },
      )) as JobEnrichmentRun;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: aiLeadsKeys.jobRuns() });
      void queryClient.invalidateQueries({ queryKey: aiLeadsKeys.overview() });
    },
  });
}

export function useAiCapabilitiesQuery() {
  return useQuery<AiCapabilitiesPayload>({
    queryKey: aiLeadsKeys.capabilities(),
    queryFn: async ({ signal }) => {
      return (await apiFetchJson(apiPath('/capabilities'), {
        signal,
      })) as AiCapabilitiesPayload;
    },
    staleTime: 30_000,
    retry: false,
  });
}

export function useCurrentCompanyRunQuery(options?: {
  pollIntervalMs?: number;
}) {
  const pollIntervalMs =
    options?.pollIntervalMs ?? DEFAULT_AI_POLL_INTERVAL_MS;

  return useQuery<CompanyEnrichmentRunRecord | null>({
    queryKey: aiLeadsKeys.companyCurrentRun(),
    queryFn: async ({ signal }) => {
      try {
        const payload = (await apiFetchJson(
          apiPath('/companies/enrichment-runs/current'),
          { signal },
        )) as CompanyEnrichmentRunRecord | null;
        if (!payload || typeof payload !== 'object' || !payload.id) {
          return null;
        }
        return payload;
      } catch (error) {
        const status =
          error && typeof error === 'object' && 'status' in error
            ? Number((error as { status?: unknown }).status)
            : null;
        if (status === 404) {
          return null;
        }
        throw error;
      }
    },
    refetchInterval: (query) =>
      isActiveCompanyRun(query.state.data) ? pollIntervalMs : false,
    retry: false,
  });
}

export function useCompanyRunItemsQuery(
  runId: string | null,
  enabled: boolean,
) {
  return useQuery<CompanyEnrichmentRunItemsResponse>({
    queryKey: aiLeadsKeys.companyRunItems(runId ?? ''),
    enabled: Boolean(runId) && enabled,
    queryFn: async ({ signal }) => {
      const payload = (await apiFetchJson(
        apiPath(
          `/companies/enrichment-runs/${encodeURIComponent(runId!)}/items`,
        ),
        { signal },
      )) as CompanyEnrichmentRunItemsResponse | null;
      return {
        items: Array.isArray(payload?.items) ? payload.items : [],
      };
    },
    retry: false,
  });
}

export function useLaunchCompanyRunMutation() {
  const queryClient = useQueryClient();
  return useMutation<
    CompanyEnrichmentRunRecord | { status: 'empty'; run: null },
    unknown,
    CompanyEnrichmentRunRequest
  >({
    mutationFn: async (payload) => {
      return (await apiFetchJson(apiPath('/companies/enrichment-runs'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })) as CompanyEnrichmentRunRecord | { status: 'empty'; run: null };
    },
    onSuccess: (data) => {
      if (data && 'id' in data && data.id) {
        queryClient.setQueryData(aiLeadsKeys.companyCurrentRun(), data);
      }
      void queryClient.invalidateQueries({
        queryKey: aiLeadsKeys.companyCurrentRun(),
      });
    },
  });
}

export function useRetryFailedCompanyRunMutation() {
  const queryClient = useQueryClient();
  return useMutation<CompanyEnrichmentRunRecord, unknown, string>({
    mutationFn: async (runId) => {
      return (await apiFetchJson(
        apiPath(
          `/companies/enrichment-runs/${encodeURIComponent(runId)}/retry-failed`,
        ),
        { method: 'POST' },
      )) as CompanyEnrichmentRunRecord;
    },
    onSuccess: (data) => {
      if (data?.id) {
        queryClient.setQueryData(aiLeadsKeys.companyCurrentRun(), data);
      }
      void queryClient.invalidateQueries({
        queryKey: aiLeadsKeys.companyCurrentRun(),
      });
    },
  });
}

export function useLeadsQuery(params: {
  status: LeadStatus;
  page?: number;
  pageSize?: number;
}) {
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 20;

  return useQuery<LeadListResponse>({
    queryKey: aiLeadsKeys.leads(params.status, page, pageSize),
    queryFn: async ({ signal }) => {
      const searchParams = new URLSearchParams({
        status: params.status,
        page: String(page),
        page_size: String(pageSize),
      });
      const payload = (await apiFetchJson(
        apiPath(`/leads?${searchParams.toString()}`),
        { signal },
      )) as LeadListResponse | null;
      return {
        items: Array.isArray(payload?.items) ? payload.items : [],
        total: typeof payload?.total === 'number' ? payload.total : 0,
        page: typeof payload?.page === 'number' ? payload.page : page,
        page_size:
          typeof payload?.page_size === 'number' ? payload.page_size : pageSize,
        counts_by_status: payload?.counts_by_status ?? {
          pending_review: 0,
          promoted: 0,
          dismissed: 0,
        },
        auto_promote_high_confidence_leads: Boolean(
          payload?.auto_promote_high_confidence_leads ?? false,
        ),
      };
    },
    placeholderData: keepPreviousData,
    retry: false,
  });
}

type AiSettingsCacheRecord = AiSettingsResponse & {
  auto_promote_high_confidence_leads?: boolean | null;
};

export function useLeadAutoPromoteQuery() {
  return useQuery<AiSettingsCacheRecord, unknown, boolean>({
    queryKey: aiLeadsKeys.aiSettings(),
    queryFn: async ({ signal }) => {
      const payload = (await apiFetchJson(apiPath('/settings/ai'), {
        signal,
      })) as AiSettingsCacheRecord | null;
      return payload ?? {};
    },
    select: (data) =>
      Boolean(
        data?.effective_config?.auto_promote_high_confidence_leads ??
          data?.persisted_config?.auto_promote_high_confidence_leads ??
          data?.auto_promote_high_confidence_leads ??
          false,
      ),
    retry: false,
  });
}

export function useUpdateLeadAutoPromoteMutation() {
  const queryClient = useQueryClient();
  return useMutation<AiSettingsCacheRecord, unknown, boolean>({
    mutationFn: async (enabled) => {
      const payload = (await apiFetchJson(apiPath('/settings/ai'), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          auto_promote_high_confidence_leads: enabled,
        }),
      })) as AiSettingsCacheRecord | null;
      if (payload && typeof payload === 'object') {
        return payload;
      }
      return {
        persisted_config: { auto_promote_high_confidence_leads: enabled },
        effective_config: { auto_promote_high_confidence_leads: enabled },
      };
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(aiLeadsKeys.aiSettings(), updated);
      void queryClient.invalidateQueries({ queryKey: aiLeadsKeys.leadsRoot() });
    },
  });
}

export function useLeadDiscoveryProvidersQuery() {
  return useQuery<LeadDiscoveryProvidersResponse | null>({
    queryKey: aiLeadsKeys.leadProviders(),
    queryFn: async ({ signal }) => {
      try {
        const payload = (await apiFetchJson(apiPath('/leads/providers'), {
          signal,
        })) as Partial<LeadDiscoveryProvidersResponse> | null;
        if (
          payload &&
          typeof payload === 'object' &&
          Array.isArray(payload.configured_providers) &&
          payload.providers &&
          typeof payload.providers === 'object'
        ) {
          return payload as LeadDiscoveryProvidersResponse;
        }
        return null;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          throw error;
        }
        return null;
      }
    },
    staleTime: 60_000,
    retry: false,
  });
}

export function useTriggerLeadTriageMutation() {
  const queryClient = useQueryClient();
  return useMutation<
    LeadTriageTriggerResponse,
    unknown,
    LeadTriageTriggerRequest
  >({
    mutationFn: async (request) => {
      return (await apiFetchJson(apiPath('/leads/triage'), {
        method: 'POST',
        timeoutMs: 60_000,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      })) as LeadTriageTriggerResponse;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: aiLeadsKeys.leadsRoot() });
    },
  });
}

export function useIngestSocialPostsMutation() {
  const queryClient = useQueryClient();
  return useMutation<
    ManualSocialPostIngestResponse,
    unknown,
    ManualSocialPostIngestRequest
  >({
    mutationFn: async (request) => {
      return (await apiFetchJson(apiPath('/leads/ingest-posts'), {
        method: 'POST',
        timeoutMs: 60_000,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      })) as ManualSocialPostIngestResponse;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: aiLeadsKeys.leadsRoot() });
    },
  });
}

export function usePromoteLeadMutation() {
  const queryClient = useQueryClient();
  return useMutation<
    LeadPromoteResponse,
    unknown,
    { leadId: string; overrides?: LeadPromoteRequest }
  >({
    mutationFn: async ({ leadId, overrides }) => {
      const body =
        overrides && Object.keys(overrides).length > 0 ? overrides : {};
      return (await apiFetchJson(
        apiPath(`/leads/${encodeURIComponent(leadId)}/promote`),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
      )) as LeadPromoteResponse;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: aiLeadsKeys.leadsRoot() });
    },
  });
}

export function useDismissLeadMutation() {
  const queryClient = useQueryClient();
  return useMutation<
    LeadDismissResponse,
    unknown,
    { leadId: string; reason?: string }
  >({
    mutationFn: async ({ leadId, reason }) => {
      return (await apiFetchJson(
        apiPath(`/leads/${encodeURIComponent(leadId)}/dismiss`),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(reason ? { reason } : {}),
        },
      )) as LeadDismissResponse;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: aiLeadsKeys.leadsRoot() });
    },
  });
}

export function useMatchEmployerSearchQuery(
  searchTerm: string,
  enabled: boolean,
) {
  const trimmed = searchTerm.trim();

  return useQuery<EmployerSearchMatch[]>({
    queryKey: aiLeadsKeys.employerSearch(trimmed),
    enabled: enabled && trimmed.length > 0,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({
        status: 'all',
        q: trimmed,
        search: trimmed,
        page: '1',
        page_size: '15',
      });
      const payload = (await apiFetchJson(
        apiPath(`/companies?${params.toString()}`),
        { signal },
      )) as { items?: EmployerSearchMatch[] } | null;
      return Array.isArray(payload?.items) ? payload.items : [];
    },
    staleTime: 30_000,
    retry: false,
  });
}
