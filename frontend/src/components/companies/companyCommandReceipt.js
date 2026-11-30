const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && value.trim().length > 0;
const statuses = new Set(['pending', 'running', 'completed', 'completed_with_failures', 'failed']);

export function decodeCompanyCommandReceipt(payload, kind) {
  if (kind === 'create' && object(payload) && payload.status === 'empty' && payload.run === null) return payload;
  if (!object(payload) || !text(payload.id) || !text(payload.status) || !statuses.has(payload.status.toLowerCase())
    || !Number.isSafeInteger(payload.total_items) || payload.total_items < 0) {
    throw Object.assign(new Error('The Company run command response is incomplete.'),
      { returnedRunId: object(payload) && text(payload.id) ? payload.id : null });
  }
  return payload;
}
