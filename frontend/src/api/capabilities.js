import { apiPath } from './base';
import { apiFetchJson } from './client';

export function fetchCapabilities({ signal } = {}) {
  return apiFetchJson(apiPath('/capabilities'), { signal, timeoutMs: 8000 });
}
