import { createEmptyJobBrowserLayer } from './jobBrowserScopeUtils';
import { normalizeSourceSite } from '../utils/jobSourceSite';

const FILTERS = createEmptyJobBrowserLayer().structured_filters;
const NUMERIC_FILTERS = new Set(['experience_years_from', 'experience_years_to', 'salary_min', 'salary_max']);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const nonempty = value => typeof value === 'string' && Boolean(value.trim());

export function isStoredJobBrowserScope(scope) {
  return object(scope) && Array.isArray(scope.layers) && scope.layers.every(layer => (
    object(layer) && nonempty(layer.client_id) && typeof layer.text_expression === 'string'
    && object(layer.structured_filters) && Object.entries(layer.structured_filters).every(([key, value]) => {
      if (!Object.hasOwn(FILTERS, key)) return false;
      if (value == null) return true;
      if (Array.isArray(FILTERS[key])) return Array.isArray(value) && value.every(nonempty);
      if (NUMERIC_FILTERS.has(key)) return typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));
      if (typeof value !== 'string') return false;
      return key !== 'source_site' || !value.trim() || Boolean(normalizeSourceSite(value));
    })
  )) && new Set(scope.layers.map(layer => layer.client_id)).size === scope.layers.length;
}
