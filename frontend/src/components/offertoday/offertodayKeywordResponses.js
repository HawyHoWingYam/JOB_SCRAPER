export class OfferTodayKeywordPayloadError extends Error {
  constructor(kind, path) {
    const message = kind === 'catalog'
      ? 'Keyword catalog response is unavailable. Retry the catalog read.'
      : 'Keyword CSV preview response is unavailable. Upload the CSV again to review it.';
    super(message);
    this.name = 'OfferTodayKeywordPayloadError';
    this.kind = kind;
    this.path = path;
  }
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isNonblankString = (value) => typeof value === 'string' && Boolean(value.trim());
const isOptionalString = (value) => value == null || typeof value === 'string';
const isSafeNonnegativeInteger = (value) => Number.isSafeInteger(value) && value >= 0;
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value, key);

function requireField(condition, kind, path) {
  if (!condition) throw new OfferTodayKeywordPayloadError(kind, path);
}

function validateOptionalString(value, field, kind, path) {
  requireField(!hasOwn(value, field) || isOptionalString(value[field]), kind, `${path}.${field}`);
}

function validateCounts(value, kind, path) {
  requireField(isObject(value), kind, path);
  for (const [key, count] of Object.entries(value)) {
    requireField(isNonblankString(key), kind, `${path}.${key}`);
    requireField(isSafeNonnegativeInteger(count), kind, `${path}.${key}`);
  }
}

function validateCatalogItem(item, index) {
  const path = `$.items[${index}]`;
  requireField(isObject(item), 'catalog', path);
  for (const field of ['id', 'classification_id', 'classification_label']) {
    requireField(isNonblankString(item[field]), 'catalog', `${path}.${field}`);
  }
  requireField(typeof item.keyword === 'string', 'catalog', `${path}.keyword`);
  requireField(typeof item.enabled === 'boolean', 'catalog', `${path}.enabled`);
  validateOptionalString(item, 'normalized_keyword', 'catalog', path);
  validateOptionalString(item, 'notes', 'catalog', path);
  for (const field of ['updated_at', 'last_run_at']) {
    validateOptionalString(item, field, 'catalog', path);
  }
  if (hasOwn(item, 'last_new_job_ids')) {
    requireField(
      item.last_new_job_ids == null || isSafeNonnegativeInteger(item.last_new_job_ids),
      'catalog',
      `${path}.last_new_job_ids`,
    );
  }
  if (hasOwn(item, 'last_duplicate_rate')) {
    requireField(
      item.last_duplicate_rate == null || isFiniteNumber(item.last_duplicate_rate),
      'catalog',
      `${path}.last_duplicate_rate`,
    );
  }
}

export function decodeOfferTodayKeywordCatalog(payload) {
  requireField(isObject(payload), 'catalog', '$');
  requireField(Array.isArray(payload.items), 'catalog', '$.items');
  const ids = new Set();
  payload.items.forEach((item, index) => {
    validateCatalogItem(item, index);
    const path = `$.items[${index}].id`;
    requireField(!ids.has(item.id), 'catalog', path);
    ids.add(item.id);
  });
  if (hasOwn(payload, 'enabled_counts')) {
    validateCounts(payload.enabled_counts, 'catalog', '$.enabled_counts');
  }
  validateOptionalString(payload, 'catalog_fingerprint', 'catalog', '$');
  validateOptionalString(payload, 'catalog_updated_at', 'catalog', '$');
  return payload;
}

function validatePreviewRow(row, index) {
  const path = `$.diff[${index}]`;
  requireField(isObject(row), 'preview', path);
  requireField(isSafeNonnegativeInteger(row.row), 'preview', `${path}.row`);
  for (const field of ['classification_id', 'keyword', 'normalized_keyword']) {
    requireField(isNonblankString(row[field]), 'preview', `${path}.${field}`);
  }
  requireField(
    ['add', 'update', 'disable', 'unchanged'].includes(row.action),
    'preview',
    `${path}.action`,
  );
  requireField(typeof row.enabled === 'boolean', 'preview', `${path}.enabled`);
  validateOptionalString(row, 'notes', 'preview', path);
}

function validateDiagnosticRows(value, field) {
  const path = `$.${field}`;
  requireField(Array.isArray(value), 'preview', path);
  value.forEach((row, index) => {
    const rowPath = `${path}[${index}]`;
    requireField(isObject(row), 'preview', rowPath);
    validateOptionalString(row, 'code', 'preview', rowPath);
    validateOptionalString(row, 'message', 'preview', rowPath);
    requireField(isNonblankString(row.code) || isNonblankString(row.message), 'preview', rowPath);
    if (hasOwn(row, 'row')) {
      requireField(isSafeNonnegativeInteger(row.row), 'preview', `${rowPath}.row`);
    }
    if (field === 'warnings' && row.code === 'CLASSIFICATION_LABEL_STALE') {
      for (const label of ['supplied_label', 'current_label']) {
        requireField(typeof row[label] === 'string', 'preview', `${rowPath}.${label}`);
      }
    }
  });
}

function validateWorkloadImpact(value) {
  requireField(isObject(value), 'preview', '$.workload_impact');
  for (const field of [
    'current_enabled_keyword_count',
    'resulting_enabled_keyword_count',
    'enabled_keyword_delta',
  ]) {
    requireField(
      field === 'enabled_keyword_delta'
        ? Number.isSafeInteger(value[field]) : isSafeNonnegativeInteger(value[field]),
      'preview',
      `$.workload_impact.${field}`,
    );
  }
}

export function decodeOfferTodayKeywordPreview(payload) {
  requireField(isObject(payload), 'preview', '$');
  requireField(typeof payload.valid === 'boolean', 'preview', '$.valid');
  requireField(!payload.valid || Array.isArray(payload.diff), 'preview', '$.diff');
  if (hasOwn(payload, 'diff')) {
    requireField(Array.isArray(payload.diff), 'preview', '$.diff');
    const identities = new Set();
    payload.diff.forEach((row, index) => {
      validatePreviewRow(row, index);
      const identity = JSON.stringify([row.classification_id, row.normalized_keyword]);
      requireField(!identities.has(identity), 'preview', `$.diff[${index}].normalized_keyword`);
      identities.add(identity);
    });
  }
  for (const field of ['errors', 'warnings']) {
    if (hasOwn(payload, field)) validateDiagnosticRows(payload[field], field);
  }
  if (hasOwn(payload, 'resulting_enabled_counts')) {
    validateCounts(payload.resulting_enabled_counts, 'preview', '$.resulting_enabled_counts');
  }
  if (hasOwn(payload, 'workload_impact')) validateWorkloadImpact(payload.workload_impact);
  validateOptionalString(payload, 'confirmation_token', 'preview', '$');
  validateOptionalString(payload, 'csv_hash', 'preview', '$');
  validateOptionalString(payload, 'expires_at', 'preview', '$');
  if (payload.valid && payload.diff.some(row => row.action !== 'unchanged')) {
    requireField(isNonblankString(payload.confirmation_token), 'preview', '$.confirmation_token');
    requireField(isNonblankString(payload.csv_hash), 'preview', '$.csv_hash');
    requireField(isObject(payload.resulting_enabled_counts), 'preview', '$.resulting_enabled_counts');
  }
  return payload;
}
