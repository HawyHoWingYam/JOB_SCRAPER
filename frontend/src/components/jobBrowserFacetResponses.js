export class JobBrowserFacetPayloadError extends Error {
  constructor(path) {
    super('Filter counts response is unavailable.');
    this.name = 'JobBrowserFacetPayloadError';
    this.path = path;
  }
}

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isNonblankString = value => typeof value === 'string' && Boolean(value.trim());
const isOptionalString = value => value == null || typeof value === 'string';
const isSafeCount = value => Number.isSafeInteger(value) && value >= 0;

function requireField(condition, path) {
  if (!condition) throw new JobBrowserFacetPayloadError(path);
}

function validateOption(option, path, seen) {
  requireField(isRecord(option), path);
  requireField(isNonblankString(option.id), `${path}.id`);
  requireField(!seen.has(option.id), `${path}.id`);
  seen.add(option.id);
  requireField(isNonblankString(option.label), `${path}.label`);
  requireField(isSafeCount(option.count), `${path}.count`);
  requireField(option.order === undefined || isSafeCount(option.order), `${path}.order`);
  for (const field of ['parent_id', 'level', 'source', 'path']) {
    requireField(isOptionalString(option[field]), `${path}.${field}`);
  }
  requireField(option.is_selectable === undefined || typeof option.is_selectable === 'boolean',
    `${path}.is_selectable`);
}

export function decodeJobBrowserFacetResponse(payload) {
  requireField(isRecord(payload), '$');
  for (const family of ['sources', 'employment_types', 'source_classifications']) {
    requireField(Array.isArray(payload[family]), `$.${family}`);
    const seen = new Set();
    payload[family].forEach((option, index) => {
      validateOption(option, `$.${family}[${index}]`, seen);
    });
  }
  return payload;
}
