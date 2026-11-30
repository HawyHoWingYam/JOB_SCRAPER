import { describe, expect, it } from 'vitest';
import { createEmptyJobBrowserLayer, normalizeScopeForSubmit } from './jobBrowserScopeUtils';
import { isStoredJobBrowserScope } from './jobBrowserStoredScope';

const layer = () => ({ client_id: 'root', text_expression: ' Python ', structured_filters: {} });

describe('complete persisted search criteria', () => {
  it('accepts every current filter shape, zero, nullable values and extra metadata without mutation', () => {
    const filters = createEmptyJobBrowserLayer().structured_filters;
    const scope = { future: true, layers: [{ ...layer(), future: 'metadata', structured_filters: {
      ...filters, source_site: 'JobsDB', location: null, salary_min: 0,
      experience_years_from: ' 2 ', skill_ids: ['unavailable-but-retained-id'],
      posted_date_from: '2026-10-01', posted_date_to: '2026-10-07',
    } }, { ...layer(), client_id: 'second', text_expression: ' SQL ' }] };
    const before = JSON.stringify(scope);
    expect(isStoredJobBrowserScope(scope)).toBe(true); expect(JSON.stringify(scope)).toBe(before);
    expect(normalizeScopeForSubmit(scope).layers.map(row => [row.client_id, row.text_expression])).toEqual([['root', 'Python'], ['second', 'SQL']]);
  });

  it('keeps explicit empty criteria and draft validation owned by existing controls/API', () => {
    expect(isStoredJobBrowserScope({ layers: [] })).toBe(true);
    expect(isStoredJobBrowserScope({ layers: [{ ...layer(), structured_filters: {
      salary_min: '-1', salary_max: 'review me', posted_date_from: 'bad-date',
      posted_date_to: null, skill_ids: null,
    } }] })).toBe(true);
  });

  it.each([null, [], {}, { layers: {} }, { layers: [null] }, { layers: [1] }])('rejects unusable envelope/layers %j', scope => {
    expect(isStoredJobBrowserScope(scope)).toBe(false);
  });

  it.each(['client_id', 'text_expression', 'structured_filters'])('rejects missing or wrongly typed layer %s', key => {
    for (const value of [undefined, null, 1, []]) {
      expect(isStoredJobBrowserScope({ layers: [{ ...layer(), [key]: value }] })).toBe(false);
    }
  });

  it('rejects duplicate/blank IDs without rewriting layer identity', () => {
    expect(isStoredJobBrowserScope({ layers: [layer(), { ...layer(), text_expression: 'SQL' }] })).toBe(false);
    expect(isStoredJobBrowserScope({ layers: [{ ...layer(), client_id: ' \t ' }] })).toBe(false);
  });

  it.each([
    { unknown_filter: 'value' }, { skill_ids: {} }, { skill_ids: 'python' },
    { skill_ids: ['python', 1] }, { skill_ids: [''] }, { location: 1 },
    { source_site: 'unsupported' }, { salary_min: Infinity }, { salary_max: {} },
  ])('rejects criteria that normalization would lose or cannot submit intact: %j', structured_filters => {
    expect(isStoredJobBrowserScope({ layers: [{ ...layer(), structured_filters }] })).toBe(false);
  });
});
