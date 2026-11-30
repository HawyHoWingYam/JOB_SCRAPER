import { normalizeSourceSite } from '../utils/jobSourceSite';
import { MIN_CALENDAR_DATE, MAX_CALENDAR_DATE, parseCalendarDate } from '../utils/calendarDate';

const EMPTY_QUERY = {
  search_query: '',
  source_site: '',
  location: '',
  region: '',
  district: '',
  source_classification_ids: [],
  employment_type: '',
  employment_type_codes: [],
  skill_ids: [],
  skills: [],
  technology_ids: [],
  skill_category_ids: [],
  posted_date_from: '',
  posted_date_to: '',
  experience_years_from: '',
  experience_years_to: '',
  salary_min: '',
  salary_max: '',
};

function normalizeValue(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function getRawNumericString(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `${value}`;
  }
  return typeof value === 'string' ? value.trim() : '';
}

function isNonNegativeIntegerString(value) {
  return /^\d+$/.test(value);
}

function normalizeNumericString(value) {
  const rawValue = getRawNumericString(value);
  if (!rawValue) {
    return '';
  }

  if (isNonNegativeIntegerString(rawValue)) {
    return `${Number.parseInt(rawValue, 10)}`;
  }

  return rawValue;
}

function normalizeIdArray(value) {
  if (Array.isArray(value)) {
    return value
      .map((item) => normalizeValue(item))
      .filter(Boolean);
  }

  if (typeof value === 'string') {
    const normalized = normalizeValue(value);
    return normalized ? [normalized] : [];
  }

  return [];
}

function startOfToday(referenceDate = new Date()) {
  return new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
}

export function formatDateInputValue(date) {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function createEmptyJobBrowserQuery() {
  return { ...EMPTY_QUERY };
}

export function normalizeDraftKeyword(value) {
  return normalizeValue(value).replace(/[,\s]+/g, ' ').trim();
}

export function normalizeQueryForSubmit(query) {
  return {
    ...createEmptyJobBrowserQuery(),
    ...query,
    search_query: normalizeDraftKeyword(query?.search_query || ''),
    source_site: normalizeSourceSite(query?.source_site),
    location: normalizeValue(query?.location),
    region: normalizeValue(query?.region),
    district: normalizeValue(query?.district),
    source_classification_ids: normalizeIdArray(
      query?.source_classification_ids,
    ),
    employment_type: normalizeValue(query?.employment_type),
    employment_type_codes: normalizeIdArray(query?.employment_type_codes),
    skill_ids: normalizeIdArray(query?.skill_ids),
    skills: normalizeIdArray(query?.skills),
    technology_ids: normalizeIdArray(query?.technology_ids),
    skill_category_ids: normalizeIdArray(query?.skill_category_ids),
    posted_date_from: normalizeValue(query?.posted_date_from),
    posted_date_to: normalizeValue(query?.posted_date_to),
    experience_years_from: normalizeNumericString(query?.experience_years_from),
    experience_years_to: normalizeNumericString(query?.experience_years_to),
    salary_min: normalizeNumericString(query?.salary_min),
    salary_max: normalizeNumericString(query?.salary_max),
  };
}

function queryValuesAreEqual(left, right) {
  return Array.isArray(left) || Array.isArray(right)
    ? JSON.stringify(left || []) === JSON.stringify(right || [])
    : left === right;
}

export function queriesAreEqual(left, right) {
  const normalizedLeft = normalizeQueryForSubmit(left || {});
  const normalizedRight = normalizeQueryForSubmit(right || {});

  return Object.keys(EMPTY_QUERY).every(key => (
    queryValuesAreEqual(normalizedLeft[key], normalizedRight[key])
  ));
}

export function countPendingQueryChanges(appliedQuery, draftQuery) {
  const applied = normalizeQueryForSubmit(appliedQuery || {});
  const draft = normalizeQueryForSubmit(draftQuery || {});
  const changedFields = new Set(Object.keys(EMPTY_QUERY).filter(key => (
    !queryValuesAreEqual(applied[key], draft[key])
  )));

  // Each range is one logical change, including zero-valued endpoints.
  for (const [from, to] of [
    ['posted_date_from', 'posted_date_to'],
    ['experience_years_from', 'experience_years_to'],
    ['salary_min', 'salary_max'],
  ]) {
    if (changedFields.has(from) && changedFields.has(to)) changedFields.delete(to);
  }

  return changedFields.size;
}

export function getDatePresetForQuery(query) {
  const normalized = normalizeQueryForSubmit(query || {});
  const today = startOfToday();
  const todayValue = formatDateInputValue(today);
  const last7 = new Date(today);
  last7.setDate(today.getDate() - 6);
  const last30 = new Date(today);
  last30.setDate(today.getDate() - 29);
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);

  if (!normalized.posted_date_from && !normalized.posted_date_to) {
    return 'any_time';
  }

  if (
    normalized.posted_date_from === todayValue &&
    normalized.posted_date_to === todayValue
  ) {
    return 'today';
  }

  if (
    normalized.posted_date_from === formatDateInputValue(last7) &&
    normalized.posted_date_to === todayValue
  ) {
    return 'last_7_days';
  }

  if (
    normalized.posted_date_from === formatDateInputValue(last30) &&
    normalized.posted_date_to === todayValue
  ) {
    return 'last_30_days';
  }

  if (
    normalized.posted_date_from === formatDateInputValue(monthStart) &&
    normalized.posted_date_to === todayValue
  ) {
    return 'this_month';
  }

  return 'custom';
}

export function getDatePresetRange(preset, referenceDate = new Date()) {
  const today = startOfToday(referenceDate);

  if (preset === 'any_time') {
    return {
      posted_date_from: '',
      posted_date_to: '',
    };
  }

  if (preset === 'today') {
    const value = formatDateInputValue(today);
    return {
      posted_date_from: value,
      posted_date_to: value,
    };
  }

  if (preset === 'last_7_days') {
    const start = new Date(today);
    start.setDate(today.getDate() - 6);
    return {
      posted_date_from: formatDateInputValue(start),
      posted_date_to: formatDateInputValue(today),
    };
  }

  if (preset === 'last_30_days') {
    const start = new Date(today);
    start.setDate(today.getDate() - 29);
    return {
      posted_date_from: formatDateInputValue(start),
      posted_date_to: formatDateInputValue(today),
    };
  }

  if (preset === 'this_month') {
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
    return {
      posted_date_from: formatDateInputValue(monthStart),
      posted_date_to: formatDateInputValue(today),
    };
  }

  return {
    posted_date_from: '',
    posted_date_to: '',
  };
}

export function getDateValidationDetails(query) {
  const normalized = normalizeQueryForSubmit(query || {});

  const invalidDateFields = ['posted_date_from', 'posted_date_to'].filter(field => (
    normalized[field] && !parseCalendarDate(normalized[field])
  ));
  if (invalidDateFields.length > 0) {
    return {
      message: `Posting dates must be valid calendar dates from ${MIN_CALENDAR_DATE} to ${MAX_CALENDAR_DATE}.`,
      fields: invalidDateFields,
    };
  }

  if (
    normalized.posted_date_from &&
    normalized.posted_date_to &&
    normalized.posted_date_from > normalized.posted_date_to
  ) {
    return {
      message: 'Date from must be on or before date to.',
      fields: ['posted_date_from', 'posted_date_to'],
    };
  }

  const invalidExperienceFields = [
    normalized.experience_years_from && !isNonNegativeIntegerString(normalized.experience_years_from)
      ? 'experience_years_from' : null,
    normalized.experience_years_to && !isNonNegativeIntegerString(normalized.experience_years_to)
      ? 'experience_years_to' : null,
  ].filter(Boolean);
  if (invalidExperienceFields.length > 0) {
    return {
      message: 'Experience filters must use whole numbers greater than or equal to 0.',
      fields: invalidExperienceFields,
    };
  }

  if (
    normalized.experience_years_from && normalized.experience_years_to
  ) {
    const fromYears = Number(normalized.experience_years_from);
    const toYears = Number(normalized.experience_years_to);

    if (Number.isFinite(fromYears) && Number.isFinite(toYears) && fromYears > toYears) {
      return {
        message: 'Experience from must be on or before experience to.',
        fields: ['experience_years_from', 'experience_years_to'],
      };
    }
  }

  return { message: '', fields: [] };
}

export function getDateValidationError(query) {
  return getDateValidationDetails(query).message;
}
