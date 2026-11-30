import { expect, it } from 'vitest';
import { decodeAIRunCommandReceipt } from './aiRunResponses';

const run = { id: 'new-run', status: 'pending', total_items: 0, excluded_items: 0 };
it('accepts original zero/null metadata and the exact legal empty create result', () => {
  const empty = { status: 'empty', run: null };
  expect(decodeAIRunCommandReceipt(empty, 'create')).toBe(empty);
  expect(decodeAIRunCommandReceipt(run, 'create')).toBe(run);
  expect(decodeAIRunCommandReceipt({ ...run, status: 'waiting' }, 'retry', 'old-run').status).toBe('waiting');
  expect(decodeAIRunCommandReceipt({ ...run, id: 'old-run', status: 'completed' }, 'stop', 'old-run').id).toBe('old-run');
});
it.each([null, [], {}, { ...run, id: ' ' }, { ...run, status: 'future' },
  { ...run, total_items: null }, { ...run, excluded_items: '0' },
  { ...run, total_items: -1 }, { ...run, excluded_items: 0.5 },
  { status: 'empty', run: {} }, { status: 'empty' },
])('rejects incomplete create receipts without inventing counts: %j', result => {
  expect(() => decodeAIRunCommandReceipt(result, 'create')).toThrow('response is incomplete');
});
it('rejects wrong Stop identity and a Retry that does not identify a different run', () => {
  expect(() => decodeAIRunCommandReceipt(run, 'stop', 'other')).toThrow('does not match');
  expect(() => decodeAIRunCommandReceipt(run, 'retry', run.id)).toThrow('does not match');
});
