import { describe, expect, it, vi } from 'vitest';
import { createEmptyJobBrowserLayer } from './jobBrowserScopeUtils';
import { JOB_BROWSER_SAVED_SEARCHES_KEY, readJobBrowserSavedSearches, removeJobBrowserSavedSearch, saveJobBrowserSearch } from './jobBrowserSavedSearches';

function storage() {
    const values = new Map();
    return { getItem: vi.fn(key => values.get(key) ?? null), setItem: vi.fn((key, value) => values.set(key, value)), removeItem: vi.fn(key => values.delete(key)) };
}
const scope = () => ({ layers: [
    { ...createEmptyJobBrowserLayer('first'), text_expression: ' Python ', structured_filters: {
        ...createEmptyJobBrowserLayer().structured_filters, salary_min: 0, location: ' Hong Kong ',
        posted_date_from: '2026-10-01', posted_date_to: '2026-10-07', skill_ids: ['retained-id'],
    } }, { ...createEmptyJobBrowserLayer('second'), text_expression: 'SQL' },
] });
const save = (store, name = 'Daily review', mode = 'lexical') => saveJobBrowserSearch(store, { name, scope: scope(), retrievalMode: mode });

describe('named local search persistence', () => {
    it.each(['missing', 'getter', 'format'])('marks %s reads unavailable instead of a known empty collection', kind => {
        const store = storage();
        if (kind === 'getter') store.getItem.mockImplementation(() => { throw Error('private getter'); });
        if (kind === 'format') store.setItem(JOB_BROWSER_SAVED_SEARCHES_KEY, JSON.stringify({ version: 99, entries: [] }));
        const result = readJobBrowserSavedSearches(kind === 'missing' ? null : store);
        expect(result.storageUnavailable).toBe(true); expect(result.error).toBeTruthy();
        expect(result.error).not.toContain('private getter');
        expect(readJobBrowserSavedSearches(storage())).toMatchObject({ entries: [], error: null, storageUnavailable: false });
    });

    it('distinguishes rejected names before reading from unavailable persisted collections', () => {
        const store = storage();
        store.getItem.mockImplementation(() => { throw Error('blocked'); });
        expect(save(store, '').storageUnavailable).toBeUndefined(); expect(store.getItem).not.toHaveBeenCalled();
        expect(save(store, 'valid').storageUnavailable).toBe(true);
        expect(removeJobBrowserSavedSearch(store, 'some-id').storageUnavailable).toBe(true);
    });

    it('publishes the freshly acknowledged collection with a duplicate rejection without writing', () => {
        const store = storage(); save(store, 'Daily review'); save(store, 'Fresh other entry');
        const raw = store.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY); store.setItem.mockClear();
        const result = save(store, 'DAILY REVIEW');
        expect(result.error).toMatch(/already uses this name/); expect(result.storageUnavailable).toBe(false);
        expect(result.entries.map(entry => entry.name)).toEqual(['Fresh other entry', 'Daily review']);
        expect(store.setItem).not.toHaveBeenCalled(); expect(store.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY)).toBe(raw);
    });

    it('publishes ten acknowledged entries when a full collection rejects another name', () => {
        const store = storage(); for (let index = 0; index < 10; index++) save(store, `Name ${index}`);
        store.setItem.mockClear(); const result = save(store, 'Another');
        expect(result.error).toMatch(/10 saved searches/); expect(result.storageUnavailable).toBe(false);
        expect(result.entries).toHaveLength(10); expect(store.setItem).not.toHaveBeenCalled();
    });

    it('marks failed save/removal writes unavailable and successful acknowledgements known', () => {
        const store = storage(); save(store, 'Retained'); const id = readJobBrowserSavedSearches(store).entries[0].id;
        const raw = store.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY);
        store.setItem.mockImplementationOnce(() => { throw Error('quota'); });
        expect(save(store, 'New').storageUnavailable).toBe(true);
        store.setItem.mockImplementationOnce(() => { throw Error('quota'); });
        expect(removeJobBrowserSavedSearch(store, id).storageUnavailable).toBe(true);
        expect(store.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY)).toBe(raw);
        expect(save(store, 'New').storageUnavailable).toBe(false);
        expect(removeJobBrowserSavedSearch(store, id).storageUnavailable).toBe(false);
    });
    it.each(['lexical', 'semantic', 'hybrid'])('round-trips complete ordered %s criteria, zero, IDs and exact dates separately from other keys', mode => {
        const store = storage();
        store.setItem('job-browser-search-history:v1', 'history'); store.setItem('job-browser-applied-scope:v1', 'session');
        const input = scope(); const before = JSON.stringify(input);
        const result = saveJobBrowserSearch(store, { name: ' 常用 Python ', scope: input, retrievalMode: mode });
        expect(result.error).toBeNull();
        expect(readJobBrowserSavedSearches(store)).toEqual(result);
        const entry = result.entries[0];
        expect(entry).toMatchObject({ name: '常用 Python', retrieval_mode: mode, date_policy: 'fixed', ordering: 'server_default' });
        expect(entry.scope.layers.map(layer => [layer.client_id, layer.text_expression])).toEqual([['first', 'Python'], ['second', 'SQL']]);
        expect(entry.scope.layers[0].structured_filters).toMatchObject({ salary_min: '0', location: 'Hong Kong', skill_ids: ['retained-id'], posted_date_from: '2026-10-01', posted_date_to: '2026-10-07' });
        expect(JSON.stringify(input)).toBe(before);
        expect(store.getItem('job-browser-search-history:v1')).toBe('history'); expect(store.getItem('job-browser-applied-scope:v1')).toBe('session');
    });

    it.each(['', ' ', 'x'.repeat(81)])('rejects invalid name length without a write', name => {
        const store = storage(); expect(save(store, name).error).toMatch(/search name/i); expect(store.setItem).not.toHaveBeenCalled();
    });

    it('does not overwrite case-insensitive duplicate names or evict at the limit; explicit removal permits another name', () => {
        const store = storage(); save(store, 'Daily review');
        const original = store.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY);
        expect(save(store, ' DAILY REVIEW ').error).toMatch(/already uses this name/);
        expect(store.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY)).toBe(original);
        for (let index = 1; index < 10; index++) expect(save(store, `Review ${index}`).error).toBeNull();
        const full = store.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY);
        expect(save(store, 'eleventh').error).toMatch(/10 saved searches/);
        expect(store.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY)).toBe(full);
        const id = readJobBrowserSavedSearches(store).entries[3].id;
        expect(removeJobBrowserSavedSearch(store, id).entries).toHaveLength(9);
        expect(save(store, 'eleventh').entries).toHaveLength(10);
    });

    it.each(['version', 'policy', 'mode', 'layer', 'filter', 'source', 'duplicate', 'duplicate-layer'])('reports incompatible %s data without normalizing it to an empty search or overwriting it', kind => {
        const store = storage(); save(store);
        const data = JSON.parse(store.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY));
        if (kind === 'version') data.version = 99;
        if (kind === 'policy') data.entries[0].date_policy = 'rolling';
        if (kind === 'mode') data.entries[0].retrieval_mode = 'unsupported';
        if (kind === 'layer') data.entries[0].scope.layers[0] = null;
        if (kind === 'filter') data.entries[0].scope.layers[0].structured_filters.skill_ids = {};
        if (kind === 'source') data.entries[0].scope.layers[0].structured_filters.source_site = 'unsupported';
        if (kind === 'duplicate') data.entries.push(data.entries[0]);
        if (kind === 'duplicate-layer') data.entries[0].scope.layers[1].client_id = data.entries[0].scope.layers[0].client_id;
        const raw = JSON.stringify(data); store.setItem(JOB_BROWSER_SAVED_SEARCHES_KEY, raw); store.setItem.mockClear();
        expect(readJobBrowserSavedSearches(store).error).toMatch(/unsupported format/);
        expect(save(store, 'new').error).toMatch(/unsupported format/);
        expect(removeJobBrowserSavedSearch(store, data.entries[0].id).error).toMatch(/unsupported format/);
        expect(store.setItem).not.toHaveBeenCalled(); expect(store.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY)).toBe(raw);
    });

    it('preserves fresh externally added entries on save and delete rather than overwriting a stale component list', () => {
        const store = storage(); save(store, 'first'); const first = readJobBrowserSavedSearches(store).entries[0];
        save(store, 'second'); const result = save(store, 'third');
        expect(result.entries.map(entry => entry.name)).toEqual(['third', 'second', 'first']);
        expect(removeJobBrowserSavedSearch(store, first.id).entries.map(entry => entry.name)).toEqual(['third', 'second']);
    });

    it.each(['get', 'set', 'missing', 'json'])('reports %s storage failure without false success and permits explicit recovery', failure => {
        const store = storage(); save(store, 'first'); const raw = store.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY);
        if (failure === 'get') store.getItem.mockImplementationOnce(() => { throw Error('blocked'); });
        if (failure === 'set') store.setItem.mockImplementationOnce(() => { throw Error('quota'); });
        if (failure === 'json') store.setItem(JOB_BROWSER_SAVED_SEARCHES_KEY, '{bad');
        const result = save(failure === 'missing' ? null : store, 'new');
        expect(result.error).toMatch(/could not be accessed/); expect(result.entries).toBeUndefined();
        if (failure === 'json') store.setItem(JOB_BROWSER_SAVED_SEARCHES_KEY, raw);
        expect(store.getItem(JOB_BROWSER_SAVED_SEARCHES_KEY)).toBe(raw);
        expect(save(store, 'new').entries).toHaveLength(2);
    });

    it('keeps all-jobs criteria explicit and rejects malformed draft values before any storage write', () => {
        const store = storage();
        expect(saveJobBrowserSearch(store, { name: 'All', scope: { layers: [] }, retrievalMode: 'lexical' }).entries[0].scope.layers).toEqual([]);
        store.setItem.mockClear();
        expect(saveJobBrowserSearch(store, { name: 'bad', scope: { layers: [null] }, retrievalMode: 'lexical' }).error).toMatch(/criteria could not be saved/);
        expect(store.setItem).not.toHaveBeenCalled();
    });
});
