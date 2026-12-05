import type { components } from '@/api/generated/schema';
import {
  FALLBACK_SOURCE_CATALOG,
  buildSourceLabelMap,
  formatSourceDisplayLabel,
} from '@/lib/sourceCatalog';

export type DashboardSkillStats =
  components['schemas']['DashboardSkillStatsSchema'];
export type JobSearchFacets = components['schemas']['JobSearchFacetsSchema'];
export type JobSearchFacetOption =
  components['schemas']['JobSearchFacetOptionSchema'];
export type LeadListSummary = components['schemas']['LeadListResponseSchema'];

export interface StatsOverviewResponse {
  total_jobs: number;
  enriched_jobs: number;
  eligible_enriched_jobs?: number;
  ai_eligible_jobs?: number;
  ineligible_jobs?: number;
  pending_enrichment: number;
}

export interface OverviewAiSummary {
  total_jobs?: number;
  enriched_jobs?: number;
  pending_jobs?: number;
  running_runs?: number;
  active_runs?: number;
  failed_jobs: number;
  failed_items?: number;
}

export interface ManualActionCrawlTaskItem {
  id: string;
  source_site?: string | null;
  status?: string | null;
  query_label?: string | null;
}

export interface ManualActionCrawlTasksResponse {
  items: ManualActionCrawlTaskItem[];
  total: number;
}

export interface SourceChartDatum {
  id: string;
  label: string;
  count: number;
}

export interface RegionChartDatum {
  id: string;
  label: string;
  count: number;
  share: number;
}

export interface SkillChartDatum {
  code: string;
  name: string;
  category: string;
  count: number;
  prevalence: number;
}

export const SOURCE_DISPLAY_LABELS: Record<string, string> =
  buildSourceLabelMap(FALLBACK_SOURCE_CATALOG, {
    includeNonSourceOrigins: true,
    pluralSocialPost: true,
  });

export const REGION_DISPLAY_LABELS: Record<string, string> = {
  HK: 'Hong Kong (HK)',
  SG: 'Singapore (SG)',
};

export function formatSourceLabel(id: string, fallback?: string): string {
  return formatSourceDisplayLabel(id, FALLBACK_SOURCE_CATALOG, {
    pluralSocialPost: true,
    fallback,
  });
}

export function formatRegionLabel(id: string, fallback?: string): string {
  const key = id.trim().toUpperCase();
  return REGION_DISPLAY_LABELS[key] ?? fallback ?? id;
}

export function extractOverviewErrorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    const msg = (error as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim()) {
      return msg.trim();
    }
  }
  return 'Unable to load overview data. Please try again.';
}
