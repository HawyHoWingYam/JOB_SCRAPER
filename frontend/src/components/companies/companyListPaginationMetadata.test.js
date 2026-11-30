import { expect, it } from 'vitest';
import { CompanyListPayloadError, decodeCompanyListResponse, decodeCompanyLookupResponse } from './companyListResponse';

const row = { id: 'company/中文', name: 'Same display', ai_description: 'Saved 中文 evidence', extra: { revision: 1 } };
const base = { items: [row], total: 30, total_pages: 2, page: 1, page_size: 25 };
const freeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
const invalid = [
  ['positive count without pages', { ...base, total_pages: 0 }, '$.total_pages'],
  ['zero count with positive pages', { ...base, items: [], total: 0 }, '$.total_pages'],
  ['wrong derived page count', { ...base, total_pages: 1 }, '$.total_pages'],
  ['inflated derived page count', { ...base, total_pages: 3 }, '$.total_pages'],
  ['page capacity smaller than rows', { ...base, items: [row, { ...row, id: 'other' }], page_size: 1, total_pages: 30 }, '$.items'],
  ['max-safe derived pages off by one', { ...base, total: Number.MAX_SAFE_INTEGER, page_size: 2, total_pages: 4503599627370495 }, '$.total_pages'],
  ...['page', 'page_size'].flatMap(key => [undefined, null, 0, -1, 1.5, '25', true, {}, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]
    .map((value, index) => [`supplied ${key} invalid ${index}`, { ...base, [key]: value }, `$.${key}`])),
];
it.each(invalid)('rejects %s without repairing the original response', (_label, value, path) => {
  freeze(value); expect(() => decodeCompanyListResponse(value)).toThrow(CompanyListPayloadError);
  try { decodeCompanyListResponse(value); } catch (error) { expect(error.path).toBe(path); }
});

it.each([
  ['legacy omitted page metadata', { items: [row], total: 30, total_pages: 2 }],
  ['sparse accepted page', base],
  ['empty out-of-range page', { ...base, items: [], page: 999 }],
  ['correctable zero at old page', { ...base, items: [], total: 0, total_pages: 0, page: 999 }],
  ['separate later zero count with previously read rows', { ...base, total: 0, total_pages: 0 }],
  ['nonempty page beyond separately read later count', { ...base, page: 3, total: 1, total_pages: 1 }],
  ['rows exceed separately read later count', { ...base, items: [row, { ...row, id: 'other' }], total: 1, total_pages: 1 }],
  ['max-safe exact ceiling', { ...base, total: Number.MAX_SAFE_INTEGER, page_size: 2, total_pages: 4503599627370496 }],
  ['max-safe page size', { ...base, total: Number.MAX_SAFE_INTEGER, page_size: Number.MAX_SAFE_INTEGER, total_pages: 1 }],
  ['max-safe empty page', { ...base, items: [], page: Number.MAX_SAFE_INTEGER }],
])('preserves %s with original row/object/order evidence', (_label, value) => {
  freeze(value); expect(decodeCompanyListResponse(value)).toBe(value);
  if (value.items.length) expect(value.items[0]).toBe(row);
});

it('keeps Manual lookup row acceptance independent from full-list pagination', () => {
  const value = freeze({ items: [{ id: 'lookup', name: 'Lookup 中文', location: null }], page: 0, total_pages: 'unused' });
  expect(decodeCompanyLookupResponse(value)).toBe(value);
});
