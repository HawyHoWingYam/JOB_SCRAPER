export function normalizeRequestError(error, fallback = 'Request failed.') {
    const message = typeof error === 'string' ? error : error?.message;
    return {
        message: message || fallback,
        requestId: typeof error?.requestId === 'string' && error.requestId.trim()
            ? error.requestId.trim()
            : null,
    };
}

export function requestErrorMessage(error, fallback = '') {
    if (typeof error === 'string') return error;
    return error?.message || fallback;
}
