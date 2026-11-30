import { describe, expect, it } from 'vitest';
import {
  CompanyListPayloadError,
  CompanyLookupPayloadError,
  decodeCompanyListResponse,
  decodeCompanyLookupResponse,
} from './companyListResponse';

const company = { id: 'company-a', name: '公司 Alpha', company_id: 'native-a',
  industry: 'Technology', location: 'Hong Kong', ai_description: 'Saved description' };
const list = (items = [company]) => ({ items, total: items.length, total_pages: items.length ? 1 : 0 });

describe('Company list response acceptance', () => {
  it('accepts lookup rows with exact distinct identities, nullable location and future metadata', () => {
    const payload = {
      items: [
        { id: 'lookup/中文-a', name: 'Same display', location: null, future: { revision: 2 } },
        { id: 'lookup/中文-b', name: 'Same display', location: 'Hong Kong' },
      ],
    };
    expect(decodeCompanyLookupResponse(payload)).toBe(payload);
    expect(payload.items[0].future).toEqual({ revision: 2 });
  });

  it('rejects a repeated lookup identity at its second occurrence without repairing rows', () => {
    const payload = { items: [
      { id: 'lookup-a', name: 'Alpha', location: null },
      { id: 'lookup-a', name: 'Different Alpha', location: 'Kowloon' },
    ] };
    expect(() => decodeCompanyLookupResponse(payload)).toThrow(CompanyLookupPayloadError);
    try { decodeCompanyLookupResponse(payload); } catch (error) {
      expect(error.path).toBe('$.items[1].id');
    }
    expect(payload.items[1].name).toBe('Different Alpha');
  });

  it('preserves real rows, order, nullable text, unconsumed metadata and future fields', () => {
    const payload = { ...list([company, { id: 'company-b', name: 'Beta', company_id: null,
      industry: null, location: null, ai_description: null, future: { evidence: true } }]),
    page: 1, page_size: 25, extra: { version: 2 } };
    expect(decodeCompanyListResponse(payload)).toBe(payload);
    expect(payload.items[0]).toBe(company);
  });

  it('accepts omitted optional text and leaves date validation with the evidence owner', () => {
    const payload = list([{ id: 'a', name: 'Alpha', ai_description: 'saved',
      ai_description_updated_at: '2026-02-30', updated_at: 'metadata only' }]);
    expect(decodeCompanyListResponse(payload)).toBe(payload);
  });

  it('accepts true empty and out-of-range empty responses for the existing page correction', () => {
    expect(decodeCompanyListResponse(list([])).items).toEqual([]);
    const outOfRange = { items: [], total: 26, total_pages: 2, page: 3, page_size: 25 };
    expect(decodeCompanyListResponse(outOfRange)).toBe(outOfRange);
  });

  it('does not require count and row reads to be one database snapshot', () => {
    const payload = { ...list(), total: 0, total_pages: 0 };
    expect(decodeCompanyListResponse(payload)).toBe(payload);
  });

  it('rejects repeated row identity at its second occurrence without accepting ambiguous saved evidence', () => {
    const payload = list([company, { ...company, id: 'other', name: 'Other' },
      { ...company, name: 'Different Company', company_id: 'different-source', ai_description: 'Different saved evidence' }]);
    expect(() => decodeCompanyListResponse(payload)).toThrow(CompanyListPayloadError);
    try { decodeCompanyListResponse(payload); } catch (error) { expect(error.path).toBe('$.items[2].id'); }
    expect(payload.items[2].ai_description).toBe('Different saved evidence');
  });

  it('preserves equal names and source identifiers when exact opaque row IDs differ', () => {
    const payload = list([company, { ...company, id: 'COMPANY-A' }]);
    expect(decodeCompanyListResponse(payload)).toBe(payload);
    expect(payload.items[1].id).toBe('COMPANY-A');
  });

  it.each([null, undefined, [], 'response', 0])('rejects an unusable envelope %j', payload => {
    expect(() => decodeCompanyListResponse(payload)).toThrow(CompanyListPayloadError);
  });

  it.each([null, undefined, {}, 'rows', false])('rejects an unusable items container %j', items => {
    expect(() => decodeCompanyListResponse({ ...list(), items })).toThrow(CompanyListPayloadError);
  });

  it.each(['total', 'total_pages'])('requires an actual nonnegative safe integer for %s', field => {
    for (const value of [null, undefined, '1', false, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => decodeCompanyListResponse({ ...list(), [field]: value })).toThrow(CompanyListPayloadError);
    }
  });

  it.each([null, [], 'row', false])('rejects an unusable row %j without dropping it', row => {
    expect(() => decodeCompanyListResponse(list([company, row]))).toThrow(CompanyListPayloadError);
  });

  it.each(['id', 'name'])('requires a usable %s for each row', field => {
    for (const value of [undefined, null, '', ' \t\n', {}, 1, false]) {
      expect(() => decodeCompanyListResponse(list([{ ...company, [field]: value }]))).toThrow(CompanyListPayloadError);
    }
  });

  it.each(['company_id', 'industry', 'location', 'ai_description'])('rejects non-string optional %s', field => {
    for (const value of [{}, [], 1, true]) {
      const decode = () => decodeCompanyListResponse(list([company, { ...company, id: 'company-b', [field]: value }]));
      expect(decode).toThrow(CompanyListPayloadError);
      try { decode(); } catch (error) { expect(error.path).toBe(`$.items[1].${field}`); }
    }
    for (const value of [undefined, null, '', ' \ufeff ']) {
      const payload = list([{ ...company, [field]: value }]);
      expect(decodeCompanyListResponse(payload)).toBe(payload);
    }
  });
});
