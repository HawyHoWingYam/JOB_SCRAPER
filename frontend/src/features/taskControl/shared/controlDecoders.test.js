import { describe, expect, it } from 'vitest';
import {
  ControlPayloadError,
  decodeAutomationReview,
  decodeDispatchPreparation,
  decodeSourceClassifications,
} from './controlDecoders';

const classification = (id, label = 'Information Technology') => ({
  id,
  label,
  native_id: id.split(':')[1],
  active: true,
});

describe('decodeSourceClassifications identity contract', () => {
  it('preserves order for unique IDs, including equal labels', () => {
    const payload = {
      source_site: 'jobsdb',
      classifications: [
        classification('jobsdb:1'),
        classification('jobsdb:2'),
      ],
      future: { preserved: true },
    };

    expect(decodeSourceClassifications(payload)).toEqual({
      sourceSite: 'jobsdb',
      classifications: [
        { id: 'jobsdb:1', label: 'Information Technology', nativeId: '1', active: true },
        { id: 'jobsdb:2', label: 'Information Technology', nativeId: '2', active: true },
      ],
    });
    expect(payload.classifications.map(item => item.id)).toEqual(['jobsdb:1', 'jobsdb:2']);
  });

  it.each([
    ['adjacent', ['jobsdb:1', 'jobsdb:1']],
    ['non-adjacent', ['jobsdb:1', 'jobsdb:2', 'jobsdb:1']],
  ])('rejects %s duplicate IDs at the second occurrence', (_label, ids) => {
    const payload = {
      source_site: 'jobsdb',
      classifications: ids.map((id, index) => classification(id, `Category ${index}`)),
    };

    expect(() => decodeSourceClassifications(payload)).toThrow(ControlPayloadError);
    try {
      decodeSourceClassifications(payload);
    } catch (error) {
      expect(error.path).toBe(`$.classifications[${ids.lastIndexOf(ids[0])}].id`);
    }
  });
});

describe('decodeSourceClassifications activation contract', () => {
  it('preserves both boolean values and catalog order', () => {
    const payload = { source_site: 'jobsdb', classifications: [
      classification('jobsdb:1'),
      { ...classification('jobsdb:2'), active: false },
    ] };

    expect(decodeSourceClassifications(payload).classifications.map(item => item.active)).toEqual([true, false]);
  });

  it.each([
    ['missing', undefined], ['null', null], ['zero', 0], ['one', 1],
    ['true string', 'true'], ['false string', 'false'], ['array', []], ['object', {}],
  ])('rejects %s activation without committing a partially valid catalog', (_label, active) => {
    const payload = { source_site: 'jobsdb', classifications: [
      classification('jobsdb:1'),
      { ...classification('jobsdb:2'), active },
    ] };
    const before = JSON.stringify(payload);
    expect(() => decodeSourceClassifications(payload)).toThrow(ControlPayloadError);
    expect(() => decodeSourceClassifications(payload)).toThrow('$.classifications[1].active');
    expect(JSON.stringify(payload)).toBe(before);
  });
});

function reviewPayload(warnings = []) {
  return {
    input_fingerprint: 'a'.repeat(64),
    automation_id: null,
    authored_scope: {},
    resolved_scope: {},
    listing_workload: {},
    detail_preview: null,
    schedule_summary: {},
    readiness: {
      status: 'ready',
      checked_at: '2026-10-11T00:00:00Z',
      blocking_errors: [],
      capabilities: {},
    },
    warnings,
  };
}

describe('decodeAutomationReview diagnostics contract', () => {
  it('preserves valid warning order, context and response identity', () => {
    const payload = reviewPayload([
      { code: 'FIRST_WARNING', message: 'First warning', context: { source_site: 'jobsdb' } },
      { code: 'SECOND_WARNING', message: 'Second warning', context: {} },
    ]);

    const decoded = decodeAutomationReview(payload);

    expect(decoded.warnings).toEqual([
      { code: 'FIRST_WARNING', message: 'First warning', context: { source_site: 'jobsdb' } },
      { code: 'SECOND_WARNING', message: 'Second warning', context: {} },
    ]);
    expect(decoded.warnings.map((warning) => warning.code)).toEqual([
      'FIRST_WARNING',
      'SECOND_WARNING',
    ]);
  });

  it.each([
    ['null row', null, '$.warnings[0]'],
    ['scalar list', false, '$.warnings'],
    ['missing code', { message: 'Warning', context: {} }, '$.warnings[0].code'],
    ['empty message', { code: 'WARNING', message: '', context: {} }, '$.warnings[0].message'],
    ['array context', { code: 'WARNING', message: 'Warning', context: [] }, '$.warnings[0].context'],
    ['scalar context', { code: 'WARNING', message: 'Warning', context: 'source' }, '$.warnings[0].context'],
  ])('rejects malformed %s before the review can be committed', (_label, warning, path) => {
    const payload = reviewPayload([warning]);
    const before = JSON.stringify(payload);

    expect(() => decodeAutomationReview(payload)).toThrow(ControlPayloadError);
    expect(() => decodeAutomationReview(payload)).toThrow(path);
    expect(JSON.stringify(payload)).toBe(before);
  });

  it('applies the same strict diagnostic contract to readiness errors', () => {
    const payload = reviewPayload();
    payload.readiness.blocking_errors = [{ code: 'BLOCKED', message: 'Blocked', context: {} }];

    expect(decodeAutomationReview(payload).readiness.blockingErrors).toEqual([
      { code: 'BLOCKED', message: 'Blocked', context: {} },
    ]);
    payload.readiness.blocking_errors[0].context = false;
    expect(() => decodeAutomationReview(payload)).toThrow('$.readiness.blocking_errors[0].context');
  });

  it('preserves valid readiness containers and warning order', () => {
    const payload = reviewPayload([
      { code: 'WARN', message: 'Review warning', context: { source_site: 'jobsdb' } },
    ]);
    payload.readiness.capabilities = { runtime_ready: true };
    payload.readiness.blocking_errors = [{ code: 'BLOCKED', message: 'Blocked', context: {} }];

    expect(decodeAutomationReview(payload).readiness).toMatchObject({
      blockingErrors: [{ code: 'BLOCKED', message: 'Blocked', context: {} }],
      capabilities: { runtime_ready: true },
    });
    expect(decodeAutomationReview(payload).warnings).toEqual([
      { code: 'WARN', message: 'Review warning', context: { source_site: 'jobsdb' } },
    ]);
  });

  it.each([
    ['blocking errors missing', 'readiness', 'blocking_errors', undefined, '$.readiness.blocking_errors'],
    ['blocking errors null', 'readiness', 'blocking_errors', null, '$.readiness.blocking_errors'],
    ['blocking errors object', 'readiness', 'blocking_errors', {}, '$.readiness.blocking_errors'],
    ['capabilities missing', 'readiness', 'capabilities', undefined, '$.readiness.capabilities'],
    ['capabilities null', 'readiness', 'capabilities', null, '$.readiness.capabilities'],
    ['capabilities array', 'readiness', 'capabilities', [], '$.readiness.capabilities'],
    ['warnings missing', 'review', 'warnings', undefined, '$.warnings'],
    ['warnings null', 'review', 'warnings', null, '$.warnings'],
    ['warnings object', 'review', 'warnings', {}, '$.warnings'],
  ])('rejects %s without mutating the review response', (_label, owner, field, value, path) => {
    const payload = reviewPayload();
    if (owner === 'readiness') payload.readiness[field] = value;
    else payload[field] = value;
    const before = JSON.stringify(payload);

    expect(() => decodeAutomationReview(payload)).toThrow(ControlPayloadError);
    expect(() => decodeAutomationReview(payload)).toThrow(path);
    expect(JSON.stringify(payload)).toBe(before);
  });
});

function dispatchPreparationPayload(targets) {
  return {
    plan: {
      plan_id: 'plan-1',
      state: 'prepared',
      plan_fingerprint: 'b'.repeat(64),
      expires_at: '2026-10-11T01:00:00Z',
      detail_target_count: 0,
      content: {},
      readiness: {
        status: 'ready',
        checked_at: '2026-10-11T00:00:00Z',
        blocking_errors: [],
        capabilities: {},
      },
      targets,
    },
    confirmation_token: null,
  };
}

describe('decodeDispatchPreparation target collection contract', () => {
  it('preserves a valid empty target array', () => {
    const payload = dispatchPreparationPayload([]);

    expect(decodeDispatchPreparation(payload).targets).toEqual([]);
  });

  it.each([
    ['missing', undefined],
    ['null', null],
    ['boolean', false],
    ['number', 0],
    ['string', 'not-an-array'],
    ['object', { target: 'not-an-array' }],
  ])('rejects %s target values instead of treating them as empty', (_label, targets) => {
    const payload = dispatchPreparationPayload(targets);
    const before = JSON.stringify(payload);

    expect(() => decodeDispatchPreparation(payload)).toThrow(ControlPayloadError);
    try {
      decodeDispatchPreparation(payload);
    } catch (error) {
      expect(error.path).toBe('$.plan.targets');
    }
    expect(JSON.stringify(payload)).toBe(before);
  });
});
