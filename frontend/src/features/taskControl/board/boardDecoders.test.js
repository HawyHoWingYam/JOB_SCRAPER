import { describe, expect, it } from 'vitest';
import { BoardPayloadError, decodeBoard, decodeTaskDetail, decodeTaskEvents } from './boardDecoders';

const action = {
  action: 'view_task',
  enabled: true,
  reason_code: null,
};

function boardPayload(attention) {
  return {
    selected_source: 'jobsdb',
    source_summaries: [],
    needs_attention: [attention],
    active_runs: [],
    upcoming: [],
    archived_automations: [],
    all_clear: false,
    refreshed_at: '2026-07-24T12:00:00Z',
  };
}

function attentionItem(overrides = {}) {
  return {
    item_id: 'run:failed-task:failed_run',
    kind: 'failed_run',
    priority: 40,
    source_site: 'jobsdb',
    code: 'RUN_FAILED',
    title: 'Run failed',
    summary: 'Synthetic failure',
    entity_kind: 'run',
    entity_id: 'failed-task',
    failure_event_sequence: 7,
    primary_action: action,
    secondary_actions: [],
    ...overrides,
  };
}

function boardWithCollections(overrides = {}) {
  return {
    selected_source: 'jobsdb',
    source_summaries: [],
    needs_attention: [],
    active_runs: [],
    upcoming: [],
    archived_automations: [],
    all_clear: true,
    refreshed_at: '2026-07-24T12:00:00Z',
    ...overrides,
  };
}

function sourceSummary(source_site) {
  return {
    source_site,
    state: 'healthy',
    attention_count: 0,
    active_run_count: 0,
    upcoming_count: 0,
  };
}

function run(crawl_job_id) {
  return {
    crawl_job_id,
    source_site: 'jobsdb',
    crawl_phase: 'listing',
    crawl_mode: 'scheduled',
    trigger_kind: 'scheduler',
    status: 'running',
    authority: {},
  };
}

function activeRun(crawl_job_id) {
  return {
    run: run(crawl_job_id),
    issue: null,
    manual_action_guidance: null,
    actions: [],
  };
}

function automation(automation_id) {
  return {
    automation_id,
    lifecycle_state: 'active',
    name: automation_id,
    source_site: 'jobsdb',
    crawl_phase: 'listing',
    crawl_mode: 'scheduled',
    authored_scope: {},
    schedule: {
      cron_expression: '0 * * * *',
      timezone: 'UTC',
      human_summary: 'Hourly',
      next_run_at: null,
    },
    latest_outcome: null,
    resolved_scope_summary: null,
    current_run: null,
    scope_review_reason: null,
    actions: [],
  };
}

describe('decodeBoard failed-run event sequence', () => {
  it('decodes a positive failure event sequence', () => {
    const board = decodeBoard(boardPayload(attentionItem()));

    expect(board.needsAttention[0].failureEventSequence).toBe(7);
  });

  it('accepts a null sequence for attention that is not a failed run', () => {
    const board = decodeBoard(boardPayload(attentionItem({
      item_id: 'catalog:jobsdb:catalog_issue',
      kind: 'catalog_issue',
      entity_kind: 'catalog',
      entity_id: 'jobsdb',
      failure_event_sequence: null,
    })));

    expect(board.needsAttention[0].failureEventSequence).toBeNull();
  });

  it.each([0, -1, 1.5, '7'])(
    'rejects an invalid failure event sequence: %s',
    (failureEventSequence) => {
      expect(() => decodeBoard(boardPayload(attentionItem({
        failure_event_sequence: failureEventSequence,
      })))).toThrow(BoardPayloadError);
    },
  );
});

describe('decodeBoard action enabled contract', () => {
  it('preserves explicit enabled and disabled booleans', () => {
    const board = decodeBoard(boardPayload(attentionItem({
      primary_action: { ...action, enabled: false, reason_code: 'BLOCKED' },
    })));

    expect(board.needsAttention[0].primaryAction.enabled).toBe(false);
    expect(board.needsAttention[0].primaryAction.reasonCode).toBe('BLOCKED');
  });

  it.each([undefined, null, 0, 1, 'false', [], {}])(
    'rejects a non-boolean enabled value: %j',
    (enabled) => {
      const value = boardPayload(attentionItem({
        primary_action: { ...action, enabled },
      }));
      const before = JSON.stringify(value);

      expect(() => decodeBoard(value)).toThrow(BoardPayloadError);
      expect(() => decodeBoard(value)).toThrow('$.needs_attention[0].primary_action.enabled');
      expect(JSON.stringify(value)).toBe(before);
    },
  );
});

function taskDetailPayload(overrides = {}) {
  return {
    run: {
      crawl_job_id: 'task-1',
      source_site: 'jobsdb',
      crawl_phase: 'listing',
      crawl_mode: 'headless',
      trigger_kind: 'one_off',
      status: 'completed',
      queued_at: null,
      started_at: null,
      completed_at: null,
      updated_at: null,
      authority: {},
    },
    persisted_status: 'completed',
    operator_state: null,
    queued_at: null,
    started_at: null,
    completed_at: null,
    updated_at: null,
    detail_pacing: null,
    listing_recovery: {
      listing_partial: false,
      query_target_count: 1,
      capped_query_target_count: 0,
      page_depth: 1,
      pages_requested: 1,
      capped_classification_ids: [],
      continuation_supported: false,
    },
    issue: null,
    manual_action_guidance: null,
    recovery_attempt: null,
    actions: [],
    ...overrides,
  };
}

describe('Task Control projection boolean contract', () => {
  it('preserves explicit Board all-clear and listing recovery booleans', () => {
    const board = decodeBoard(boardWithCollections({ all_clear: false }));
    const detail = decodeTaskDetail(taskDetailPayload({
      listing_recovery: {
        ...taskDetailPayload().listing_recovery,
        listing_partial: true,
        continuation_supported: true,
      },
    }));

    expect(board.allClear).toBe(false);
    expect(detail.listingRecovery.listingPartial).toBe(true);
    expect(detail.listingRecovery.continuationSupported).toBe(true);
  });

  it.each([
    ['Board all_clear', 'board', 'all_clear', '$.all_clear'],
    ['listing_partial', 'listing', 'listing_partial', '$.listing_recovery.listing_partial'],
    ['continuation_supported', 'listing', 'continuation_supported', '$.listing_recovery.continuation_supported'],
  ])('rejects a non-boolean %s value: %j', (_label, owner, field, path) => {
    for (const value of [undefined, null, 0, 1, 'false', [], {}]) {
      const payload = owner === 'board'
        ? boardWithCollections({ [field]: value })
        : taskDetailPayload({
          listing_recovery: { ...taskDetailPayload().listing_recovery, [field]: value },
        });
      const before = JSON.stringify(payload);

      expect(() => (owner === 'board' ? decodeBoard(payload) : decodeTaskDetail(payload))).toThrow(BoardPayloadError);
      expect(() => (owner === 'board' ? decodeBoard(payload) : decodeTaskDetail(payload))).toThrow(path);
      expect(JSON.stringify(payload)).toBe(before);
    }
  });
});

describe('decodeBoard collection identities', () => {
  it.each([
    ['source summary source', 'source_summaries', sourceSummary('jobsdb'), sourceSummary('jobsdb'), '$.source_summaries[1].source_site'],
    ['attention item', 'needs_attention', attentionItem(), attentionItem(), '$.needs_attention[1].item_id'],
    ['active run', 'active_runs', activeRun('run-1'), activeRun('run-1'), '$.active_runs[1].run.crawl_job_id'],
    ['upcoming automation', 'upcoming', automation('automation-1'), automation('automation-1'), '$.upcoming[1].automation_id'],
    ['archived automation', 'archived_automations', automation('automation-1'), automation('automation-1'), '$.archived_automations[1].automation_id'],
  ])('rejects duplicate %s at the second occurrence', (_label, field, first, second, path) => {
    const value = boardWithCollections({ [field]: [first, second] });
    const before = JSON.stringify(value);

    expect(() => decodeBoard(value)).toThrow(BoardPayloadError);
    expect(() => decodeBoard(value)).toThrow(path);
    expect(() => decodeBoard(value)).toThrow('duplicate');
    expect(JSON.stringify(value)).toBe(before);
  });

  it('accepts distinct identities in every keyed collection', () => {
    const board = decodeBoard(boardWithCollections({
      source_summaries: [sourceSummary('jobsdb'), sourceSummary('ctgoodjobs')],
      needs_attention: [attentionItem(), attentionItem({ item_id: 'catalog:jobsdb:catalog_issue' })],
      active_runs: [activeRun('run-1'), activeRun('run-2')],
      upcoming: [automation('automation-1'), automation('automation-2')],
      archived_automations: [automation('automation-3'), automation('automation-4')],
    }));

    expect(board.sourceSummaries.map((item) => item.sourceSite)).toEqual(['jobsdb', 'ctgoodjobs']);
    expect(board.needsAttention.map((item) => item.id)).toEqual([
      'run:failed-task:failed_run',
      'catalog:jobsdb:catalog_issue',
    ]);
    expect(board.activeRuns.map((item) => item.run.id)).toEqual(['run-1', 'run-2']);
    expect(board.upcoming.map((item) => item.id)).toEqual(['automation-1', 'automation-2']);
    expect(board.archivedAutomations.map((item) => item.id)).toEqual(['automation-3', 'automation-4']);
  });
});

describe('decodeTaskEvents audit evidence', () => {
  const event = { id: 7, sequence_no: 9, event_type: 'future.event_kind',
    payload: { nested: { value: ['literal evidence', null, 0] } },
    emitted_by: null, created_at: '2026-10-10T00:00:00Z' };

  it('preserves the exact response, extra fields, unknown kinds, nullable emitters and supplied noncontiguous order', () => {
    const value = { events: [{ ...event, id: 0, sequence_no: -1, event_type: '', emitted_by: '' },
      { ...event, id: -7, sequence_no: 100, emitted_by: 'operator', future: { extra: true } }], total: 500, future: 'metadata' };
    expect(decodeTaskEvents(value)).toBe(value);
    expect(decodeTaskEvents(value).events).toBe(value.events);
  });

  it('accepts an empty tail and an independently counted total smaller than the list', () => {
    for (const value of [{ events: [], total: 0 }, { events: [event], total: 0 }]) {
      expect(decodeTaskEvents(value)).toBe(value);
    }
  });

  it.each([
    ['event ID', [{ ...event }, { ...event, sequence_no: 10 }], '$.events[1].id'],
    ['event sequence', [{ ...event }, { ...event, id: 8 }], '$.events[1].sequence_no'],
  ])('rejects a repeated %s at the second occurrence without mutating the response', (_label, events, path) => {
    const value = { events, total: events.length };
    const before = JSON.stringify(value);
    expect(() => decodeTaskEvents(value)).toThrow(BoardPayloadError);
    expect(() => decodeTaskEvents(value)).toThrow(path);
    expect(JSON.stringify(value)).toBe(before);
  });

  it.each([
    ['negative total', { events: [], total: -1 }, '$.total'],
    ['fractional total', { events: [], total: 1.5 }, '$.total'],
    ['string ID', { events: [{ ...event, id: '7' }], total: 1 }, '$.events[0].id'],
    ['fractional sequence', { events: [{ ...event, sequence_no: 1.5 }], total: 1 }, '$.events[0].sequence_no'],
    ['object timestamp', { events: [{ ...event, created_at: {} }], total: 1 }, '$.events[0].created_at'],
    ['array payload', { events: [{ ...event, payload: [] }], total: 1 }, '$.events[0].payload'],
  ])('rejects %s at the actual field without mutating input', (_label, value, path) => {
    const before = JSON.stringify(value);
    expect(() => decodeTaskEvents(value)).toThrow(BoardPayloadError);
    expect(() => decodeTaskEvents(value)).toThrow(path);
    expect(JSON.stringify(value)).toBe(before);
  });
});
