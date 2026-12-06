import { useQuery } from '@tanstack/react-query';
import { apiPath } from '@/api/base';
import { HEAVY_API_TIMEOUT_MS, apiFetchJson } from '@/api/client';
import type {
  DashboardSkillStats,
  JobSearchFacets,
  LeadListSummary,
  ManualActionCrawlTasksResponse,
  OverviewAiSummary,
  StatsOverviewResponse,
} from './types';

export const overviewKeys = {
  all: ['overview'] as const,
  stats: () => ['overview', 'stats'] as const,
  ai: () => ['overview', 'ai'] as const,
  skills: () => ['overview', 'skills'] as const,
  facets: () => ['overview', 'facets'] as const,
  manualCrawlTasks: () => ['overview', 'manual-crawl-tasks'] as const,
  pendingLeads: () => ['overview', 'pending-leads'] as const,
};

export function useOverviewStatsQuery() {
  return useQuery<StatsOverviewResponse>({
    queryKey: overviewKeys.stats(),
    queryFn: async ({ signal }) => {
      return (await apiFetchJson(apiPath('/stats/overview'), {
        signal,
      })) as StatsOverviewResponse;
    },
    retry: false,
  });
}

export function useOverviewAiQuery() {
  return useQuery<OverviewAiSummary>({
    queryKey: overviewKeys.ai(),
    queryFn: async ({ signal }) => {
      return (await apiFetchJson(apiPath('/ai/overview'), {
        signal,
        timeoutMs: HEAVY_API_TIMEOUT_MS,
      })) as OverviewAiSummary;
    },
    retry: false,
  });
}

export function useOverviewSkillsQuery() {
  return useQuery<DashboardSkillStats>({
    queryKey: overviewKeys.skills(),
    queryFn: async ({ signal }) => {
      const payload = (await apiFetchJson(apiPath('/stats/skills?limit=20'), {
        signal,
      })) as DashboardSkillStats | null;
      return {
        processed_total: Number(payload?.processed_total ?? 0),
        matched_job_total: Number(payload?.matched_job_total ?? 0),
        match_coverage: Number(payload?.match_coverage ?? 0),
        skills: Array.isArray(payload?.skills) ? payload.skills : [],
      };
    },
    retry: false,
  });
}

export function useOverviewFacetsQuery() {
  return useQuery<JobSearchFacets>({
    queryKey: overviewKeys.facets(),
    queryFn: async ({ signal }) => {
      const payload = (await apiFetchJson(apiPath('/jobs/search/facets'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          retrieval_mode: 'lexical',
          scope: { layers: [] },
        }),
        signal,
      })) as JobSearchFacets | null;
      return {
        sources: Array.isArray(payload?.sources) ? payload.sources : [],
        countries: Array.isArray(payload?.countries) ? payload.countries : [],
        employer_kinds: Array.isArray(payload?.employer_kinds)
          ? payload.employer_kinds
          : [],
        company_industries: Array.isArray(payload?.company_industries)
          ? payload.company_industries
          : [],
        employment_types: Array.isArray(payload?.employment_types)
          ? payload.employment_types
          : [],
        source_classifications: Array.isArray(payload?.source_classifications)
          ? payload.source_classifications
          : [],
      };
    },
    retry: false,
  });
}

export function useManualActionCrawlTasksQuery() {
  return useQuery<ManualActionCrawlTasksResponse>({
    queryKey: overviewKeys.manualCrawlTasks(),
    queryFn: async ({ signal }) => {
      const payload = (await apiFetchJson(
        apiPath('/crawl-jobs/tasks?status=manual_action_required&page_size=5'),
        { signal },
      )) as ManualActionCrawlTasksResponse | null;
      const items = Array.isArray(payload?.items) ? payload.items : [];
      return {
        items,
        total:
          typeof payload?.total === 'number' ? payload.total : items.length,
      };
    },
    retry: false,
  });
}

export function usePendingLeadsSummaryQuery() {
  return useQuery<LeadListSummary>({
    queryKey: overviewKeys.pendingLeads(),
    queryFn: async ({ signal }) => {
      const payload = (await apiFetchJson(
        apiPath('/leads?status=pending_review&page_size=5'),
        { signal },
      )) as LeadListSummary | null;
      const items = Array.isArray(payload?.items) ? payload.items : [];
      return {
        items,
        total:
          typeof payload?.total === 'number' ? payload.total : items.length,
        page: typeof payload?.page === 'number' ? payload.page : 1,
        page_size: typeof payload?.page_size === 'number' ? payload.page_size : 5,
        counts_by_status: payload?.counts_by_status ?? {
          pending_review: items.length,
          promoted: 0,
          dismissed: 0,
        },
        auto_promote_high_confidence_leads: Boolean(
          payload?.auto_promote_high_confidence_leads ?? false,
        ),
      };
    },
    retry: false,
  });
}
