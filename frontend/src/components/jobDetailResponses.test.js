import { describe, expect, it } from 'vitest';
import fixture from '../fixtures/job_intelligence_product_surfaces.json';
import { decodeJobDetail, decodeJobRecommendations } from './jobDetailResponses';

const job = fixture.job_detail;
const related = { source_job_id: job.id, result_source: 'future_ranking', recommendations: [
  { id: 'target', title: '', location: null, reason: null, extra: { kept: true } },
] };

describe('Job Detail consumed read contracts', () => {
  it('preserves product fields, optional unavailable states and unknown metadata unchanged', () => {
    const data = { ...job, description: null, location: null, ai_summary: null, employment_types: [],
      source_classification_paths: [], source_employment_labels: [], skill_state: null,
      job_intelligence_availability: undefined, origin: 'future_origin', extra: { kept: true } };
    expect(decodeJobDetail(data, job.id, 'request')).toBe(data);
    expect(decodeJobDetail({ id: 'opaque-id', title: '' }, 'opaque-id', 'request'))
      .toEqual({ id: 'opaque-id', title: '' });
  });

  it.each([
    null, [], {}, { ...job, id: 'different-job' }, { ...job, title: { bad: true } },
    { ...job, company_name: {} }, { ...job, location: 123 }, { ...job, ai_summary: [] },
    { ...job, manual_editable: 'false' }, { ...job, manual_editable: true, company_id: null },
    { ...job, employment_types: [null] }, { ...job, employment_types: [{ code: 'full_time', label: {} }] },
    { ...job, source_classification_paths: [null] }, { ...job, source_employment_labels: [null] },
    { ...job, source_employment_labels: [{ id: 'label', raw_label: {} }] },
    { ...job, skill_state: { skills: [{ name: {} }] } },
  ])('rejects incompatible detail without inventing an HTTP status: %j', data => {
    try {
      decodeJobDetail(data, job.id, 'original-id');
      throw new Error('Expected rejected read');
    } catch (error) {
      expect(error).toMatchObject({ code: 'INVALID_RESPONSE', requestId: 'original-id',
        message: 'Job details could not be read. Try again.' });
      expect(error.status).toBeUndefined();
    }
  });

  it.each([
    ['employment type code', {
      employment_types: [job.employment_types[0], { ...job.employment_types[1], code: job.employment_types[0].code }],
    }],
    ['source classification path id', {
      source_classification_paths: [job.source_classification_paths[0], { ...job.source_classification_paths[0] }],
    }],
    ['source employment label id', {
      source_employment_labels: [job.source_employment_labels[0], { ...job.source_employment_labels[1], id: job.source_employment_labels[0].id }],
    }],
  ])('rejects duplicate nested %s identity and preserves the request diagnostic', (_label, override) => {
    expect(() => decodeJobDetail({ ...job, ...override }, job.id, 'nested-identity-request'))
      .toThrow(expect.objectContaining({
        code: 'INVALID_RESPONSE',
        requestId: 'nested-identity-request',
        message: 'Job details could not be read. Try again.',
      }));
  });

  it('keeps distinct opaque nested identities and duplicate display labels compatible', () => {
    const data = {
      ...job,
      employment_types: [
        { ...job.employment_types[0], label: 'Shared label' },
        { ...job.employment_types[1], label: 'Shared label' },
      ],
      source_classification_paths: [
        job.source_classification_paths[0],
        { ...job.source_classification_paths[0], id: 'opaque-second-path' },
      ],
      source_employment_labels: [
        { ...job.source_employment_labels[0], raw_label: 'Shared label' },
        { ...job.source_employment_labels[1], id: 'opaque-second-label', raw_label: 'Shared label' },
      ],
    };
    expect(decodeJobDetail(data, job.id, 'nested-identity-request')).toBe(data);
  });

  it('preserves an actual empty list, unknown string ranking, nullable fields and extra metadata', () => {
    expect(decodeJobRecommendations(related, job.id, 'request')).toBe(related);
    const empty = { ...related, recommendations: [] };
    expect(decodeJobRecommendations(empty, job.id, 'request')).toBe(empty);
  });

  it.each([
    null, [], {}, { ...related, source_job_id: 'other-job' }, { ...related, result_source: {} },
    { ...related, recommendations: null }, { ...related, recommendations: {} },
    { ...related, recommendations: [null] },
    { ...related, recommendations: [{ id: ' ', title: 'Role' }] },
    { ...related, recommendations: [{ id: 'target', title: {} }] },
    { ...related, recommendations: [{ id: 'target', title: 'Role', reason: {} }] },
    { ...related, recommendations: [{ id: 'target', title: 'Role', employment_types: [null] }] },
    { ...related, recommendations: [related.recommendations[0], related.recommendations[0]] },
  ])('rejects incompatible recommendations with their own correlation: %j', data => {
    expect(() => decodeJobRecommendations(data, job.id, 'related-id')).toThrow(
      expect.objectContaining({ code: 'INVALID_RESPONSE', requestId: 'related-id',
        message: 'Related jobs could not be read. Try again.' }),
    );
  });
});
