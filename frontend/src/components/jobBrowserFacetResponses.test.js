import { describe, expect, it } from 'vitest';
import {
  JobBrowserFacetPayloadError,
  decodeJobBrowserFacetResponse,
} from './jobBrowserFacetResponses';

const option = (id, overrides = {}) => ({ id, label: `Label ${id}`, count: 0, ...overrides });
const facets = (overrides = {}) => ({
  sources: [option('jobsdb', { label: 'JobsDB', count: 2 })],
  employment_types: [option('full_time', { label: 'Full-time', order: 1 })],
  source_classifications: [option('jobsdb:tech', {
    label: 'Technology', parent_id: null, level: 'root', source: 'jobsdb', path: 'Technology',
    is_selectable: true,
  })],
  ...overrides,
});

describe('Job Browser facet response acceptance', () => {
  it('preserves original arrays, opaque IDs, order and future metadata', () => {
    const payload = facets({
      sources: [option('JobsDB/中文', { label: 'Same display', count: 0, future: { revision: 2 } }),
        option('manual', { label: 'Same display', count: 3 })],
      employment_types: [],
      source_classifications: [],
      page: 1,
    });
    expect(decodeJobBrowserFacetResponse(payload)).toBe(payload);
    expect(payload.sources[0].id).toBe('JobsDB/中文');
    expect(payload.sources[0].future).toEqual({ revision: 2 });
  });

  it('accepts valid empty families and zero-count options', () => {
    const payload = facets({ sources: [], employment_types: [], source_classifications: [] });
    expect(decodeJobBrowserFacetResponse(payload)).toBe(payload);
  });

  it.each(['sources', 'employment_types', 'source_classifications'])(
    'rejects duplicate exact IDs within %s at the second row',
    family => {
      const payload = facets({ [family]: [option('same'), option('same', { label: 'Other' })] });
      expect(() => decodeJobBrowserFacetResponse(payload)).toThrow(JobBrowserFacetPayloadError);
      try { decodeJobBrowserFacetResponse(payload); } catch (error) {
        expect(error.path).toBe(`$.${family}[1].id`);
      }
    },
  );

  it.each([
    ['null envelope', null, '$'],
    ['missing family', { sources: [], employment_types: [] }, '$.source_classifications'],
    ['invalid count', facets({ sources: [option('jobsdb', { count: '2' })] }), '$.sources[0].count'],
    ['invalid label', facets({ sources: [option('jobsdb', { label: '  ' })] }), '$.sources[0].label'],
    ['invalid order', facets({ employment_types: [option('full_time', { order: -1 })] }), '$.employment_types[0].order'],
    ['invalid hierarchy metadata', facets({ source_classifications: [option('jobsdb:tech', { parent_id: 1 })] }), '$.source_classifications[0].parent_id'],
    ['invalid selectable flag', facets({ source_classifications: [option('jobsdb:tech', { is_selectable: 'yes' })] }), '$.source_classifications[0].is_selectable'],
  ])('rejects %s without repairing the payload', (_label, payload, path) => {
    expect(() => decodeJobBrowserFacetResponse(payload)).toThrow(JobBrowserFacetPayloadError);
    try { decodeJobBrowserFacetResponse(payload); } catch (error) { expect(error.path).toBe(path); }
  });
});
