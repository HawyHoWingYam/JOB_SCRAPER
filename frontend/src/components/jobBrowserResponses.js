import { isStoredJobBrowserScope } from './jobBrowserStoredScope';

const nonnegativeInteger = value => Number.isSafeInteger(value) && value >= 0;
const positiveInteger = value => Number.isSafeInteger(value) && value > 0;
const supplied = (value, key) => Object.hasOwn(value, key);

// Card keys, detail targets and return-focus refs share the internal Job identity.
export function decodeJobBrowserResults(result) {
  if (!result || typeof result !== 'object' || Array.isArray(result)
    || !Array.isArray(result.jobs)
    || !result.jobs.every(job => job && typeof job === 'object' && !Array.isArray(job)
      && typeof job.id === 'string' && Boolean(job.id.trim()))
    || new Set(result.jobs.map(job => job.id)).size !== result.jobs.length) {
    throw new Error('Job results response is unavailable.');
  }
  if (!nonnegativeInteger(result.total) || !nonnegativeInteger(result.total_pages)
    || result.total < result.jobs.length
    || (result.total === 0 ? result.total_pages !== 0 : result.total_pages === 0)
    || ['page', 'page_size', 'export_max_rows'].some(key => supplied(result, key) && !positiveInteger(result[key]))
    || (supplied(result, 'result_kind') && !['exhaustive', 'ranked'].includes(result.result_kind))
    || (result.result_limit != null && !positiveInteger(result.result_limit))
    || (result.ranked_candidate_count != null && !nonnegativeInteger(result.ranked_candidate_count))
    || (result.applied_scope != null && !isStoredJobBrowserScope(result.applied_scope))) {
    throw new Error('Job results response is unavailable.');
  }
  if ((supplied(result, 'page_size') && (result.jobs.length > result.page_size
      || BigInt(result.total_pages) !== (BigInt(result.total) + BigInt(result.page_size) - 1n) / BigInt(result.page_size)))
    || (result.jobs.length > 0 && supplied(result, 'page') && result.page > result.total_pages)
    || (result.result_kind === 'ranked' && (
      (result.result_limit != null && result.total > result.result_limit)
      || (result.ranked_candidate_count != null && result.total > result.ranked_candidate_count)
    ))) {
    throw new Error('Job results response is unavailable.');
  }
  return result;
}
