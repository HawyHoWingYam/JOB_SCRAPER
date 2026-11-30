import { expect, it } from 'vitest';
import { decodeJobBrowserResults } from './jobBrowserResponses';

const rows = [{ id: 'opaque/Job 中文:1', job_id: 'same-legacy', title: 'Same', company_name: 'Same' },
  { id: 'opaque/Job 中文:2', job_id: 'same-legacy', title: 'Same', company_name: 'Same' }];
it('preserves original distinct internal identities, order and all metadata despite equal display or legacy fields', () => {
  const result = { jobs: rows, total: 2, total_pages: 1, result_kind: 'ranked', extra: { future: true } };
  const original = JSON.stringify(result);
  expect(decodeJobBrowserResults(result)).toBe(result);
  expect(result.jobs).toBe(rows); expect(JSON.stringify(result)).toBe(original);
});
it.each([null, [], {}, { jobs: null }, { jobs: {} }, { jobs: [null] }, { jobs: [[]] },
  { jobs: [{}] }, { jobs: [{ id: 1 }] }, { jobs: [{ id: '' }] }, { jobs: [{ id: ' ' }] },
  { jobs: [rows[0], { ...rows[1], id: rows[0].id }] },
])('rejects the whole unavailable or ambiguous identity envelope: %j', result => {
  const original = JSON.stringify(result);
  expect(() => decodeJobBrowserResults(result)).toThrow('Job results response is unavailable.');
  expect(JSON.stringify(result)).toBe(original);
});
it('accepts empty and out-of-range identity pages without altering their pagination evidence', () => {
  for (const total of [0, 25]) {
    const result = { jobs: [], total, page: 3, total_pages: total ? 2 : 0 };
    expect(decodeJobBrowserResults(result)).toBe(result);
  }
});

it('preserves full, legacy and empty result metadata including null scope fallback', () => {
  const scope = { layers: [{ client_id: 'opaque/layer 中文', text_expression: 'Python',
    structured_filters: { salary_min: 0, source_site: 'jobsdb', skill_ids: ['skill/python'] }, extra: true }] };
  for (const result of [
    { jobs: rows, total: 2, total_pages: 1 },
    { jobs: [], total: 0, total_pages: 0, applied_scope: null },
    { jobs: [], total: 25, total_pages: 2, page: 3, page_size: 24 },
    { jobs: rows, total: 2, total_pages: 1, page: 1, page_size: 24,
      result_kind: 'ranked', result_limit: 1000, ranked_candidate_count: 2,
      export_max_rows: 10000, applied_scope: scope, extra: { future: true } },
    { jobs: rows, total: 2, total_pages: 1, result_kind: 'exhaustive',
      result_limit: null, ranked_candidate_count: null, applied_scope: { layers: [] } },
  ]) {
    const original = JSON.stringify(result);
    expect(decodeJobBrowserResults(result)).toBe(result);
    expect(JSON.stringify(result)).toBe(original);
  }
});

it.each([
  { total: 25, total_pages: 1, page_size: 24 },
  { total: 25, total_pages: 3, page_size: 24 },
  { page_size: 1, total_pages: 2 },
  { page: 2, page_size: 24 },
  { result_kind: 'ranked', result_limit: 1 },
  { result_kind: 'ranked', ranked_candidate_count: 1 },
])('rejects typed but contradictory page and ranking evidence: %j', patch => {
  const result = { jobs: rows, total: 2, total_pages: 1, ...patch };
  const original = JSON.stringify(result);
  expect(() => decodeJobBrowserResults(result)).toThrow('Job results response is unavailable.');
  expect(JSON.stringify(result)).toBe(original);
});

it('preserves sparse, legacy, exhaustive fallback and correctable empty pages', () => {
  for (const result of [
    { jobs: rows, total: 25, total_pages: 2, page_size: 24, page: 1 },
    { jobs: [], total: 25, total_pages: 2, page_size: 24, page: 3 },
    { jobs: [], total: 0, total_pages: 0, page_size: 24, page: 3 },
    { jobs: rows, total: 2, total_pages: 1, result_kind: 'ranked' },
    { jobs: rows, total: 2, total_pages: 1, result_kind: 'ranked', result_limit: null, ranked_candidate_count: null },
    { jobs: rows, total: 2, total_pages: 1, result_kind: 'exhaustive', result_limit: 1, ranked_candidate_count: 0 },
    { jobs: rows, total: Number.MAX_SAFE_INTEGER, page_size: 3, total_pages: 3002399751580331 },
  ]) expect(decodeJobBrowserResults(result)).toBe(result);
});

it.each([
  { total: undefined }, { total: null }, { total: {} }, { total: '2' },
  { total: -1 }, { total: 1.5 }, { total: Number.MAX_SAFE_INTEGER + 1 },
  { total_pages: undefined }, { total_pages: null }, { total_pages: [] },
  { total_pages: '1' }, { total_pages: -1 }, { total_pages: 0.5 },
  { total_pages: Number.MAX_SAFE_INTEGER + 1 }, { total_pages: 0 },
  { total: 0, jobs: [] }, { total: 0 }, { total: 1 },
  { page: null }, { page: 0 }, { page: '1' }, { page: 1.5 },
  { page_size: null }, { page_size: 0 }, { page_size: '24' },
  { result_kind: null }, { result_kind: 'future' }, { result_kind: {} },
  { export_max_rows: 0 }, { export_max_rows: '10000' }, { export_max_rows: null },
  { result_limit: 0 }, { result_limit: -1 }, { result_limit: 1.5 },
  { ranked_candidate_count: -1 }, { ranked_candidate_count: '2' },
  { applied_scope: {} }, { applied_scope: [] }, { applied_scope: { layers: {} } },
  { applied_scope: { layers: [null] } },
  { applied_scope: { layers: [{ client_id: 'a', text_expression: 'Python', structured_filters: [] }] } },
  { applied_scope: { layers: [{ client_id: 'a', text_expression: 'Python', structured_filters: { skill_ids: {} } }] } },
  { applied_scope: { layers: [
    { client_id: 'same', text_expression: 'Python', structured_filters: {} },
    { client_id: 'same', text_expression: 'Go', structured_filters: {} },
  ] } },
])('rejects malformed result metadata without committing or repairing it: %j', patch => {
  const result = { jobs: rows, total: 2, total_pages: 1, ...patch };
  const original = JSON.stringify(result);
  expect(() => decodeJobBrowserResults(result)).toThrow('Job results response is unavailable.');
  expect(JSON.stringify(result)).toBe(original);
});
