const object = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value) => typeof value === "string" && Boolean(value.trim());
const optionalText = (value) => value == null || typeof value === "string";
const optionalBoolean = (value) => value == null || typeof value === "boolean";
const optionalCount = (value) =>
  value == null || (Number.isSafeInteger(value) && value > 0);
const unique = (rows, key, valid) =>
  Array.isArray(rows) &&
  rows.every(valid) &&
  new Set(rows.map((row) => row[key])).size === rows.length;

const field = (value) =>
  object(value) &&
  text(value.key) &&
  text(value.label) &&
  optionalText(value.request_key) &&
  optionalText(value.requestKey);
const provider = (value) =>
  object(value) &&
  text(value.key) &&
  text(value.label) &&
  optionalText(value.description) &&
  optionalText(value.secret_request_key) &&
  unique(value.fields, "key", field);
const format = (value) =>
  object(value) && text(value.value) && text(value.label);

function catalogProviders(catalog) {
  if (!object(catalog)) return null;
  if (
    catalog.providers !== undefined &&
    !unique(catalog.providers, "key", provider)
  )
    return null;
  if (
    catalog.providers_by_key !== undefined &&
    !object(catalog.providers_by_key)
  )
    return null;
  // Array entries override keyed metadata in the existing UI. Do not reject an
  // unused stale keyed entry when its effective array entry is valid.
  const resolved = { ...catalog.providers_by_key };
  for (const item of catalog.providers || []) resolved[item.key] = item;
  if (
    !Object.entries(resolved).every(
      ([key, item]) => provider(item) && item.key === key,
    )
  )
    return null;
  const providers = Object.values(resolved);
  if (providers.length === 0) return null;
  const options = catalog.custom_api_format_options;
  if (options !== undefined && !unique(options, "value", format)) return null;
  if (
    providers.some((item) =>
      item.fields.some((item) => item.key === "api_format"),
    ) &&
    !options?.length
  )
    return null;
  return providers;
}

function configuration(value, providers) {
  if (
    !object(value) ||
    !["llm_provider", "company_llm_provider"].every((key) =>
      optionalText(value[key]),
    ) ||
    ![
      "ai_enrichment_run_concurrency",
      "company_ai_enrichment_run_concurrency",
    ].every((key) => optionalCount(value[key]))
  )
    return false;
  return providers.every((provider) =>
    ["", "company_"].every((prefix) => {
      const config = value[`${prefix}${provider.key}`];
      return (
        config == null ||
        (object(config) &&
          optionalBoolean(config.has_api_key) &&
          optionalText(config.api_key_preview) &&
          provider.fields.every((field) => optionalText(config[field.key])))
      );
    }),
  );
}

function runtime(value) {
  if (value == null) return true;
  return (
    object(value) &&
    ["is_ready", "requires_test", "is_degraded"].every((key) =>
      optionalBoolean(value[key]),
    ) &&
    [
      "configured_provider",
      "active_provider",
      "provider",
      "model",
      "degradation_reason",
      "last_test_status",
      "last_tested_at",
      "last_test_error",
    ].every((key) => optionalText(value[key])) &&
    (value.web_search == null ||
      (object(value.web_search) &&
        optionalBoolean(value.web_search.available) &&
        optionalText(value.web_search.reason)))
  );
}

export function decodeAISettingsResponse(payload) {
  const providers =
    object(payload) && catalogProviders(payload.provider_catalog);
  if (
    !providers ||
    !configuration(payload.persisted_config, providers) ||
    !configuration(payload.effective_config, providers) ||
    !runtime(payload.runtime_status) ||
    !runtime(payload.company_runtime_status)
  ) {
    throw new Error("Saved runtime response is incomplete.");
  }
  return payload;
}
