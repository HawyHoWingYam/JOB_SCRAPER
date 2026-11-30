function textValue(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function formatErrorArray(values) {
  const formatted = values
    .map((item) => {
      const direct = textValue(item);
      if (direct) return direct;
      if (!item || typeof item !== 'object') return null;

      const path = Array.isArray(item.loc)
        ? item.loc.filter((segment) => segment !== 'body').join('.')
        : '';
      const message =
        textValue(item.msg)
        || textValue(item.message)
        || textValue(item.error_message)
        || textValue(item.reason);

      if (path && message) return `${path}: ${message}`;
      return message;
    })
    .filter(Boolean)
    .join('; ');

  return formatted || null;
}

/**
 * Shared error-detail formatting for API responses.
 * Handles Pydantic validation arrays, backend error_message payloads, nested
 * diagnostics, and plain strings without exposing JavaScript object coercion.
 */
export function formatApiErrorDetail(detail, fallback) {
  if (!detail) return fallback ?? null;

  const direct = textValue(detail);
  if (direct) return direct;

  if (Array.isArray(detail)) {
    return formatErrorArray(detail) || fallback || null;
  }

  if (typeof detail === 'object') {
    const message =
      textValue(detail.message)
      || textValue(detail.error_message)
      || textValue(detail.reason)
      || textValue(detail.title);
    if (message) return message;

    for (const key of ['detail', 'errors', 'issues', 'details']) {
      const nested = detail[key];
      if (!nested || nested === detail) continue;
      const formatted = Array.isArray(nested)
        ? formatErrorArray(nested)
        : formatApiErrorDetail(nested, null);
      if (formatted) return formatted;
    }

    const code = textValue(detail.code);
    if (code) return code;
  }

  return fallback ?? null;
}
