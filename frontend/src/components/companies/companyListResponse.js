export class CompanyListPayloadError extends Error {
  constructor(path) {
    super('Company list response is incomplete or invalid. Retry to read the list again.');
    this.name = 'CompanyListPayloadError';
    this.path = path;
  }
}

export class CompanyLookupPayloadError extends Error {
  constructor(path) {
    super('Company search response is unavailable. Retry the search.');
    this.name = 'CompanyLookupPayloadError';
    this.path = path;
  }
}

function requireField(condition, path) {
  if (!condition) throw new CompanyListPayloadError(path);
}

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isNonblankString = value => typeof value === 'string' && Boolean(value.trim());
const isCount = value => Number.isSafeInteger(value) && value >= 0;

export function decodeCompanyListResponse(payload) {
  requireField(isObject(payload), '$');
  requireField(Array.isArray(payload.items), '$.items');
  requireField(isCount(payload.total), '$.total');
  requireField(isCount(payload.total_pages), '$.total_pages');

  const ids = new Set();
  payload.items.forEach((company, index) => {
    const path = `$.items[${index}]`;
    requireField(isObject(company), path);
    requireField(isNonblankString(company.id), `${path}.id`);
    requireField(!ids.has(company.id), `${path}.id`);
    ids.add(company.id);
    requireField(isNonblankString(company.name), `${path}.name`);
    for (const field of ['company_id', 'industry', 'location', 'ai_description']) {
      requireField(company[field] == null || typeof company[field] === 'string', `${path}.${field}`);
    }
  });

  for (const field of ['page', 'page_size']) {
    if (Object.hasOwn(payload, field)) {
      requireField(isCount(payload[field]) && payload[field] > 0, `$.${field}`);
    }
  }
  requireField(payload.total === 0 ? payload.total_pages === 0 : payload.total_pages > 0, '$.total_pages');
  if (Object.hasOwn(payload, 'page_size')) {
    requireField(payload.items.length <= payload.page_size, '$.items');
    requireField(BigInt(payload.total_pages) === (BigInt(payload.total) + BigInt(payload.page_size) - 1n)
      / BigInt(payload.page_size), '$.total_pages');
  }

  return payload;
}

export function decodeCompanyLookupResponse(payload) {
  if (!isObject(payload)) throw new CompanyLookupPayloadError('$');
  if (!Array.isArray(payload.items)) throw new CompanyLookupPayloadError('$.items');

  const ids = new Set();
  payload.items.forEach((company, index) => {
    const path = `$.items[${index}]`;
    if (!isObject(company)) throw new CompanyLookupPayloadError(path);
    if (!isNonblankString(company.id)) throw new CompanyLookupPayloadError(`${path}.id`);
    if (ids.has(company.id)) throw new CompanyLookupPayloadError(`${path}.id`);
    ids.add(company.id);
    if (!isNonblankString(company.name)) throw new CompanyLookupPayloadError(`${path}.name`);
    if (company.location != null && typeof company.location !== 'string') {
      throw new CompanyLookupPayloadError(`${path}.location`);
    }
  });

  return payload;
}
