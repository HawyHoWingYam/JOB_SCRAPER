import { describe, expect, it } from 'vitest';
import { ACTIVE_RUN_STATUSES, TERMINAL_RUN_STATUSES, decodeAIRunMonitor } from './aiRunResponses';

const run = { id: 'run', status: 'completed', total_items: 0, pending_items: 0,
  completed_items: 0, failed_items: 0, cancelled_items: 0, excluded_items: 0 };
const decode = row => decodeAIRunMonitor({ runs: [row] });

describe('AI monitor consumed response records', () => {
  it('preserves original rows/order/zero/null/extra fields and leaves date formatting to its owner', () => {
    const rows = [{ ...run, status: 'RUNNING', created_at: 'unparseable date', source_type: 'future_source',
      pending_gate_progress: { settled_items: 1, extra: true }, current_job_title: null,
      excluded_details: [{ count: 0, source_classification_name: null, job_ids: { unused: true } }],
      stop_requested_at: { unused: true } }, { ...run, id: 'second' }];
    const original = JSON.stringify(rows);
    expect(decodeAIRunMonitor({ runs: rows, extra: true })).toBe(rows);
    expect(JSON.stringify(rows)).toBe(original);
  });

  it.each([...ACTIVE_RUN_STATUSES, ...TERMINAL_RUN_STATUSES])('keeps qualifying %s lifecycle records visible', status => {
    expect(decode({ ...run, status })).toHaveLength(1);
  });

  it('keeps actual empty, optional in-progress fallback and legacy exclusion containers compatible', () => {
    expect(decodeAIRunMonitor({ runs: [] })).toEqual([]);
    for (const excluded_details of [undefined, null, {}, 'legacy']) {
      expect(decode({ ...run, excluded_details, pending_gate_progress: null })).toHaveLength(1);
    }
    expect(decode({ ...run, total_items: 2, completed_items: 3 })).toHaveLength(1);
  });

  it.each([null, [], {}, { runs: null }, { runs: [run, null] }, { runs: [run, run] },
    { runs: [{ ...run, id: ' ' }] }, { runs: [{ ...run, status: 'waiting' }] },
    { runs: [{ ...run, status: 'future_status' }] }, { runs: [{ ...run, status: ' running ' }] },
  ])('rejects the whole malformed monitor, without retaining a good subset: %j', result => {
    expect(() => decodeAIRunMonitor(result)).toThrow('Run monitor response is unavailable');
  });

  it.each(['total_items', 'pending_items', 'completed_items', 'failed_items', 'cancelled_items', 'excluded_items', 'in_progress_items'])('requires a valid supplied %s count', key => {
    const invalid = [null, '0', false, -1, 0.5, Infinity, Number.MAX_SAFE_INTEGER + 1];
    if (key !== 'in_progress_items') invalid.push(undefined);
    for (const value of invalid) expect(() => decode({ ...run, [key]: value })).toThrow('Run monitor response is unavailable');
  });

  it.each(['created_at', 'source_type', 'started_at', 'completed_at', 'current_job_title',
    'latest_started_job_title', 'last_failed_job_title', 'error_message', 'pending_gate_reason',
    'pending_gate_crawl_job_status', 'trigger_crawl_job_id'])('rejects unusable optional %s text', key => {
    for (const value of [{}, [], false, 1]) expect(() => decode({ ...run, [key]: value })).toThrow('Run monitor response is unavailable');
    expect(decode({ ...run, [key]: null })).toHaveLength(1);
  });

  it.each([[], false, 'progress', { emitted_items: null }, { settled_items: '0' }, { emitted_items: -1 }])('rejects unusable supplied gate progress: %j', pending_gate_progress => {
    expect(() => decode({ ...run, pending_gate_progress })).toThrow('Run monitor response is unavailable');
  });

  it.each([null, [], {}, { count: '0' }, { count: 0, reason: {} },
    { count: 0, source_classification_id: false }, { count: 0, source_classification_name: [] },
  ])('rejects unusable supplied exclusion array members: %j', detail => {
    expect(() => decode({ ...run, excluded_details: [{ count: 1 }, detail] })).toThrow('Run monitor response is unavailable');
  });
});
