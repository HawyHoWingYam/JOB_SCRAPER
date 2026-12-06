import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiPath } from '@/api/base';
import { apiFetchJson } from '@/api/client';
import {
  CAPABILITIES_QUERY_KEY,
  CAPABILITIES_STALE_TIME_MS,
  fetchRuntimeCapabilities,
  useRuntimeCapabilitiesQuery as useSharedRuntimeCapabilitiesQuery,
  type RuntimeCapabilitiesPayload,
} from '@/lib/sourceCatalog';
import type {
  AiSettingsResponse,
  AiSettingsTestRequest,
  AiSettingsTestResponse,
  AiSettingsUpdateRequest,
  ProxyPolicyResponse,
  RuntimeCapabilitiesResponse,
} from './types';

export const settingsKeys = {
  all: ['settings'] as const,
  ai: () => ['settings', 'ai'] as const,
  proxyPolicy: () => ['settings', 'proxy-policy'] as const,
  capabilities: () => CAPABILITIES_QUERY_KEY,
};

export function useAiSettingsQuery() {
  return useQuery<AiSettingsResponse>({
    queryKey: settingsKeys.ai(),
    queryFn: async ({ signal }) => {
      return (await apiFetchJson(apiPath('/settings/ai'), {
        signal,
      })) as AiSettingsResponse;
    },
    retry: false,
  });
}

export function useUpdateAiSettingsMutation() {
  const queryClient = useQueryClient();
  return useMutation<AiSettingsResponse, unknown, AiSettingsUpdateRequest>({
    mutationFn: async (payload) => {
      return (await apiFetchJson(apiPath('/settings/ai'), {
        method: 'PUT',
        timeoutMs: 300_000,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })) as AiSettingsResponse;
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(settingsKeys.ai(), updated);
      void queryClient.invalidateQueries({
        queryKey: settingsKeys.capabilities(),
      });
      void queryClient.invalidateQueries({
        queryKey: ['ai-leads', 'leads'],
      });
    },
  });
}

export function useTestAiProfileMutation() {
  const queryClient = useQueryClient();
  return useMutation<AiSettingsTestResponse, unknown, AiSettingsTestRequest>({
    mutationFn: async (payload) => {
      return (await apiFetchJson(apiPath('/settings/ai/test'), {
        method: 'POST',
        timeoutMs: 300_000,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })) as AiSettingsTestResponse;
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: settingsKeys.ai() });
      void queryClient.invalidateQueries({
        queryKey: settingsKeys.capabilities(),
      });
    },
  });
}

const selectRuntimeCapabilities = (
  payload: RuntimeCapabilitiesPayload,
): RuntimeCapabilitiesResponse => payload as RuntimeCapabilitiesResponse;

export function useRuntimeCapabilitiesQuery() {
  return useSharedRuntimeCapabilitiesQuery({
    select: selectRuntimeCapabilities,
  });
}

export function useProxyPolicyQuery() {
  const queryClient = useQueryClient();

  return useQuery<ProxyPolicyResponse>({
    queryKey: settingsKeys.proxyPolicy(),
    queryFn: async ({ signal }) => {
      try {
        const direct = (await apiFetchJson(apiPath('/settings/proxy-policy'), {
          signal,
        })) as ProxyPolicyResponse | null;
        if (direct && typeof direct === 'object' && direct.sources) {
          return direct;
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          throw error;
        }
        // Fallback to shared /api/capabilities -> proxy_policy
      }

      const capabilities = (await queryClient.fetchQuery({
        queryKey: CAPABILITIES_QUERY_KEY,
        queryFn: ({ signal: capSignal }) => fetchRuntimeCapabilities(capSignal),
        staleTime: CAPABILITIES_STALE_TIME_MS,
      })) as RuntimeCapabilitiesResponse | null;
      if (capabilities?.proxy_policy) {
        return capabilities.proxy_policy;
      }

      return {
        residential_gateway_configured: false,
        sources: {},
      };
    },
    retry: false,
  });
}
