const SUPPORTED_SOURCE_SITES = new Set(['jobsdb', 'ctgoodjobs', 'offertoday', 'manual']);

export function normalizeSourceSite(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return SUPPORTED_SOURCE_SITES.has(normalized) ? normalized : '';
}
