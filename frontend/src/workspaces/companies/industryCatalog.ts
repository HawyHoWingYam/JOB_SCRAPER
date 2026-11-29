import type {
  ApiErrorInfo,
  CanonicalEmployerView,
  CompanyIndustryGroup,
  CompanyIndustrySubSector,
  CountryFilter,
  EmployerKind,
  EmployerKindFilter,
  LinkedSourceCompany,
  RawCompanyRecord,
} from './types';

export const SOURCE_SITE_LABELS: Record<string, string> = {
  jobsdb: 'JobsDB',
  jobstreet_sg: 'JobStreet SG',
  ctgoodjobs: 'CTGoodJobs',
  offertoday: 'OfferToday',
  linkedin: 'LinkedIn',
  manual: 'Manual',
};

export const DEFAULT_INDUSTRY_CATALOG: readonly CompanyIndustryGroup[] = [
  {
    code: 'tech',
    label: 'Technology & Software',
    subSectors: [
      { code: 'tech.cloud_saas', label: 'Cloud & SaaS' },
      { code: 'tech.ai_data', label: 'AI, Data & Analytics' },
      { code: 'tech.cybersecurity', label: 'Cybersecurity' },
      { code: 'tech.enterprise_it', label: 'Enterprise IT & Systems' },
      { code: 'tech.consumer_internet', label: 'Consumer Internet & Apps' },
      { code: 'tech.gaming', label: 'Gaming & Interactive' },
    ],
  },
  {
    code: 'finance',
    label: 'Financial Services & Banking',
    subSectors: [
      { code: 'finance.banking', label: 'Commercial & Retail Banking' },
      {
        code: 'finance.investment_capital',
        label: 'Investment Banking & Capital Markets',
      },
      { code: 'finance.asset_wealth', label: 'Asset & Wealth Management' },
      { code: 'finance.fintech', label: 'FinTech & Payments' },
      { code: 'finance.insurance', label: 'Insurance & InsurTech' },
      { code: 'finance.crypto_web3', label: 'Digital Assets & Web3' },
    ],
  },
  {
    code: 'professional',
    label: 'Professional & Business Services',
    subSectors: [
      { code: 'professional.consulting', label: 'Management & Strategy Consulting' },
      { code: 'professional.accounting_audit', label: 'Accounting, Tax & Audit' },
      { code: 'professional.legal', label: 'Legal Services' },
      { code: 'professional.marketing_pr', label: 'Marketing, PR & Advertising' },
    ],
  },
  {
    code: 'retail_ecom',
    label: 'Retail & E-Commerce',
    subSectors: [
      { code: 'retail_ecom.ecommerce', label: 'E-Commerce & Marketplaces' },
      { code: 'retail_ecom.luxury_fashion', label: 'Luxury, Fashion & Apparel' },
      { code: 'retail_ecom.fmcg', label: 'FMCG & Consumer Goods' },
      { code: 'retail_ecom.retail_ops', label: 'General Retail & Department Stores' },
    ],
  },
  {
    code: 'healthcare',
    label: 'Healthcare & Life Sciences',
    subSectors: [
      { code: 'healthcare.biotech_pharma', label: 'Biotech & Pharmaceuticals' },
      { code: 'healthcare.medical_devices', label: 'Medical Devices & Diagnostics' },
      { code: 'healthcare.hospitals_clinics', label: 'Hospitals, Clinics & HealthTech' },
    ],
  },
  {
    code: 'real_estate',
    label: 'Real Estate & Construction',
    subSectors: [
      { code: 'real_estate.property_dev', label: 'Property Development & REITs' },
      { code: 'real_estate.architecture_eng', label: 'Architecture & Civil Engineering' },
      { code: 'real_estate.proptech_mgmt', label: 'Property Management & PropTech' },
    ],
  },
  {
    code: 'logistics',
    label: 'Logistics & Supply Chain',
    subSectors: [
      { code: 'logistics.freight_shipping', label: 'Freight, Shipping & Maritime' },
      { code: 'logistics.supply_chain', label: 'Supply Chain & Warehousing' },
      { code: 'logistics.aviation', label: 'Aviation & Aerospace' },
    ],
  },
  {
    code: 'manufacturing',
    label: 'Manufacturing & Hardware',
    subSectors: [
      { code: 'manufacturing.semiconductors', label: 'Semiconductors & Electronics' },
      { code: 'manufacturing.industrial', label: 'Industrial Machinery & Automation' },
      { code: 'manufacturing.automotive_ev', label: 'Automotive & Mobility' },
    ],
  },
  {
    code: 'telecom',
    label: 'Telecommunications',
    subSectors: [
      { code: 'telecom.carriers', label: 'Telecom Carriers & Infrastructure' },
      { code: 'telecom.networking', label: 'Network Equipment & IoT' },
    ],
  },
  {
    code: 'media',
    label: 'Media & Entertainment',
    subSectors: [
      { code: 'media.publishing_news', label: 'Publishing & Digital Media' },
      { code: 'media.film_music', label: 'Broadcasting, Film & Events' },
    ],
  },
  {
    code: 'hospitality',
    label: 'Hospitality, Food & Travel',
    subSectors: [
      { code: 'hospitality.hotels_resorts', label: 'Hotels, Resorts & Tourism' },
      { code: 'hospitality.food_beverage', label: 'Food, Beverage & Dining' },
    ],
  },
  {
    code: 'energy',
    label: 'Energy & Sustainability',
    subSectors: [
      { code: 'energy.utilities_renewables', label: 'Power, Utilities & Renewables' },
      { code: 'energy.esg_climate', label: 'Climate Tech & Environmental Services' },
    ],
  },
  {
    code: 'education',
    label: 'Education & Research',
    subSectors: [
      { code: 'education.higher_ed', label: 'Universities & Research Institutes' },
      { code: 'education.edtech_training', label: 'EdTech & Corporate Training' },
    ],
  },
  {
    code: 'public_sector',
    label: 'Government & Non-Profit',
    subSectors: [
      { code: 'public_sector.government', label: 'Government & Statutory Bodies' },
      { code: 'public_sector.ngo', label: 'NGOs, Charities & Foundations' },
    ],
  },
  {
    code: 'staffing',
    label: 'Staffing & Recruiting',
    subSectors: [
      { code: 'staffing.executive_search', label: 'Executive Search & Headhunting' },
      { code: 'staffing.general_recruiting', label: 'Recruitment & Staffing Agencies' },
    ],
  },
];

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function readNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function normalizeIndustryCatalog(payload: unknown): CompanyIndustryGroup[] {
  const root = asRecord(payload);
  const rawList = Array.isArray(payload)
    ? payload
    : Array.isArray(root?.items)
      ? root.items
      : Array.isArray(root?.industries)
        ? root.industries
        : Array.isArray(root?.sectors)
          ? root.sectors
          : null;

  if (!rawList || rawList.length === 0) {
    return [...DEFAULT_INDUSTRY_CATALOG];
  }

  // Case 1: Nested L1 groups with sub_sectors / subSectors / children
  const hasNested = rawList.some((entry) => {
    const rec = asRecord(entry);
    return Boolean(
      rec &&
        (Array.isArray(rec.sub_sectors) ||
          Array.isArray(rec.subSectors) ||
          Array.isArray(rec.children)),
    );
  });

  if (hasNested) {
    const groups: CompanyIndustryGroup[] = [];
    for (const entry of rawList) {
      const rec = asRecord(entry);
      if (!rec) continue;
      const code = readString(rec.code);
      const label = readString(rec.label) ?? readString(rec.name);
      if (!code || !label) continue;
      const rawChildren = Array.isArray(rec.sub_sectors)
        ? rec.sub_sectors
        : Array.isArray(rec.subSectors)
          ? rec.subSectors
          : Array.isArray(rec.children)
            ? rec.children
            : [];
      const subSectors: CompanyIndustrySubSector[] = [];
      for (const child of rawChildren) {
        const childRec = asRecord(child);
        if (!childRec) continue;
        const childCode = readString(childRec.code);
        const childLabel = readString(childRec.label) ?? readString(childRec.name);
        if (childCode && childLabel) {
          subSectors.push({
            code: childCode,
            label: childLabel,
            labelZh: readString(childRec.label_zh) ?? undefined,
          });
        }
      }
      groups.push({
        code,
        label,
        labelZh: readString(rec.label_zh) ?? undefined,
        subSectors,
      });
    }
    return groups.length > 0 ? groups : [...DEFAULT_INDUSTRY_CATALOG];
  }

  // Case 2: Flat list of level-1 and level-2 nodes with parent_code
  const groupMap = new Map<string, CompanyIndustryGroup>();
  const pendingChildren: Array<{
    parentCode: string;
    sub: CompanyIndustrySubSector;
  }> = [];

  for (const entry of rawList) {
    const rec = asRecord(entry);
    if (!rec) continue;
    const code = readString(rec.code);
    const label = readString(rec.label) ?? readString(rec.name);
    if (!code || !label) continue;
    const level = readNumber(rec.level);
    const parentCode = readString(rec.parent_code) ?? readString(rec.parentCode);

    if (level === 2 || parentCode) {
      if (parentCode) {
        pendingChildren.push({
          parentCode,
          sub: {
            code,
            label,
            labelZh: readString(rec.label_zh) ?? undefined,
          },
        });
      }
    } else {
      groupMap.set(code, {
        code,
        label,
        labelZh: readString(rec.label_zh) ?? undefined,
        subSectors: [],
      });
    }
  }

  for (const child of pendingChildren) {
    const parent = groupMap.get(child.parentCode);
    if (parent) {
      parent.subSectors.push(child.sub);
    }
  }

  const normalized = Array.from(groupMap.values());
  return normalized.length > 0 ? normalized : [...DEFAULT_INDUSTRY_CATALOG];
}

export interface ResolvedIndustry {
  l1Code: string | null;
  l1Label: string | null;
  l2Code: string | null;
  l2Label: string | null;
  primaryIndustryCode: string | null;
  rawIndustryText: string | null;
}

export function findIndustryByCode(
  catalog: readonly CompanyIndustryGroup[],
  code: string | null | undefined,
): {
  l1Code: string;
  l1Label: string;
  l2Code: string | null;
  l2Label: string | null;
} | null {
  const normalized = readString(code);
  if (!normalized) return null;

  for (const group of catalog) {
    if (group.code === normalized) {
      return {
        l1Code: group.code,
        l1Label: group.label,
        l2Code: null,
        l2Label: null,
      };
    }
    for (const sub of group.subSectors) {
      if (sub.code === normalized) {
        return {
          l1Code: group.code,
          l1Label: group.label,
          l2Code: sub.code,
          l2Label: sub.label,
        };
      }
    }
  }
  return null;
}

export function resolveIndustry(
  catalog: readonly CompanyIndustryGroup[],
  input: {
    primaryCode?: string | null;
    l1Code?: string | null;
    l2Code?: string | null;
    l1Label?: string | null;
    l2Label?: string | null;
    primaryLabel?: string | null;
    fallbackText?: string | null;
  },
): ResolvedIndustry {
  const l2Match =
    findIndustryByCode(catalog, input.l2Code) ??
    findIndustryByCode(catalog, input.primaryCode);
  const l1Match =
    findIndustryByCode(catalog, input.l1Code) ??
    (l2Match
      ? {
          l1Code: l2Match.l1Code,
          l1Label: l2Match.l1Label,
          l2Code: null,
          l2Label: null,
        }
      : null);

  const l1Code = readString(input.l1Code) ?? l2Match?.l1Code ?? l1Match?.l1Code ?? null;
  const l2Code =
    readString(input.l2Code) ??
    (l2Match?.l2Code ? l2Match.l2Code : null);
  const l1Label =
    readString(input.l1Label) ??
    l2Match?.l1Label ??
    l1Match?.l1Label ??
    null;
  const l2Label =
    readString(input.l2Label) ??
    l2Match?.l2Label ??
    null;
  const primaryIndustryCode =
    readString(input.primaryCode) ?? l2Code ?? l1Code ?? null;
  const rawIndustryText =
    readString(input.primaryLabel) ?? readString(input.fallbackText) ?? null;

  return {
    l1Code,
    l1Label,
    l2Code,
    l2Label,
    primaryIndustryCode,
    rawIndustryText,
  };
}

export function formatIndustryDisplay(
  employer: Pick<
    CanonicalEmployerView,
    'industryL1Label' | 'industryL2Label' | 'rawIndustryText'
  >,
): string | null {
  if (employer.industryL1Label && employer.industryL2Label) {
    return `${employer.industryL1Label} › ${employer.industryL2Label}`;
  }
  if (employer.industryL1Label) return employer.industryL1Label;
  if (employer.industryL2Label) return employer.industryL2Label;
  if (employer.rawIndustryText) return employer.rawIndustryText;
  return null;
}

export function formatSourceSiteLabel(site: string): string {
  const key = site.trim().toLowerCase();
  return SOURCE_SITE_LABELS[key] ?? site;
}

export function normalizeEmployerKind(value: string | null | undefined): EmployerKind {
  return String(value ?? '').trim().toLowerCase() === 'agency' ? 'agency' : 'direct';
}

export function inferSourceSite(record: {
  source_site?: string | null;
  company_id?: string | null;
}): string | null {
  const explicit = readString(record.source_site)?.toLowerCase();
  if (explicit) return explicit;

  const compatId = readString(record.company_id);
  if (!compatId) return null;

  const colonIdx = compatId.indexOf(':');
  if (colonIdx > 0) {
    return compatId.slice(0, colonIdx).toLowerCase();
  }
  if (/^\d+$/.test(compatId)) {
    return 'jobsdb';
  }
  return null;
}

export function inferCountryCode(input: {
  country_code?: string | null;
  source_site?: string | null;
  location?: string | null;
}): string | null {
  const explicit = readString(input.country_code)?.toUpperCase();
  if (explicit) return explicit;

  const site = readString(input.source_site)?.toLowerCase();
  if (site === 'jobstreet_sg') return 'SG';
  if (site === 'jobsdb' || site === 'ctgoodjobs' || site === 'offertoday') {
    return 'HK';
  }

  const loc = readString(input.location)?.toLowerCase() ?? '';
  if (loc.includes('singapore')) return 'SG';
  if (loc.includes('hong kong')) return 'HK';
  return null;
}

function readJobCount(record: RawCompanyRecord): number | null {
  const direct =
    readNumber(record.job_count) ??
    readNumber(record.jobs_count) ??
    readNumber(record.active_job_count);
  if (direct !== null) return Math.max(0, Math.trunc(direct));
  return null;
}

function dedupeStrings(values: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const val of values) {
    const cleaned = readString(val);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(cleaned);
    }
  }
  return result;
}

export function normalizeCanonicalEmployers(
  items: readonly RawCompanyRecord[],
  catalog: readonly CompanyIndustryGroup[],
): CanonicalEmployerView[] {
  const groupOrder: string[] = [];
  const grouped = new Map<string, RawCompanyRecord[]>();

  for (const record of items) {
    const canonicalId = readString(record.canonical_employer_id);
    const groupKey = canonicalId ? `canonical:${canonicalId}` : `company:${record.id}`;
    const existing = grouped.get(groupKey);
    if (existing) {
      existing.push(record);
    } else {
      groupOrder.push(groupKey);
      grouped.set(groupKey, [record]);
    }
  }

  return groupOrder.map((groupKey) => {
    const records = grouped.get(groupKey)!;
    const primary = records[0];
    const canonicalEmployerId = readString(primary.canonical_employer_id);
    const name =
      records.map((r) => readString(r.canonical_employer_name)).find(Boolean) ??
      primary.name;

    const overriddenRecord = records.find(
      (r) =>
        Boolean(r.industry_override_by_operator) ||
        Boolean(r.classification_overridden) ||
        Boolean(r.operator_override),
    );
    const classificationSource =
      overriddenRecord ??
      records.find(
        (r) =>
          Boolean(readString(r.primary_industry_code)) ||
          Boolean(readString(r.industry_l2_code)) ||
          Boolean(readString(r.industry_l1_code)) ||
          Boolean(readString(r.industry)),
      ) ??
      primary;

    const resolvedIndustry = resolveIndustry(catalog, {
      primaryCode: classificationSource.primary_industry_code,
      l1Code: classificationSource.industry_l1_code,
      l2Code: classificationSource.industry_l2_code,
      l1Label: classificationSource.industry_l1_label,
      l2Label: classificationSource.industry_l2_label,
      primaryLabel: classificationSource.primary_industry_label,
      fallbackText: classificationSource.industry,
    });

    const employerKind: EmployerKind = records.some(
      (r) => normalizeEmployerKind(r.employer_kind) === 'agency',
    )
      ? 'agency'
      : 'direct';

    const industryOverrideByOperator = Boolean(overriddenRecord);

    const linkedById = new Map<string, LinkedSourceCompany>();
    const rawSources: Array<string | null | undefined> = [];
    const rawCountries: Array<string | null | undefined> = [];
    const rawLocations: Array<string | null | undefined> = [];

    for (const record of records) {
      if (Array.isArray(record.source_sites)) {
        rawSources.push(...record.source_sites.map((s) => s.toLowerCase()));
      }
      if (Array.isArray(record.country_codes)) {
        rawCountries.push(...record.country_codes.map((c) => c.toUpperCase()));
      }
      if (Array.isArray(record.countries)) {
        rawCountries.push(...record.countries.map((c) => c.toUpperCase()));
      }

      const nestedLinks =
        record.linked_companies ?? record.source_companies ?? null;
      if (Array.isArray(nestedLinks) && nestedLinks.length > 0) {
        for (const link of nestedLinks) {
          const site = inferSourceSite(link);
          const country = inferCountryCode({
            country_code: link.country_code,
            source_site: site,
            location: link.location,
          });
          if (site) rawSources.push(site);
          if (country) rawCountries.push(country);
          if (link.location) rawLocations.push(link.location);
          const linkKey = link.id || link.company_id || `${site ?? 'src'}:${link.name}`;
          if (!linkedById.has(linkKey)) {
            linkedById.set(linkKey, {
              ...link,
              source_site: site,
              country_code: country,
            });
          }
        }
      } else {
        const site = inferSourceSite(record);
        const country = inferCountryCode({
          country_code: record.country_code,
          source_site: site,
          location: record.location,
        });
        if (site) rawSources.push(site);
        if (country) rawCountries.push(country);
        if (record.location) rawLocations.push(record.location);
        if (!linkedById.has(record.id)) {
          linkedById.set(record.id, {
            id: record.id,
            company_id: record.company_id,
            name: record.name,
            source_site: site,
            country_code: country,
            location: record.location,
            website: record.website,
            job_count: readJobCount(record),
          });
        }
      }
    }

    // Compute aggregate job count safely without double-counting pre-grouped responses
    let jobCount: number | null = null;
    if (records.length === 1) {
      const topLevelCount = readJobCount(primary);
      if (topLevelCount !== null) {
        jobCount = topLevelCount;
      } else {
        const linkedCounts = Array.from(linkedById.values())
          .map((item) => readNumber(item.job_count))
          .filter((n): n is number => n !== null);
        if (linkedCounts.length > 0) {
          jobCount = linkedCounts.reduce((sum, n) => sum + n, 0);
        }
      }
    } else {
      const counts = records
        .map((r) => readJobCount(r))
        .filter((n): n is number => n !== null);
      if (counts.length > 0) {
        jobCount = counts.reduce((sum, n) => sum + n, 0);
      }
    }

    const descriptionRecord =
      records.find((r) => Boolean(readString(r.ai_description))) ?? primary;
    const websiteRecord =
      records.find((r) => Boolean(readString(r.website))) ?? primary;

    return {
      key: canonicalEmployerId ?? primary.id,
      primaryCompanyId: primary.id,
      canonicalEmployerId,
      name,
      employerKind,
      industryL1Code: resolvedIndustry.l1Code,
      industryL1Label: resolvedIndustry.l1Label,
      industryL2Code: resolvedIndustry.l2Code,
      industryL2Label: resolvedIndustry.l2Label,
      primaryIndustryCode: resolvedIndustry.primaryIndustryCode,
      rawIndustryText: resolvedIndustry.rawIndustryText,
      industryOverrideByOperator,
      aiDescription: readString(descriptionRecord.ai_description),
      aiDescriptionUpdatedAt: readString(
        descriptionRecord.ai_description_updated_at,
      ),
      website: readString(websiteRecord.website),
      locations: dedupeStrings(rawLocations),
      sourceSites: dedupeStrings(rawSources).map((s) => s.toLowerCase()),
      countries: dedupeStrings(rawCountries).map((c) => c.toUpperCase()),
      jobCount,
      linkedCompanies: Array.from(linkedById.values()),
      rawRecords: records,
      createdAt: primary.created_at,
      updatedAt: primary.updated_at,
    };
  });
}

export function filterCanonicalEmployers(
  employers: readonly CanonicalEmployerView[],
  filters: {
    employerKind: EmployerKindFilter;
    country: CountryFilter;
    industryL1: string;
    industryL2: string;
  },
): CanonicalEmployerView[] {
  return employers.filter((employer) => {
    if (
      filters.employerKind !== 'all' &&
      employer.employerKind !== filters.employerKind
    ) {
      return false;
    }

    if (
      filters.country !== 'all' &&
      !employer.countries.includes(filters.country)
    ) {
      return false;
    }

    if (filters.industryL2) {
      const matchesL2 =
        employer.industryL2Code === filters.industryL2 ||
        employer.primaryIndustryCode === filters.industryL2;
      if (!matchesL2) return false;
    } else if (filters.industryL1) {
      const matchesL1 =
        employer.industryL1Code === filters.industryL1 ||
        employer.primaryIndustryCode === filters.industryL1 ||
        (employer.primaryIndustryCode?.startsWith(`${filters.industryL1}.`) ??
          false);
      if (!matchesL1) return false;
    }

    return true;
  });
}

export function extractErrorInfo(error: unknown): ApiErrorInfo {
  if (!error) {
    return {
      message: 'An unexpected error occurred.',
      status: null,
      code: null,
      requestId: null,
    };
  }

  const rec = asRecord(error);
  const message =
    (error instanceof Error && readString(error.message)) ||
    readString(rec?.message) ||
    'Request failed. Please try again.';
  const status = readNumber(rec?.status);
  const code = readString(rec?.code);
  const requestId =
    readString(rec?.requestId) ?? readString(rec?.request_id) ?? null;

  return { message, status, code, requestId };
}

export function safeExternalUrl(raw: string | null | undefined): string | null {
  const trimmed = readString(raw);
  if (!trimmed) return null;
  try {
    const parsed = new URL(
      /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`,
    );
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}
