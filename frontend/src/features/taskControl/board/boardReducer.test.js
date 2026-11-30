import { describe, expect, it } from 'vitest';
import { boardReducer, createBoardState } from './boardReducer';

describe('boardReducer', () => {
  it('suppresses late responses and preserves prior good data on refresh failure', () => {
    const value = { selectedSource: 'jobsdb', sourceSummaries: [{ sourceSite: 'jobsdb' }] };
    let state = createBoardState('jobsdb');
    state = boardReducer(state, { type: 'loadStarted', version: 2 });
    state = boardReducer(state, { type: 'loadSucceeded', version: 2, value });
    state = boardReducer(state, { type: 'loadStarted', version: 3 });
    expect(boardReducer(state, { type: 'loadSucceeded', version: 2, value: {} })).toBe(state);
    const failed = boardReducer(state, { type: 'loadFailed', version: 3, error: { message: 'offline' } });
    expect(failed.board.value).toBe(value);
    expect(failed.board.status).toBe('stale');
  });

  it('retains only accepted Source identities when the selected Source changes', () => {
    const summaries = [{ sourceSite: 'jobsdb', attentionCount: 2 }, { sourceSite: 'ctgoodjobs', attentionCount: 0 }];
    let state = boardReducer(createBoardState('jobsdb'), { type: 'loadStarted', version: 1 });
    state = boardReducer(state, { type: 'loadSucceeded', version: 1, value: { sourceSummaries: summaries } });
    const changed = boardReducer(state, { type: 'sourceChanged', sourceSite: 'ctgoodjobs' });
    expect(changed.sourceSites).toEqual(['jobsdb', 'ctgoodjobs']);
    expect(changed.board.value).toBeNull();
    expect(changed.mutation.error).toBeNull();
    const loading = boardReducer(changed, { type: 'loadStarted', version: 2 });
    expect(boardReducer(loading, { type: 'loadSucceeded', version: 1, value: { sourceSummaries: [] } })).toBe(loading);
    const accepted = boardReducer(loading, { type: 'loadSucceeded', version: 2, value: { sourceSummaries: [summaries[1]] } });
    expect(accepted.sourceSites).toEqual(['ctgoodjobs']);
  });
});
