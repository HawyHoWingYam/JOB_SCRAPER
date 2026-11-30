import { expect, it } from 'vitest';
import { decodeCompanyCommandReceipt } from './companyCommandReceipt';

it('accepts original legal empty create and active existing run on retry', () => {
  const empty = { status: 'empty', run: null };
  expect(decodeCompanyCommandReceipt(empty, 'create')).toBe(empty);
  const receipt = { id: 'existing-run', status: 'running', total_items: 0, mode: {}, extra: true };
  expect(decodeCompanyCommandReceipt(receipt, 'retry')).toBe(receipt);
});

it.each([null, {}, [], { status: 'empty' }, { id: '', status: 'pending', total_items: 1 },
  { id: 'run-a', status: 'unknown', total_items: 1 }, { id: 'run-a', status: 'pending', total_items: '1' },
  { id: 'run-a', status: 'pending', total_items: -1 }, { id: 'run-a', status: 'pending', total_items: 0.5 }])('rejects unusable receipt %j', payload => {
  expect(() => decodeCompanyCommandReceipt(payload, 'create')).toThrow(/command response is incomplete/);
});

it('retains only an actual usable returned identity for explicit review', () => {
  try { decodeCompanyCommandReceipt({ id: 'returned-run' }, 'retry'); } catch (error) { expect(error.returnedRunId).toBe('returned-run'); }
  try { decodeCompanyCommandReceipt({ id: {} }, 'retry'); } catch (error) { expect(error.returnedRunId).toBeNull(); }
  expect(() => decodeCompanyCommandReceipt({ status: 'empty', run: null }, 'retry')).toThrow();
});
