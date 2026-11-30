export const AI_HISTORY_ITEM_PAGE_SIZE = 50;
export const ACTIVE_RUN_STATUSES = new Set(['pending', 'running', 'stopping']);
export const TERMINAL_RUN_STATUSES = new Set(['completed', 'completed_with_failures', 'completed_with_exclusions', 'failed', 'cancelled']);

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && Boolean(value.trim());
const count = value => Number.isSafeInteger(value) && value >= 0;
const optionalText = value => value == null || typeof value === 'string';
const uniqueRows = (rows, valid) => Array.isArray(rows) && rows.every(valid)
  && new Set(rows.map(row => row.id)).size === rows.length;
const historyRun = run => object(run) && text(run.id) && text(run.status)
  && optionalText(run.created_at) && count(run.failed_items) && count(run.excluded_items);
const selectedRun = run => historyRun(run)
  && ['total_items', 'completed_items', 'cancelled_items'].every(key => count(run[key]))
  && ['pending_gate_reason', 'pending_gate_crawl_job_status', 'trigger_crawl_job_id'].every(key => optionalText(run[key]));
const gateProgress = value => value == null || (object(value)
  && ['emitted_items', 'settled_items'].every(key => value[key] === undefined || count(value[key])));
const exclusionDetails = value => !Array.isArray(value) || value.every(detail => object(detail)
  && count(detail.count)
  && ['source_classification_id', 'source_classification_name', 'reason'].every(key => optionalText(detail[key])));

export function decodeAIRunMonitor(result) {
  if (!object(result) || !uniqueRows(result.runs, run => selectedRun(run)
    && (ACTIVE_RUN_STATUSES.has(run.status.toLowerCase()) || TERMINAL_RUN_STATUSES.has(run.status.toLowerCase()))
    && count(run.pending_items)
    && (run.in_progress_items === undefined || count(run.in_progress_items))
    && ['source_type', 'started_at', 'completed_at', 'current_job_title', 'latest_started_job_title', 'last_failed_job_title', 'error_message'].every(key => optionalText(run[key]))
    && gateProgress(run.pending_gate_progress) && exclusionDetails(run.excluded_details))) {
    throw new Error('Run monitor response is unavailable.');
  }
  return result.runs;
}

export function decodeAIRunCommandReceipt(result, kind, sourceRunId = null) {
  if (kind === 'create' && object(result) && result.status === 'empty' && result.run === null) return result;
  if (!object(result) || !text(result.id) || !text(result.status)
    || !(ACTIVE_RUN_STATUSES.has(result.status.toLowerCase())
      || TERMINAL_RUN_STATUSES.has(result.status.toLowerCase()) || result.status.toLowerCase() === 'waiting')
    || (kind === 'create' && (!count(result.total_items) || !count(result.excluded_items)))
    || (kind === 'stop' && result.id !== sourceRunId)
    || (kind === 'retry' && result.id === sourceRunId)) {
    throw Object.assign(new Error('The run command response is incomplete or does not match the command.'),
      { returnedRunId: object(result) && text(result.id) ? result.id : null });
  }
  return result;
}

export function decodeAIHistoryRuns(result) {
  if (!object(result) || !uniqueRows(result.runs, historyRun)) {
    throw new Error('Run history response is unavailable.');
  }
  return result.runs;
}

export function decodeAIHistoryRun(result, selectedId) {
  if (result?.id !== selectedId) {
    throw new Error('Run details response does not match the selected run.');
  }
  if (!selectedRun(result)) {
    throw new Error('Run details response is unavailable.');
  }
  return result;
}

export function decodeAIHistoryItems(result, selectedId, page, outcome = 'all') {
  if (!text(selectedId) || !object(result) || !uniqueRows(result.items, item => object(item)
    && item.run_id === selectedId
    && text(item.id) && text(item.job_id) && text(item.status) && count(item.attempt_count)
    && (outcome === 'all' || item.status === outcome)
    && optionalText(item.error_message) && optionalText(item.error_code))
    || !count(result.total) || result.page !== page || result.page_size !== AI_HISTORY_ITEM_PAGE_SIZE
    || result.total_pages !== Math.ceil(result.total / AI_HISTORY_ITEM_PAGE_SIZE)
    || result.items.length !== Math.max(0, Math.min(
      AI_HISTORY_ITEM_PAGE_SIZE, result.total - (page - 1) * AI_HISTORY_ITEM_PAGE_SIZE,
    ))) {
    throw new Error('Run items response is unavailable.');
  }
  return result;
}
