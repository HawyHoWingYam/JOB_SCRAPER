import { describe, expect, it } from 'vitest';

import {
  JOB_BROWSER_SESSION_KEY,
  clearJobBrowserSession,
  readJobBrowserSession,
  readJobBrowserSessionState,
  readJobBrowserSessionResult,
  writeJobBrowserSession,
} from './jobBrowserSessionStorage';


function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}


describe('Job Browser session restoration', () => {
  it.each(['lexical', 'semantic', 'hybrid'])('round-trips the accepted page with complete %s criteria', mode => {
    const storage = memoryStorage();
    const scope = { layers: [
      { client_id: 'root', text_expression: 'Python', structured_filters: {} },
      { client_id: 'narrow', text_expression: 'Engineer', structured_filters: {} },
    ] };
    writeJobBrowserSession(storage, scope, mode, 4);
    expect(JSON.parse(storage.getItem(JOB_BROWSER_SESSION_KEY)).page).toBe(4);
    expect(readJobBrowserSessionState(storage)).toEqual({
      scope: readJobBrowserSession(storage), retrievalMode: mode, page: 4,
    });
  });

  it('restores an accepted later corpus page and clears it on an explicit empty page1 search', () => {
    const storage = memoryStorage();
    writeJobBrowserSession(storage, { layers: [] }, 'lexical', 3);
    expect(readJobBrowserSessionState(storage)).toEqual({ scope: { layers: [] }, retrievalMode: 'lexical', page: 3 });
    writeJobBrowserSession(storage, { layers: [] }, 'lexical', 1);
    expect(storage.getItem(JOB_BROWSER_SESSION_KEY)).toBeNull();
  });

  it.each([undefined, null, 0, -1, 1.5, '2', Infinity, Number.MAX_SAFE_INTEGER + 1])(
    'uses page1 for the invalid optional page hint %s without discarding valid criteria', page => {
      const storage = memoryStorage();
      const scope = { layers: [{ client_id: 'retained', text_expression: 'Python', structured_filters: {} }] };
      const raw = JSON.stringify({ version: 1, scope, retrieval_mode: 'hybrid', page });
      storage.setItem(JOB_BROWSER_SESSION_KEY, raw);
      const result = readJobBrowserSessionResult(storage);
      expect(result.error).toBeNull();
      expect(result.state).toEqual({ scope: readJobBrowserSession(storage), retrievalMode: 'hybrid', page: 1 });
      expect(result.state.scope.layers[0].text_expression).toBe('Python');
      expect(storage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(raw);
    },
  );

  it('distinguishes an unusable stored value from missing or inaccessible optional storage', () => {
    expect(readJobBrowserSessionResult(null)).toEqual({ state: null, error: null });
    expect(readJobBrowserSessionResult(memoryStorage())).toEqual({ state: null, error: null });
    expect(readJobBrowserSessionResult({ getItem: () => { throw Error('blocked'); } })).toEqual({ state: null, error: null });
    for (const raw of ['', '{invalid', '{"version":99}', '{"version":1,"scope":{"layers":[null]}}']) {
      const storage = memoryStorage(); storage.setItem(JOB_BROWSER_SESSION_KEY, raw);
      expect(readJobBrowserSessionResult(storage)).toEqual({ state: null, error: expect.stringContaining('have not been applied') });
      expect(storage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(raw);
    }
  });

  it.each([
    ['null layer', { layers: [null] }],
    ['numeric layer', { layers: [12] }],
    ['invalid text', { layers: [{ client_id: 'a', text_expression: {}, structured_filters: {} }] }],
    ['invalid IDs', { layers: [{ client_id: 'a', text_expression: 'Python', structured_filters: { skill_ids: {} } }] }],
    ['mixed ID array', { layers: [{ client_id: 'a', text_expression: 'Python', structured_filters: { skill_ids: ['python', 1] } }] }],
    ['unsupported source', { layers: [{ client_id: 'a', text_expression: 'Python', structured_filters: { source_site: 'unknown' } }] }],
    ['unknown criterion', { layers: [{ client_id: 'a', text_expression: 'Python', structured_filters: { unknown_filter: 'keep' } }] }],
    ['duplicate layer IDs', { layers: [
      { client_id: 'a', text_expression: 'Python', structured_filters: {} },
      { client_id: 'a', text_expression: 'SQL', structured_filters: {} },
    ] }],
  ])('rejects %s before normalizing away criteria and preserves stored bytes', (_label, scope) => {
    const storage = memoryStorage();
    const raw = JSON.stringify({ version: 1, scope, retrieval_mode: 'lexical' });
    storage.setItem(JOB_BROWSER_SESSION_KEY, raw);
    expect(readJobBrowserSessionState(storage)).toBeNull();
    expect(readJobBrowserSession(storage)).toBeNull();
    expect(storage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(raw);
  });

  it.each(['lexical', 'semantic', 'hybrid'])('stores the captured successful %s mode with its scope', mode => {
    const storage = memoryStorage();
    const scope = { layers: [{ client_id: 'retained', text_expression: 'Python', structured_filters: { salary_min: 0 } }] };
    writeJobBrowserSession(storage, scope, mode);
    expect(JSON.parse(storage.getItem(JOB_BROWSER_SESSION_KEY))).toMatchObject({
      version: 1, retrieval_mode: mode, scope: { layers: [expect.objectContaining({ client_id: 'retained' })] },
    });
    expect(readJobBrowserSessionState(storage)).toEqual({ scope: readJobBrowserSession(storage), retrievalMode: mode, page: 1 });
  });

  it('reads legacy scope-only state as Keyword without rewriting the stored data', () => {
    const storage = memoryStorage();
    const raw = JSON.stringify({ version: 1, scope: { layers: [{ client_id: 'legacy', text_expression: 'Python', structured_filters: {} }] } });
    storage.setItem(JOB_BROWSER_SESSION_KEY, raw);
    expect(readJobBrowserSessionState(storage)).toEqual({ scope: readJobBrowserSession(storage), retrievalMode: 'lexical', page: 1 });
    expect(storage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(raw);
  });

  it.each(['unsupported', null, 1])('rejects an explicit invalid stored mode %s without changing its bytes', retrievalMode => {
    const storage = memoryStorage();
    const raw = JSON.stringify({ version: 1, scope: { layers: [] }, retrieval_mode: retrievalMode });
    storage.setItem(JOB_BROWSER_SESSION_KEY, raw);
    expect(readJobBrowserSessionState(storage)).toBeNull(); expect(readJobBrowserSession(storage)).toBeNull();
    expect(storage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(raw);
    writeJobBrowserSession(storage, { layers: [] }, retrievalMode);
    expect(storage.getItem(JOB_BROWSER_SESSION_KEY)).toBe(raw);
  });

  it('keeps session writes optional when quota is exceeded', () => {
    const storage = { setItem: () => { throw new DOMException('Full', 'QuotaExceededError'); } };
    expect(() => writeJobBrowserSession(storage, {
      layers: [{ client_id: 'root', text_expression: 'Python', structured_filters: {} }],
    })).not.toThrow();
  });

  it.each(['empty scope', 'explicit clear'])('tolerates removal failure for %s', action => {
    const storage = { removeItem: () => { throw new Error('Storage unavailable'); } };
    expect(() => action === 'empty scope'
      ? writeJobBrowserSession(storage, { layers: [] })
      : clearJobBrowserSession(storage)).not.toThrow();
  });

  it('uses the ordinary fallback when reading is unavailable', () => {
    expect(readJobBrowserSession(null)).toBeNull();
    expect(readJobBrowserSession({ getItem: () => { throw new Error('Blocked'); } })).toBeNull();
    expect(() => writeJobBrowserSession(null, { layers: [] })).not.toThrow();
    expect(() => clearJobBrowserSession(null)).not.toThrow();
  });

  it.each(['{invalid', '{"version":0,"scope":{"layers":[]}}'])('ignores invalid session %s', raw => {
    expect(readJobBrowserSession({ getItem: () => raw })).toBeNull();
  });

  it('removes only the applied session key when storage works', () => {
    const storage = memoryStorage();
    storage.setItem('unrelated', 'preserved');
    storage.setItem(JOB_BROWSER_SESSION_KEY, 'old');
    clearJobBrowserSession(storage);
    expect(storage.getItem(JOB_BROWSER_SESSION_KEY)).toBeNull();
    expect(storage.getItem('unrelated')).toBe('preserved');
  });

  it('round-trips only a versioned normalized applied scope', () => {
    const storage = memoryStorage();
    const scope = {
      layers: [
        {
          client_id: ' root ',
          text_expression: '  platform engineer  ',
          structured_filters: {
            source_site: 'JobsDB',
            skill_ids: [' python ', ''],
            employment_type_codes: ['full_time'],
          },
        },
      ],
    };

    writeJobBrowserSession(storage, scope);

    expect(JSON.parse(storage.getItem(JOB_BROWSER_SESSION_KEY))).toEqual({
      version: 1,
      scope: expect.any(Object),
      retrieval_mode: 'lexical',
      page: 1,
    });
    expect(readJobBrowserSession(storage)).toEqual({
      layers: [
        expect.objectContaining({
          client_id: ' root ',
          text_expression: 'platform engineer',
          structured_filters: expect.objectContaining({
            source_site: 'jobsdb',
            skill_ids: ['python'],
            employment_type_codes: ['full_time'],
          }),
        }),
      ],
    });
  });
});
