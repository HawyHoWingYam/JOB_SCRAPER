import { StrictMode } from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiFetchJson } from '../../api/client';
import useCompanyEnrichmentRun from './useCompanyEnrichmentRun';

vi.mock('../../api/client', () => ({ apiFetchJson: vi.fn() }));
const active = { id: 'run-a', status: 'running', total_items: 2, pending_items: 1,
  completed_items: 0, failed_items: 1, mode: 'regenerate_existing' };
const company = { id: 'company-a', name: 'Saved Company', ai_description: 'Saved description' };
const itemBody = (id = company.id, runId = active.id) => ({ items: [
  { company_id: id, run_id: runId, status: 'failed', error_message: 'Saved item failure' },
] });
const options = { apiUrl: '', appliedQuery: '', statusFilter: 'all', page: 1,
  loadCompanies: vi.fn(async () => {}), companyIds: [company.id] };
const advance = milliseconds => act(async () => vi.advanceTimersByTimeAsync(milliseconds));
let hidden;
beforeEach(() => {
  vi.useFakeTimers(); hidden = false;
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  window.sessionStorage.clear();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); vi.useRealTimers(); window.sessionStorage.clear(); });
function fixture(initial = active) {
  const items = [], reads = [], commands = [];
  let hold = true, run = initial;
  apiFetchJson.mockImplementation((url, init = {}) => {
    if (init.method === 'POST') { commands.push({ url, init }); return Promise.resolve({ ...active, id: 'run-new' }); }
    if (url.endsWith('/api/capabilities')) return Promise.resolve({});
    if (url.includes('/items?')) {
      if (!hold) return Promise.resolve(itemBody(company.id, run.id));
      return new Promise((resolve, reject) => items.push({ url, signal: init.signal, resolve, reject }));
    }
    reads.push({ url, signal: init.signal });
    const id = url.endsWith('/current') ? run.id : url.split('/').at(-1);
    run = { ...run, id };
    return Promise.resolve({ ...run });
  });
  return { items, reads, commands, setHold: value => { hold = value; },
    setRun: value => { run = value; }, exact: () => reads.filter(call => !call.url.endsWith('/current')) };
}
async function mount(props = options, config) {
  let view; await act(async () => { view = renderHook(value => useCompanyEnrichmentRun(value), { initialProps: props, ...config }); });
  return view;
}
async function visibility(value) {
  hidden = value; await act(async () => document.dispatchEvent(new Event('visibilitychange')));
}

it('lets a slow initial item read settle before starting the ordinary run poll', async () => {
  const f = fixture(); const view = await mount();
  expect(f.items).toHaveLength(1); expect(view.result.current.isRefreshingRun).toBe(true);
  await advance(6000); expect(f.exact()).toHaveLength(0);
  expect(f.items).toHaveLength(1); expect(f.items[0].signal.aborted).toBe(false);
  await act(async () => f.items[0].resolve(itemBody()));
  expect(view.result.current.getCompanyRunState(company)).toMatchObject({ status: 'failed', descriptionText: company.ai_description });
  await advance(1999); expect(f.exact()).toHaveLength(0);
  await advance(1); expect(f.exact()).toHaveLength(1); expect(f.items).toHaveLength(2);
  expect(f.commands).toEqual([]);
});

it('keeps a slow post-poll item response instead of replacing it at each two-second tick', async () => {
  const f = fixture(); f.setHold(false); const view = await mount(); f.setHold(true);
  await advance(2000); expect(f.exact()).toHaveLength(1); expect(f.items).toHaveLength(1);
  await advance(6000); expect(f.exact()).toHaveLength(1); expect(f.items).toHaveLength(1);
  expect(f.items[0].signal.aborted).toBe(false); expect(view.result.current.getCompanyRunState(company).failureMessage).toBe('Saved item failure');
  await act(async () => f.items[0].resolve(itemBody())); await advance(2000);
  expect(f.exact()).toHaveLength(2);
});

it.each(['failure', 'invalid', 'timeout'])('releases polling after current item %s while retaining the accepted outcome', async kind => {
  const f = fixture(); f.setHold(false); const view = await mount(); f.setHold(true);
  await advance(2000); const current = f.items[0];
  await advance(6000); expect(current.signal.aborted).toBe(false);
  await act(async () => kind === 'invalid' ? current.resolve({}) : current.reject(Object.assign(new Error(`${kind} item read`), { code: kind === 'timeout' ? 'REQUEST_TIMEOUT' : null, requestId: 'item-current-id' })));
  expect(view.result.current.itemsReadError).toBeTruthy(); expect(view.result.current.isRefreshingRun).toBe(false);
  expect(view.result.current.getCompanyRunState(company).failureMessage).toBe('Saved item failure');
  await advance(1999); expect(f.exact()).toHaveLength(1); await advance(1); expect(f.exact()).toHaveLength(2);
});

it('defers one visibility resume until the same current item read settles', async () => {
  const f = fixture(); await mount(); await visibility(true); await advance(4000); await visibility(false);
  expect(f.exact()).toHaveLength(0); expect(f.items[0].signal.aborted).toBe(false);
  await advance(4000); expect(f.exact()).toHaveLength(0);
  await act(async () => f.items[0].resolve(itemBody()));
  expect(f.exact()).toHaveLength(1); expect(f.items).toHaveLength(2);
  await advance(4000); expect(f.exact()).toHaveLength(1); expect(f.items[1].signal.aborted).toBe(false);
  await act(async () => f.items[1].resolve(itemBody())); await advance(1999); expect(f.exact()).toHaveLength(1);
  await advance(1); expect(f.exact()).toHaveLength(2);
});

it('disposes a deferred resume when hidden again and resumes immediately once idle', async () => {
  const f = fixture(); await mount(); await visibility(true); await visibility(false); await visibility(true);
  await act(async () => f.items[0].resolve(itemBody())); await advance(6000); expect(f.exact()).toHaveLength(0);
  f.setHold(false); await visibility(false); expect(f.exact()).toHaveLength(1);
});

it('cancels real accepted-ID replacement but keeps newer loading isolated from late old failure', async () => {
  const f = fixture(); const view = await mount();
  await act(async () => view.rerender({ ...options, companyIds: ['company-b'], page: 2 }));
  expect(f.items[0].signal.aborted).toBe(true); expect(f.items).toHaveLength(2);
  await act(async () => f.items[0].reject(new Error('Obsolete scope failure')));
  expect(view.result.current.itemsReadError).toBeNull(); expect(view.result.current.isRefreshingRun).toBe(true);
  await advance(6000); expect(f.exact()).toHaveLength(0); expect(f.items[1].signal.aborted).toBe(false);
  await act(async () => f.items[1].resolve(itemBody('company-b'))); await advance(2000); expect(f.exact()).toHaveLength(1);
});

it.each([null, []])('does not gate polling on a missing or empty visible item scope (%s)', async companyIds => {
  const f = fixture(); await mount({ ...options, companyIds }); await advance(2000);
  expect(f.exact()).toHaveLength(1); expect(f.items).toHaveLength(0);
});

it('keeps metadata single-flight while it is slow, then waits for its new item read', async () => {
  const f = fixture(); f.setHold(false); await mount(); f.setHold(true);
  const previous = apiFetchJson.getMockImplementation(); let release;
  apiFetchJson.mockImplementation((url, init) => url.endsWith('/enrichment-runs/run-a')
    ? new Promise(resolve => { f.reads.push({ url, signal: init.signal }); release = resolve; }) : previous(url, init));
  await advance(2000); expect(f.exact()).toHaveLength(1);
  await advance(6000); expect(f.exact()).toHaveLength(1); expect(f.items).toHaveLength(0);
  await act(async () => release({ ...active })); expect(f.items).toHaveLength(1);
  await advance(6000); expect(f.exact()).toHaveLength(1); expect(f.items[0].signal.aborted).toBe(false);
});

it('stops ordinary polling on terminal metadata while letting terminal items settle', async () => {
  const f = fixture(); f.setHold(false); const view = await mount(); f.setHold(true);
  f.setRun({ ...active, status: 'completed_with_failures', pending_items: 0 });
  await advance(2000); expect(view.result.current.hasTerminalRun).toBe(true); expect(f.items).toHaveLength(1);
  await advance(6000); expect(f.exact()).toHaveLength(1); expect(f.items[0].signal.aborted).toBe(false);
  await act(async () => f.items[0].resolve(itemBody())); await advance(6000); expect(f.exact()).toHaveLength(1);
  expect(options.loadCompanies).toHaveBeenCalled();
});

it('preserves an explicit same-run replacement and rejects its superseded item error', async () => {
  const f = fixture(); const view = await mount();
  await act(async () => { await view.result.current.refreshRunStatus(); });
  expect(f.exact()).toHaveLength(1); expect(f.items[0].signal.aborted).toBe(true);
  await act(async () => f.items[0].reject(new Error('Explicitly superseded item failure')));
  expect(view.result.current.itemsReadError).toBeNull(); expect(view.result.current.isRefreshingRun).toBe(true);
  const latest = f.items.at(-1); await advance(6000);
  expect(latest.signal.aborted).toBe(false); expect(f.exact()).toHaveLength(1);
  await act(async () => latest.resolve(itemBody())); await advance(2000); expect(f.exact()).toHaveLength(2);
});

it.each(['success', 'failure', 'invalid'])('ignores old item %s after an accepted new run ID', async settlement => {
  const terminal = { ...active, status: 'completed_with_failures', pending_items: 0 };
  const f = fixture(terminal); const view = await mount();
  f.setRun({ ...active, id: 'run-new' });
  await act(async () => { await view.result.current.createRun(); });
  expect(f.commands).toHaveLength(1); expect(view.result.current.currentRun.id).toBe('run-new');
  expect(f.items[0].signal.aborted).toBe(true); expect(f.items).toHaveLength(2);
  await act(async () => settlement === 'failure' ? f.items[0].reject(new Error('Obsolete run failure')) : f.items[0].resolve(settlement === 'invalid' ? {} : itemBody()));
  expect(view.result.current.runItemsByCompanyId).toEqual({}); expect(view.result.current.itemsReadError).toBeNull();
  await advance(6000); expect(f.items[1].signal.aborted).toBe(false); expect(f.exact()).toHaveLength(1);
  await act(async () => f.items[1].resolve(itemBody(company.id, 'run-new'))); await advance(2000); expect(f.exact()).toHaveLength(2);
});

it('cancels StrictMode and unmounted owners without leaving a deferred resume on a fresh mount', async () => {
  const f = fixture(); const view = await mount(options, { wrapper: StrictMode });
  expect(f.reads[0].signal.aborted).toBe(true); expect(f.items).toHaveLength(1);
  await visibility(true); await visibility(false); view.unmount(); expect(f.items[0].signal.aborted).toBe(true);
  const fresh = await mount(); await act(async () => f.items[0].reject(new Error('Removed owner failure')));
  expect(fresh.result.current.itemsReadError).toBeNull(); expect(fresh.result.current.isRefreshingRun).toBe(true);
  await advance(6000); expect(f.exact()).toHaveLength(0); expect(f.items.at(-1).signal.aborted).toBe(false);
});
