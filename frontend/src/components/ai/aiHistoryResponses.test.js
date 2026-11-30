import { describe, expect, it } from 'vitest';
import { decodeAIHistoryRuns, decodeAIHistoryRun, decodeAIHistoryItems } from './aiRunResponses';

const run = { id: 'run', status: 'completed', total_items: 0, completed_items: 0,
  failed_items: 0, cancelled_items: 0, excluded_items: 0, created_at: null };
const item = { id: 'item', run_id: 'run', job_id: 'job', status: 'failed', attempt_count: 0,
  error_message: null, error_code: null };
const page = items => ({ items, total: items.length, page: 1, page_size: 50,
  total_pages: Math.ceil(items.length / 50) });

describe('AI History consumed response records', () => {
  it('preserves original zero/null/text/extra metadata without rewriting records or dates', () => {
    const supplied = { ...run, status: 'future_status', created_at: 'date formatter owns this',
      pending_gate_reason: null, pending_gate_crawl_job_status: 'future_state',
      trigger_crawl_job_id: 'crawl', unused_metadata: { arbitrary: true } };
    const rows = [supplied]; const items = page([{ ...item, status: 'future_outcome', error_message: '中文\nmessage', extra: true }]);
    const original = JSON.stringify({ supplied, rows, items });
    expect(decodeAIHistoryRuns({ runs: rows })).toBe(rows);
    expect(decodeAIHistoryRun(supplied, 'run')).toBe(supplied);
    expect(decodeAIHistoryItems(items, 'run', 1)).toBe(items);
    expect(JSON.stringify({ supplied, rows, items })).toBe(original);
  });

  it('keeps actual empty history/items and out-of-range pages compatible', () => {
    expect(decodeAIHistoryRuns({ runs: [] })).toEqual([]);
    expect(decodeAIHistoryItems(page([]), 'run', 1)).toEqual(page([]));
    expect(decodeAIHistoryItems(page([]), 'run', 1, 'running')).toEqual(page([]));
    const shrunk = { ...page([]), page: 3, total: 1, total_pages: 1 };
    expect(decodeAIHistoryItems(shrunk, 'run', 3)).toBe(shrunk);
    expect(decodeAIHistoryItems(shrunk, 'run', 3, 'failed')).toBe(shrunk);
    expect(decodeAIHistoryRun({ ...run, total_items: 5, failed_items: 7 }, 'run')).toBeTruthy();
  });

  it('rejects the whole filtered page when one usable row contradicts the exact requested outcome', () => {
    for (const status of ['excluded', 'FAILED', ' failed ']) {
      const supplied = page([item, { ...item, id: 'other', job_id: 'other-job', status }]);
      expect(() => decodeAIHistoryItems(supplied, 'run', 1, 'failed')).toThrow('Run items response is unavailable');
      expect(supplied.items).toHaveLength(2);
      expect(supplied.items[1].status).toBe(status);
    }
  });

  it('preserves mixed all-outcome pages and exact matching future outcomes without normalization', () => {
    const future = page([{ ...item, status: 'future_outcome' }]);
    const mixed = page([item, { ...item, id: 'future-item', status: 'future_outcome' }]);
    expect(decodeAIHistoryItems(future, 'run', 1, 'future_outcome')).toBe(future);
    expect(decodeAIHistoryItems(mixed, 'run', 1, 'all')).toBe(mixed);
    expect(decodeAIHistoryItems(mixed, 'run', 1)).toBe(mixed);
  });

  it.each([null, [], { runs: [null] }, { runs: [run, run] },
    { runs: [{ ...run, created_at: {} }] }, { runs: [{ ...run, status: {} }] },
    { runs: [{ ...run, failed_items: undefined }] }, { runs: [{ ...run, excluded_items: NaN }] },
  ])('rejects a whole damaged history without retaining a good subset: %j', result => {
    expect(() => decodeAIHistoryRuns(result)).toThrow('Run history response is unavailable');
  });

  it.each(['total_items', 'completed_items', 'failed_items', 'cancelled_items', 'excluded_items'])('rejects invalid consumed %s counts without number coercion', key => {
    for (const value of [undefined, null, '0', false, -1, 0.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => decodeAIHistoryRun({ ...run, [key]: value }, 'run')).toThrow('Run details response is unavailable');
    }
  });

  it.each(['pending_gate_reason', 'pending_gate_crawl_job_status', 'trigger_crawl_job_id'])('rejects rendering-incompatible optional %s text', key => {
    expect(() => decodeAIHistoryRun({ ...run, [key]: {} }, 'run')).toThrow('Run details response is unavailable');
  });

  it('preserves selected identity validation', () => {
    expect(() => decodeAIHistoryRun(run, 'different')).toThrow('does not match the selected run');
  });

  it.each([null, [], { ...item, id: ' ' }, { ...item, job_id: 1 }, { ...item, status: {} },
    { ...item, attempt_count: null }, { ...item, error_message: {} }, { ...item, error_code: [] },
  ])('rejects an entire page containing an unusable row: %j', damaged => {
    expect(() => decodeAIHistoryItems(page([item, damaged]), 'run', 1)).toThrow('Run items response is unavailable');
  });

  it('rejects duplicate row identity without dropping rows', () => {
    expect(() => decodeAIHistoryItems(page([item, { ...item, job_id: 'second-job' }]), 'run', 1)).toThrow('Run items response is unavailable');
  });

  it.each([undefined, null, '', ' ', 1, {}, 'other-run', 'RUN', ' run '])('rejects a whole page with invalid parent %j', runId => {
    const supplied = page([item, { ...item, id: 'other', run_id: runId }]);
    const original = JSON.stringify(supplied);
    expect(() => decodeAIHistoryItems(supplied, 'run', 1, 'failed')).toThrow('Run items response is unavailable');
    expect(() => decodeAIHistoryItems(supplied, 'run', 1, 'all')).toThrow('Run items response is unavailable');
    expect(JSON.stringify(supplied)).toBe(original);
  });

  it('requires a selected parent even on empty pages and preserves opaque exact IDs', () => {
    for (const id of [undefined, null, '', ' ', 1, {}]) {
      expect(() => decodeAIHistoryItems(page([]), id, 1)).toThrow('Run items response is unavailable');
    }
    const opaque = page([{ ...item, run_id: 'opaque/Run 中文:1' }]);
    expect(decodeAIHistoryItems(opaque, 'opaque/Run 中文:1', 1)).toBe(opaque);
  });
});
