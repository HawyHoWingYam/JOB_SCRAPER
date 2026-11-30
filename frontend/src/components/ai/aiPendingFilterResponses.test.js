import { describe, expect, it } from 'vitest';
import {
  AIPendingFilterPayloadError,
  decodeAIPendingFilterOptions,
} from './aiPendingFilterResponses';

const legacy = () => ({
  sources: [
    {
      source_site: 'jobsdb',
      classifications: [{ name: 'Information Technology', subclassifications: ['Security'] }],
    },
  ],
});

const complete = () => ({
  sources: [
    {
      source_site: 'jobsdb',
      classification_paths: [{
        nodes: [
          { id: 'jobsdb:1', name: 'Technology', source_position: 0 },
          { id: 'jobsdb:2', name: 'Security', source_position: 1 },
        ],
      }],
      classifications: [{
        id: 'jobsdb:1',
        source_site: 'jobsdb',
        name: 'Technology',
        subclassifications: ['Security'],
        subclassification_options: [{
          id: 'jobsdb:2',
          source_site: 'jobsdb',
          name: 'Security',
          breadcrumb: 'Technology / Security',
        }],
      }],
    },
  ],
});

describe('decodeAIPendingFilterOptions', () => {
  it('preserves empty, legacy partial, complete and extra response data', () => {
    for (const payload of [
      { sources: [] },
      legacy(),
      { ...complete(), extra: { retained: true } },
    ]) {
      const original = JSON.stringify(payload);
      expect(decodeAIPendingFilterOptions(payload)).toBe(payload);
      expect(JSON.stringify(payload)).toBe(original);
    }
  });

  it.each([
    [null, '$'],
    [{}, '$.sources'],
    [{ sources: {} }, '$.sources'],
    [{ sources: [null] }, '$.sources[0]'],
    [{ sources: [{ source_site: '' }] }, '$.sources[0].source_site'],
    [{ sources: [{ source_site: 'jobsdb', classifications: {} }] }, '$.sources[0].classifications'],
    [{ sources: [{ source_site: 'jobsdb', classifications: [null] }] }, '$.sources[0].classifications[0]'],
    [{ sources: [{ source_site: 'jobsdb', classifications: [{ subclassifications: {} }] }] }, '$.sources[0].classifications[0].subclassifications'],
    [{ sources: [{ source_site: 'jobsdb', classification_paths: [{ nodes: [null] }] }] }, '$.sources[0].classification_paths[0].nodes[0]'],
    [{ sources: [{ source_site: 'jobsdb', classifications: [{ subclassification_options: [null] }] }] }, '$.sources[0].classifications[0].subclassification_options[0]'],
  ])('rejects malformed filter choices at %s', (payload, path) => {
    const original = JSON.stringify(payload);
    let error;
    try {
      decodeAIPendingFilterOptions(payload);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(AIPendingFilterPayloadError);
    expect(error.path).toBe(path);
    expect(JSON.stringify(payload)).toBe(original);
  });
});
