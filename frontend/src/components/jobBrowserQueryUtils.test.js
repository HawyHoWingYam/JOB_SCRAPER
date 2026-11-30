import { describe, expect, it } from 'vitest';
import { countPendingQueryChanges, getDateValidationDetails, getDateValidationError, queriesAreEqual } from './jobBrowserQueryUtils';

describe('complete pending query changes', () => {
  it.each([
    ['search_query', 'Python'], ['source_site', 'manual'], ['location', 'Hong Kong'],
    ['region', 'Hong Kong Island'], ['district', 'Central'],
    ['source_classification_ids', ['jobsdb:software']], ['employment_type', 'Full-time'],
    ['employment_type_codes', ['full_time']], ['skill_ids', ['skill-python']],
    ['skills', ['Python']], ['technology_ids', ['technology-web']],
    ['skill_category_ids', ['category-language']], ['posted_date_from', '2026-10-01'],
    ['posted_date_to', '2026-10-10'], ['experience_years_from', '0'],
    ['experience_years_to', '5'], ['salary_min', 0], ['salary_max', 10000],
  ])('counts a supported %s change in both directions', (field, value) => {
    expect(countPendingQueryChanges({}, { [field]: value })).toBe(1);
    expect(countPendingQueryChanges({ [field]: value }, {})).toBe(1);
    expect(queriesAreEqual({}, { [field]: value })).toBe(false);
  });

  it.each([
    [{ posted_date_from: '2026-10-01', posted_date_to: '2026-10-10' }],
    [{ experience_years_from: 0, experience_years_to: 5 }],
    [{ salary_min: 0, salary_max: 10000 }],
  ])('counts both endpoints as one logical range %j', range => {
    expect(countPendingQueryChanges({}, range)).toBe(1);
    expect(countPendingQueryChanges(range, {})).toBe(1);
  });

  it('preserves normalized equivalence, zero and compatibility-list values', () => {
    const left = { source_site: ' JobsDB ', location: ' Hong Kong ', salary_min: 0,
      salary_max: '0000', skills: ' Python ', technology_ids: [' web '],
      skill_category_ids: [' language '], employment_type_codes: [' full_time '] };
    const right = { source_site: 'jobsdb', location: 'Hong Kong', salary_min: '0',
      salary_max: 0, skills: ['Python'], technology_ids: ['web'],
      skill_category_ids: ['language'], employment_type_codes: ['full_time'] };
    expect(countPendingQueryChanges(left, right)).toBe(0);
    expect(queriesAreEqual(left, right)).toBe(true);
    expect(countPendingQueryChanges(left, { ...right, salary_min: '', salary_max: '' })).toBe(1);
  });

  it('keeps array ordering meaningful and ignores unsupported metadata', () => {
    expect(countPendingQueryChanges({ skills: ['Python', 'React'] }, { skills: ['React', 'Python'] })).toBe(1);
    expect(countPendingQueryChanges({ future: 'old' }, { future: 'new' })).toBe(0);
    expect(queriesAreEqual({ future: 'old' }, { future: 'new' })).toBe(true);
  });

  it('counts a complete mixed query without double-counting its three ranges', () => {
    expect(countPendingQueryChanges({}, { search_query: 'Python', source_site: 'manual',
      location: 'Hong Kong', region: 'Hong Kong Island', district: 'Central',
      source_classification_ids: ['manual:software'], employment_type: 'Full-time',
      employment_type_codes: ['full_time'], skill_ids: ['skill-python'], skills: ['Python'],
      technology_ids: ['web'], skill_category_ids: ['language'],
      posted_date_from: '2026-10-01', posted_date_to: '2026-10-10',
      experience_years_from: 0, experience_years_to: 5, salary_min: 0, salary_max: 10000,
    })).toBe(15);
  });
});

describe('Job Browser range validation details', () => {
  it.each(['10000-01-01', '0000-01-01', '2026-02-30', '1900-02-29', '2026-13-01', '2026-00-01', '2026-01-00', 'bad-date', '2026-01-01T00:00:00'])('rejects invalid calendar endpoint %s before range order', value => {
    expect(getDateValidationDetails({ posted_date_from: value, posted_date_to: '0001-01-01' })).toEqual({
      message: 'Posting dates must be valid calendar dates from 0001-01-01 to 9999-12-31.',
      fields: ['posted_date_from'],
    });
  });

  it('identifies both malformed dates before experience validation', () => {
    expect(getDateValidationDetails({ posted_date_from: '1900-02-29', posted_date_to: '10000-01-01', experience_years_from: '2.5' })).toEqual({
      message: 'Posting dates must be valid calendar dates from 0001-01-01 to 9999-12-31.',
      fields: ['posted_date_from', 'posted_date_to'],
    });
  });

  it.each(['0001-01-01', '0099-12-31', '0100-01-01', '2000-02-29', '2024-02-29', '9999-12-31'])('accepts the inclusive calendar day %s', value => {
    expect(getDateValidationDetails({ posted_date_from: value, posted_date_to: value })).toEqual({ message: '', fields: [] });
  });

  it('keeps open bounds, blank normalization and the message compatibility API', () => {
    expect(getDateValidationDetails({ posted_date_from: ' 0001-01-01 ', posted_date_to: ' ' })).toEqual({ message: '', fields: [] });
    expect(getDateValidationDetails({ posted_date_to: '9999-12-31' })).toEqual({ message: '', fields: [] });
    expect(getDateValidationError({ posted_date_to: '10000-01-01' })).toBe('Posting dates must be valid calendar dates from 0001-01-01 to 9999-12-31.');
  });

  it('associates reversed inclusive date ranges with both endpoints and keeps the string API', () => {
    const query = { posted_date_from: '2026-10-09', posted_date_to: '2026-10-08' };
    expect(getDateValidationDetails(query)).toEqual({
      message: 'Date from must be on or before date to.',
      fields: ['posted_date_from', 'posted_date_to'],
    });
    expect(getDateValidationError(query)).toBe('Date from must be on or before date to.');
  });

  it('identifies only non-integer experience fields and accepts zero', () => {
    expect(getDateValidationDetails({ experience_years_from: '2.5', experience_years_to: '8' })).toEqual({
      message: 'Experience filters must use whole numbers greater than or equal to 0.',
      fields: ['experience_years_from'],
    });
    expect(getDateValidationDetails({ experience_years_from: '0', experience_years_to: '0' })).toEqual({
      message: '', fields: [],
    });
  });

  it('reports both reversed experience endpoints after date validation passes', () => {
    expect(getDateValidationDetails({
      posted_date_from: '2026-10-08', posted_date_to: '2026-10-08',
      experience_years_from: '5', experience_years_to: '3',
    })).toEqual({
      message: 'Experience from must be on or before experience to.',
      fields: ['experience_years_from', 'experience_years_to'],
    });
  });
});
