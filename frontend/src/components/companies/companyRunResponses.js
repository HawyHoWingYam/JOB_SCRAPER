const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && value.trim().length > 0;
const optionalText = value => value == null || typeof value === 'string';
const count = value => Number.isSafeInteger(value) && value >= 0;

export function decodeCompanyRunResponse(payload, { allowNull = false, runId = null } = {}) {
  if (allowNull && payload === null) return null;
  if (!object(payload) || !text(payload.id) || (runId !== null && payload.id !== runId)
    || !text(payload.status)
    || !['total_items', 'pending_items', 'completed_items', 'failed_items'].every(key => count(payload[key]))
    || !['current_company_id', 'current_company_name', 'error_message', 'mode'].every(key => optionalText(payload[key]))
    || (payload.web_search_enabled !== undefined && typeof payload.web_search_enabled !== 'boolean')) {
    throw new Error('Company run status response is unavailable. Retry reading run status.');
  }
  return payload;
}

export function decodeCompanyRunItems(payload, runId, companyIds) {
  const visible = new Set(companyIds);
  const seen = new Set();
  if (!object(payload) || !Array.isArray(payload.items) || !payload.items.every(item => {
    if (!object(item) || !text(item.company_id) || !visible.has(item.company_id)
      || seen.has(item.company_id) || !text(item.status) || !optionalText(item.error_message)
      || (item.run_id !== undefined && item.run_id !== runId)) return false;
    seen.add(item.company_id);
    return true;
  })) {
    throw new Error('Company run item response is unavailable. Retry reading item results.');
  }
  return payload.items;
}
