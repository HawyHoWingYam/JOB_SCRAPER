const RETRIEVAL_MODES = new Set(['lexical', 'semantic', 'hybrid']);

export function isJobRetrievalMode(value) {
    return RETRIEVAL_MODES.has(value);
}
