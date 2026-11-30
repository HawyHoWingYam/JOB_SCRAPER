import { describe, expect, it, vi } from 'vitest';

import {
    JOB_BROWSER_SEARCH_HISTORY_KEY,
    readJobBrowserSearchHistory as readHistoryResult,
    recordJobBrowserSearchHistory as recordHistoryResult,
    clearJobBrowserSearchHistory,
} from './jobBrowserSearchHistory';

const readJobBrowserSearchHistory = storage => readHistoryResult(storage).entries;
const recordJobBrowserSearchHistory = (...args) => recordHistoryResult(...args).entries;


function memoryStorage() {
    const values = new Map();
    return {
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, String(value)),
        removeItem: (key) => values.delete(key),
    };
}


function searchScope(text_expression) {
    return {
        layers: [{
            client_id: 'root',
            text_expression,
            structured_filters: {},
        }],
    };
}


describe('Job Browser recent search history', () => {
    it.each([null, { getItem: () => { throw new Error('private raw getter'); } }])(
        'reports unavailable storage without claiming an empty successful read', storage => {
            expect(readHistoryResult(storage)).toEqual({ entries: [], error: expect.stringMatching(/could not be loaded/) });
            expect(readHistoryResult(storage).error).not.toContain('private raw getter');
        },
    );

    it.each(['{bad json', JSON.stringify({ version: 0, entries: [] }), JSON.stringify({ version: 1, entries: {} }), '']) (
        'retains unsupported history bytes and refuses an incidental overwrite: %s', raw => {
            const storage = memoryStorage(); storage.setItem(JOB_BROWSER_SEARCH_HISTORY_KEY, raw);
            expect(readHistoryResult(storage).error).toMatch(/could not be loaded/);
            const write = vi.spyOn(storage, 'setItem');
            expect(recordHistoryResult(storage, { scope: searchScope('New'), retrievalMode: 'lexical' }).error).toMatch(/could not be saved/);
            expect(write).not.toHaveBeenCalled(); expect(storage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY)).toBe(raw);
            expect(clearJobBrowserSearchHistory(storage)).toEqual({ entries: [], error: null });
            expect(storage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY)).toBeNull();
        },
    );

    it('returns only acknowledged entries when a write fails and records after explicit recovery', () => {
        const storage = memoryStorage();
        recordHistoryResult(storage, { scope: searchScope('Old'), retrievalMode: 'lexical' });
        const before = storage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY);
        const write = vi.spyOn(storage, 'setItem').mockImplementationOnce(() => { throw new Error('private quota'); });
        const result = recordHistoryResult(storage, { scope: searchScope('New'), retrievalMode: 'hybrid' });
        expect(result.entries.map(item => item.scope.layers[0].text_expression)).toEqual(['Old']);
        expect(result.error).toMatch(/could not be saved/); expect(result.error).not.toContain('private quota');
        expect(storage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY)).toBe(before);
        expect(recordHistoryResult(storage, { scope: searchScope('New'), retrievalMode: 'hybrid' }).error).toBeNull();
        expect(readJobBrowserSearchHistory(storage).map(item => item.scope.layers[0].text_expression)).toEqual(['New', 'Old']);
        write.mockRestore();
    });

    it('acknowledges clear only when removal succeeds', () => {
        const storage = memoryStorage(); recordHistoryResult(storage, { scope: searchScope('Retained'), retrievalMode: 'lexical' });
        const raw = storage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY);
        vi.spyOn(storage, 'removeItem').mockImplementationOnce(() => { throw new Error('private remover'); });
        expect(clearJobBrowserSearchHistory(storage).error).toMatch(/could not be cleared/);
        expect(storage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY)).toBe(raw);
        expect(clearJobBrowserSearchHistory(storage)).toEqual({ entries: [], error: null });
        expect(storage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY)).toBeNull();
    });

    it('distinguishes a missing history key from blocked storage', () => {
        expect(readHistoryResult(memoryStorage())).toEqual({ entries: [], error: null });
        expect(recordHistoryResult(null, { scope: searchScope('Unavailable'), retrievalMode: 'lexical' }).error).toMatch(/could not be saved/);
        expect(clearJobBrowserSearchHistory(null).error).toMatch(/could not be cleared/);
    });

    it.each([null, { layers: [null] }, { layers: [{ client_id: 'bad', text_expression: 'Python', structured_filters: { unknown: true } }] }])(
        'does not normalize invalid submitted history into another search', scope => {
            const storage = memoryStorage();
            recordHistoryResult(storage, { scope: searchScope('Retained'), retrievalMode: 'lexical' });
            const raw = storage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY);
            expect(recordHistoryResult(storage, { scope, retrievalMode: 'lexical' }).error).toMatch(/could not be saved/);
            expect(storage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY)).toBe(raw);
        },
    );
    it.each([
        ['null layer', { layers: [null] }],
        ['invalid filter', { layers: [{ client_id: 'a', text_expression: 'Python', structured_filters: { skill_ids: {} } }] }],
        ['unsupported source', { layers: [{ client_id: 'a', text_expression: 'Python', structured_filters: { source_site: 'unknown' } }] }],
        ['duplicate IDs', { layers: [searchScope('Python').layers[0], searchScope('SQL').layers[0]] }],
    ])('ignores a whole malformed %s entry while preserving valid neighbors and original bytes', (_label, scope) => {
        const storage = memoryStorage();
        const entry = scope => ({ scope, retrieval_mode: 'lexical', submitted_at: '2026-10-10T00:00:00Z' });
        const raw = JSON.stringify({ version: 1, entries: [entry(scope), entry(searchScope('Retained SQL'))] });
        storage.setItem(JOB_BROWSER_SEARCH_HISTORY_KEY, raw);
        expect(readJobBrowserSearchHistory(storage).map(item => item.scope.layers[0].text_expression)).toEqual(['Retained SQL']);
        expect(storage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY)).toBe(raw);
    });

    it('deduplicates criteria with different layer IDs and retains newest original IDs', () => {
        const storage = memoryStorage();
        const older = searchScope('Python');
        const newer = { layers: [{ ...older.layers[0], client_id: 'refine-3' }] };
        recordJobBrowserSearchHistory(storage, { scope: older, retrievalMode: 'lexical' });
        recordJobBrowserSearchHistory(storage, { scope: newer, retrievalMode: 'lexical' });
        const entries = readJobBrowserSearchHistory(storage);
        expect(entries).toHaveLength(1);
        expect(entries[0].scope.layers[0].client_id).toBe('refine-3');
    });

    it('collapses existing ID-only duplicates before the five-entry limit without writing', () => {
        const storage = memoryStorage();
        const entry = (id, text) => ({
            scope: { layers: [{ ...searchScope(text).layers[0], client_id: id }] },
            retrieval_mode: 'lexical', submitted_at: '2026-10-09T00:00:00.000Z',
        });
        const raw = JSON.stringify({ version: 1, entries: [
            entry('latest', 'Python'), entry('older', 'Python'),
            ...['Java', 'Rust', 'Go', 'SQL'].map(text => entry(text, text)),
        ] });
        storage.setItem(JOB_BROWSER_SEARCH_HISTORY_KEY, raw);
        const entries = readJobBrowserSearchHistory(storage);
        expect(entries.map(item => item.scope.layers[0].text_expression)).toEqual(['Python', 'Java', 'Rust', 'Go', 'SQL']);
        expect(entries[0].scope.layers[0].client_id).toBe('latest');
        expect(storage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY)).toBe(raw);
    });

    it.each(['mode', 'text', 'filter', 'order'])('preserves distinct %s criteria', difference => {
        const storage = memoryStorage();
        const scope = { layers: [searchScope('Python').layers[0], { ...searchScope('Java').layers[0], client_id: 'refine-1' }] };
        const other = structuredClone(scope);
        if (difference === 'text') other.layers[1].text_expression = 'Rust';
        if (difference === 'filter') other.layers[1].structured_filters.salary_min = 0;
        if (difference === 'order') other.layers.reverse();
        recordJobBrowserSearchHistory(storage, { scope, retrievalMode: 'lexical' });
        recordJobBrowserSearchHistory(storage, { scope: other, retrievalMode: difference === 'mode' ? 'semantic' : 'lexical' });
        expect(readJobBrowserSearchHistory(storage)).toHaveLength(2);
    });

    it('stores normalized submitted scopes, deduplicates, and keeps five newest entries', () => {
        const storage = memoryStorage();
        for (let index = 0; index < 6; index += 1) {
            recordJobBrowserSearchHistory(storage, {
                scope: searchScope(` search ${index} `),
                retrievalMode: 'lexical',
                submittedAt: `2026-10-09T00:0${index}:00.000Z`,
            });
        }

        expect(readJobBrowserSearchHistory(storage)).toHaveLength(5);
        expect(readJobBrowserSearchHistory(storage)[0].scope.layers[0].text_expression).toBe('search 5');
        expect(readJobBrowserSearchHistory(storage).at(-1).scope.layers[0].text_expression).toBe('search 1');

        recordJobBrowserSearchHistory(storage, {
            scope: searchScope(' search 3 '),
            retrievalMode: 'lexical',
            submittedAt: '2026-10-09T01:00:00.000Z',
        });
        const entries = readJobBrowserSearchHistory(storage);
        expect(entries).toHaveLength(5);
        expect(entries[0]).toMatchObject({
            submitted_at: '2026-10-09T01:00:00.000Z',
            scope: expect.objectContaining({
                layers: [expect.objectContaining({ text_expression: 'search 3' })],
            }),
        });
        expect(entries.filter((entry) => entry.scope.layers[0].text_expression === 'search 3')).toHaveLength(1);
    });

    it('ignores malformed or old-version payloads', () => {
        const storage = memoryStorage();
        storage.setItem(JOB_BROWSER_SEARCH_HISTORY_KEY, JSON.stringify({
            version: 0,
            entries: [{ scope: searchScope('old'), retrieval_mode: 'lexical', submitted_at: new Date().toISOString() }],
        }));
        expect(readJobBrowserSearchHistory(storage)).toEqual([]);

        storage.setItem(JOB_BROWSER_SEARCH_HISTORY_KEY, JSON.stringify({
            version: 1,
            entries: [
                { scope: searchScope('valid'), retrieval_mode: 'lexical', submitted_at: 'invalid' },
                { scope: searchScope('also valid'), retrieval_mode: 'unknown', submitted_at: new Date().toISOString() },
            ],
        }));
        expect(readJobBrowserSearchHistory(storage)).toEqual([]);
    });

    it('fails closed when local storage throws', () => {
        const storage = {
            getItem: () => { throw new Error('blocked'); },
            setItem: () => { throw new Error('quota'); },
            removeItem: () => { throw new Error('blocked'); },
        };

        expect(readJobBrowserSearchHistory(storage)).toEqual([]);
        expect(recordJobBrowserSearchHistory(storage, {
            scope: searchScope('safe'),
            retrievalMode: 'lexical',
        })).toHaveLength(0);
    });

    it('does not write entries with unsupported modes or timestamps', () => {
        const storage = memoryStorage();
        expect(recordJobBrowserSearchHistory(storage, {
            scope: searchScope('unsupported'),
            retrievalMode: 'unknown',
            submittedAt: '2026-10-09T00:00:00.000Z',
        })).toEqual([]);
        expect(recordJobBrowserSearchHistory(storage, {
            scope: searchScope('invalid date'),
            retrievalMode: 'lexical',
            submittedAt: 'invalid',
        })).toEqual([]);
        expect(storage.getItem(JOB_BROWSER_SEARCH_HISTORY_KEY)).toBeNull();
    });
});
