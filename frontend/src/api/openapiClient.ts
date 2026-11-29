import createFetchClient from 'openapi-fetch';
import createClient from 'openapi-react-query';
import { QueryClient } from '@tanstack/react-query';
import type { paths } from './generated/schema';
import { API_BASE_URL } from './base';

export const openApiFetchClient = createFetchClient<paths>({
  baseUrl: API_BASE_URL || '',
});

export const $api = createClient(openApiFetchClient);

export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        gcTime: 5 * 60_000,
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  });
}

export const appQueryClient = createAppQueryClient();
