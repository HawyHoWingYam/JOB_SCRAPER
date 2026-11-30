import { expect, it } from 'vitest';
import { decodeCompanyRunItems, decodeCompanyRunResponse } from './companyRunResponses';

const run = { id: 'run-a', status: 'completed_with_failures', total_items: 2, pending_items: 0, completed_items: 1, failed_items: 1 };
const item = { company_id: 'company-a', run_id: run.id, status: 'failed', error_message: 'Failed item evidence' };

it('returns original run data, neutral unknown status and optional legacy/date evidence unchanged', () => {
  const value = { ...run, status: 'future_status', mode: null, current_company_id: null, current_company_name: '',
    error_message: null, created_at: { unusableDate: true }, requested_limit: 'unused', web_search_enabled: false, future: [1] };
  expect(decodeCompanyRunResponse(value)).toBe(value);
  expect(decodeCompanyRunResponse(run, { runId: run.id })).toBe(run);
  expect(decodeCompanyRunResponse(null, { allowNull: true })).toBeNull();
});

it.each([null, undefined, [], {}, { ...run, id: '' }, { ...run, id: 1 }, { ...run, status: null },
  { ...run, status: {} }, { ...run, current_company_id: {} }, { ...run, current_company_name: [] },
  { ...run, error_message: {} }, { ...run, mode: [] }, { ...run, web_search_enabled: 'false' },
  { ...run, web_search_enabled: null }])('rejects an unusable exact run %j', payload => {
  expect(() => decodeCompanyRunResponse(payload, { runId: run.id })).toThrow(/status response is unavailable/);
});

it.each(['total_items', 'pending_items', 'completed_items', 'failed_items'])('requires actual safe integer %s', key => {
  for (const value of [undefined, null, -1, 0.5, '0', true, Number.MAX_SAFE_INTEGER + 1, NaN]) {
    expect(() => decodeCompanyRunResponse({ ...run, [key]: value })).toThrow();
  }
  const zero = { ...run, [key]: 0 };
  expect(decodeCompanyRunResponse(zero)).toBe(zero);
});

it('rejects wrong exact identity but accepts independently supplied counts without an arithmetic invariant', () => {
  expect(() => decodeCompanyRunResponse(run, { runId: 'another-run' })).toThrow();
  expect(() => decodeCompanyRunResponse(undefined, { allowNull: true })).toThrow();
  const independent = { ...run, total_items: 0, completed_items: 1 };
  expect(decodeCompanyRunResponse(independent)).toBe(independent);
});

it('returns complete original scoped items with nullable/omitted metadata and accepts genuine empty membership', () => {
  const items = [{ ...item, position: 'unused', started_at: {}, extra: true },
    { company_id: 'company-b', status: 'completed', error_message: null }];
  expect(decodeCompanyRunItems({ items }, run.id, ['company-a', 'company-b'])).toBe(items);
  const empty = [];
  expect(decodeCompanyRunItems({ items: empty }, run.id, ['company-a'])).toBe(empty);
});

it.each([null, {}, { items: null }, { items: {} }, { items: [item, null] }, { items: [item, item] },
  { items: [{ ...item, company_id: '' }] }, { items: [{ ...item, company_id: 1 }] },
  { items: [{ ...item, company_id: 'outside-company' }] }, { items: [{ ...item, run_id: 'another-run' }] },
  { items: [{ ...item, run_id: null }] },
  { items: [{ ...item, status: '' }] }, { items: [{ ...item, status: {} }] },
  { items: [{ ...item, error_message: {} }] }])('rejects the entire unusable item response %j', payload => {
  expect(() => decodeCompanyRunItems(payload, run.id, ['company-a'])).toThrow(/item response is unavailable/);
});
