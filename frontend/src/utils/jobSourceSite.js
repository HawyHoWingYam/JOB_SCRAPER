const SUPPORTED_SOURCE_SITES = new Set([
  'jobsdb',
  'jobstreet_sg',
  'ctgoodjobs',
  'offertoday',
  'linkedin',
  'manual',
]);

export function normalizeSourceSite(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return SUPPORTED_SOURCE_SITES.has(normalized) ? normalized : '';
}
