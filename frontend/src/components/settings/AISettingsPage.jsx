import { createElement, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BrainCircuit,
  Eye,
  EyeOff,
  Gauge,
  KeyRound,
  Layers3,
  Save,
  Settings2,
  ShieldCheck,
  FlaskConical,
} from "lucide-react";
import { buildSettingsRoute, parseSettingsRoute } from "./settingsRoute";
import { apiPath } from "../../api/base";
import { apiFetchJson } from "../../api/client";
import { decodeAISettingsResponse } from "./aiSettingsResponse";
import RequestDiagnostic from "../RequestDiagnostic";
import { normalizeRequestError } from "../requestDiagnosticUtils";
import ScraperPacingSettings from "./ScraperPacingSettings";
import { formatControlDateTime } from "../../features/taskControl/shared/controlTime";
import "./AISettingsPage.css";

const PROFILE_LABELS = {
  jobs: "AI Enrichment",
  companies: "Companies",
};
// A Company probe can spend two 120s model attempts and two 180s search
// attempts. Leave margin for transport retry delays and response consumption.
const PROFILE_PROBE_TIMEOUT_MS = 660000;

function focusRuntimeSection(id) {
  const section = document.getElementById(`settings-${id}`);
  section?.scrollIntoView?.({ block: "start", inline: "nearest" });
  section?.focus({ preventScroll: true });
}

function getProviderCatalog(payload) {
  return payload?.provider_catalog || {};
}

function getProviderCatalogProvidersByKey(payload) {
  const providerCatalog = getProviderCatalog(payload);
  const providersByKey =
    providerCatalog?.providers_by_key &&
    typeof providerCatalog.providers_by_key === "object" &&
    !Array.isArray(providerCatalog.providers_by_key)
      ? providerCatalog.providers_by_key
      : {};
  const providers = Array.isArray(providerCatalog?.providers)
    ? providerCatalog.providers
    : [];

  if (providers.length === 0) {
    return providersByKey;
  }

  return Object.fromEntries(
    Object.entries(providersByKey).concat(
      providers
        .filter((provider) => provider?.key)
        .map((provider) => [provider.key, provider]),
    ),
  );
}

function getProviderCatalogProviders(payload) {
  const providerCatalog = getProviderCatalog(payload);
  if (
    Array.isArray(providerCatalog?.providers) &&
    providerCatalog.providers.length > 0
  ) {
    return providerCatalog.providers;
  }

  return Object.values(getProviderCatalogProvidersByKey(payload));
}

function getProviderMetadata(payload, provider) {
  if (!provider) {
    return null;
  }

  return getProviderCatalogProvidersByKey(payload)?.[provider] || null;
}

function toProviderLabel(payload, provider) {
  return (
    getProviderMetadata(payload, provider)?.label ||
    String(provider || "Unknown")
  );
}

function getProviderDescription(payload, provider) {
  return getProviderMetadata(payload, provider)?.description || "";
}

function getProviderFields(payload, provider) {
  const fields = getProviderMetadata(payload, provider)?.fields;
  return Array.isArray(fields) ? fields : [];
}

function getProviderSecretRequestKey(payload, provider) {
  return getProviderMetadata(payload, provider)?.secret_request_key || null;
}

function getCustomApiFormatOptions(payload) {
  const options = getProviderCatalog(payload)?.custom_api_format_options;
  return Array.isArray(options) ? options : [];
}

function getDefaultApiFormatValue(payload) {
  const options = getCustomApiFormatOptions(payload);

  if (options.some((option) => option.value === "anthropic")) {
    return "anthropic";
  }

  return options[0]?.value || "";
}

function getProviderFieldRequestKey(field) {
  return field?.request_key || field?.requestKey || null;
}

function getProviderSetupLabel(payload, provider) {
  const editableFieldCount =
    getProviderFields(payload, provider).length +
    (getProviderSecretRequestKey(payload, provider) ? 1 : 0);

  if (editableFieldCount === 0) {
    return "No credentials required";
  }

  return editableFieldCount === 1
    ? "1 setting"
    : `${editableFieldCount} settings`;
}

function getProfileProviderKey(profileKey) {
  return profileKey === "companies" ? "company_llm_provider" : "llm_provider";
}

function getScopedProviderConfigKey(profileKey, provider) {
  return profileKey === "companies" ? `company_${provider}` : provider;
}

function getSelectedProvider(payload, profileKey) {
  const providerKey = getProfileProviderKey(profileKey);
  return (
    payload?.persisted_config?.[providerKey] ||
    payload?.effective_config?.[providerKey] ||
    "mock"
  );
}

function getProviderConfig(payload, profileKey, provider) {
  const configKey = getScopedProviderConfigKey(profileKey, provider);
  return (
    payload?.persisted_config?.[configKey] ||
    payload?.effective_config?.[configKey] ||
    {}
  );
}

function getProfileSecretKey(payload, profileKey, provider) {
  const secretRequestKey = getProviderSecretRequestKey(payload, provider);
  if (!secretRequestKey) {
    return null;
  }

  return profileKey === "companies"
    ? `company_${secretRequestKey}`
    : secretRequestKey;
}

function getProviderInitialValue(payload, profileKey, provider, key) {
  const persistedValue =
    payload?.persisted_config?.[
      getScopedProviderConfigKey(profileKey, provider)
    ]?.[key];
  if (persistedValue !== null && persistedValue !== undefined) {
    return String(persistedValue);
  }

  const effectiveValue =
    payload?.effective_config?.[
      getScopedProviderConfigKey(profileKey, provider)
    ]?.[key];
  if (effectiveValue !== null && effectiveValue !== undefined) {
    return String(effectiveValue);
  }

  return "";
}

function normalizeApiFormatValue(value, payload) {
  const options = getCustomApiFormatOptions(payload);

  if (
    value === "openai" &&
    options.some((option) => option.value === "openai_responses")
  ) {
    return "openai_responses";
  }

  if (options.some((option) => option.value === value)) {
    return value;
  }

  return getDefaultApiFormatValue(payload) || value || "";
}

function getProviderFieldValue(field, value, payload) {
  if (field?.key === "api_format") {
    return normalizeApiFormatValue(value, payload);
  }

  return value ?? "";
}

function createProfileState(payload, profileKey) {
  const selectedProvider = getSelectedProvider(payload, profileKey);
  const providerKeys = [
    ...new Set(
      getProviderCatalogProviders(payload)
        .map((provider) => provider?.key)
        .concat(selectedProvider)
        .filter(Boolean),
    ),
  ];

  return {
    llm_provider: selectedProvider,
    providers: providerKeys.reduce((accumulator, provider) => {
      const providerValues = { api_key: "" };

      for (const field of getProviderFields(payload, provider)) {
        providerValues[field.key] = getProviderFieldValue(
          field,
          getProviderInitialValue(payload, profileKey, provider, field.key),
          payload,
        );
      }

      accumulator[provider] = providerValues;
      return accumulator;
    }, {}),
  };
}

function createFormState(payload) {
  return {
    jobs: createProfileState(payload, "jobs"),
    companies: createProfileState(payload, "companies"),
    ai_enrichment_run_concurrency: String(
      payload?.persisted_config?.ai_enrichment_run_concurrency ??
        payload?.effective_config?.ai_enrichment_run_concurrency ??
        "",
    ),
    company_ai_enrichment_run_concurrency: String(
      payload?.persisted_config?.company_ai_enrichment_run_concurrency ??
        payload?.effective_config?.company_ai_enrichment_run_concurrency ??
        payload?.persisted_config?.ai_enrichment_run_concurrency ??
        payload?.effective_config?.ai_enrichment_run_concurrency ??
        "",
    ),
  };
}

function createSecretVisibilityState() {
  return {
    jobs: false,
    companies: false,
  };
}

function getValidationFieldKeys(settingsPayload) {
  const keys = new Set([
    "ai_enrichment_run_concurrency",
    "company_ai_enrichment_run_concurrency",
  ]);

  for (const provider of getProviderCatalogProviders(settingsPayload)) {
    for (const field of getProviderFields(settingsPayload, provider?.key)) {
      const requestKey = getProviderFieldRequestKey(field);
      if (requestKey) {
        keys.add(requestKey);
        keys.add(`company_${requestKey}`);
      }
    }

    const secretRequestKey = getProviderSecretRequestKey(
      settingsPayload,
      provider?.key,
    );
    if (secretRequestKey) {
      keys.add(secretRequestKey);
      keys.add(`company_${secretRequestKey}`);
    }
  }

  return keys;
}

function parseValidationErrors(detail, settingsPayload) {
  if (!Array.isArray(detail)) {
    return {
      fieldErrors: {},
      lines: ["Failed to save AI runtime settings."],
    };
  }

  const knownFieldKeys = getValidationFieldKeys(settingsPayload);
  const fieldErrors = {};
  const lines = detail.map((item) => {
    const location = Array.isArray(item?.loc)
      ? item.loc.slice(1).join(".")
      : "settings";
    const message = item?.msg || "Invalid value";
    const fieldKey =
      Array.isArray(item?.loc) &&
      item.loc.length === 2 &&
      item.loc[0] === "body" &&
      typeof item.loc[1] === "string" &&
      knownFieldKeys.has(item.loc[1])
        ? item.loc[1]
        : null;
    if (fieldKey && !fieldErrors[fieldKey]) {
      fieldErrors[fieldKey] = message;
    }
    return `${location}: ${message}`;
  });

  return { fieldErrors, lines };
}

function formatValidationErrors(detail) {
  return parseValidationErrors(detail).lines;
}

function appendSecret(body, requestKey, value) {
  const nextValue = value ?? "";
  if (!(requestKey in body) || nextValue) {
    body[requestKey] = nextValue;
  }
}

function buildRequestBody(formState, settingsPayload) {
  const body = {
    llm_provider: formState.jobs.llm_provider,
    company_llm_provider: formState.companies.llm_provider,
    ai_enrichment_run_concurrency: Number(
      formState.ai_enrichment_run_concurrency,
    ),
    company_ai_enrichment_run_concurrency: Number(
      formState.company_ai_enrichment_run_concurrency,
    ),
  };

  for (const [profileKey, prefix] of [
    ["jobs", ""],
    ["companies", "company_"],
  ]) {
    const profile = formState[profileKey];
    const provider = profile.llm_provider;
    const providerValues = profile.providers[provider] || {};

    for (const field of getProviderFields(settingsPayload, provider)) {
      const requestKey = getProviderFieldRequestKey(field);
      if (!requestKey) {
        continue;
      }

      body[`${prefix}${requestKey}`] = getProviderFieldValue(
        field,
        providerValues[field.key],
        settingsPayload,
      );
    }

    const secretRequestKey = getProfileSecretKey(
      settingsPayload,
      profileKey,
      provider,
    );
    if (secretRequestKey) {
      appendSecret(body, secretRequestKey, providerValues.api_key);
    }
  }

  return body;
}

function buildProfileTestPayload(profileKey, formState, settingsPayload) {
  const profile = formState[profileKey];
  const provider = profile.llm_provider;
  const values = profile.providers[provider] || {};
  const providerPayload = {
    llm_provider: provider,
  };

  for (const field of getProviderFields(settingsPayload, provider)) {
    const requestKey = getProviderFieldRequestKey(field);
    if (!requestKey) {
      continue;
    }

    providerPayload[requestKey] = getProviderFieldValue(
      field,
      values[field.key],
      settingsPayload,
    );
  }

  const secretRequestKey = getProviderSecretRequestKey(
    settingsPayload,
    provider,
  );
  if (secretRequestKey) {
    appendSecret(providerPayload, secretRequestKey, values.api_key);
  }

  return {
    scope: profileKey,
    profile: providerPayload,
  };
}

function formatProbeLatency(latencyMs) {
  return latencyMs === null || latencyMs === undefined
    ? "Latency unavailable"
    : `${latencyMs} ms`;
}

function buildProfileTestFeedback(profileKey, payload) {
  const modelCheck = payload?.model_check;
  const webSearchCheck = payload?.web_search_check;

  if (profileKey !== "companies" || !modelCheck) {
    return {
      tone: "success",
      title: "Configuration test passed",
      lines: [
        `${PROFILE_LABELS[profileKey]} provider responded successfully.`,
        formatProbeLatency(payload?.latency_ms),
      ],
    };
  }

  const lines = [
    `Model check passed (${formatProbeLatency(modelCheck.latency_ms)})`,
  ];
  const hasWebSearchWarning = Boolean(webSearchCheck) && !webSearchCheck.ok;

  if (webSearchCheck) {
    if (webSearchCheck.ok) {
      lines.push(
        `Web search check passed (${formatProbeLatency(webSearchCheck.latency_ms)})`,
      );
    } else if (webSearchCheck.supported === false) {
      lines.push(
        `Web search unavailable: ${webSearchCheck.error_message || "This provider does not support web search."}`,
      );
    } else {
      lines.push(
        `Web search warning: ${webSearchCheck.error_message || "Web search probe failed."}`,
      );
    }
  }

  return {
    tone: hasWebSearchWarning ? "warning" : "success",
    title: hasWebSearchWarning
      ? "Configuration test passed with warnings"
      : "Configuration test passed",
    lines,
  };
}

function SummaryCard({ icon, label, value, hint, tone = "default" }) {
  return (
    <article className={`ai-settings-summary-card glass-panel tone-${tone}`}>
      <div className="ai-settings-summary-icon">
        {createElement(icon, { size: 18 })}
      </div>
      <div className="ai-settings-summary-copy">
        <span>{label}</span>
        <strong>{value}</strong>
        {hint ? <small>{hint}</small> : null}
      </div>
    </article>
  );
}

function getRuntimeStateLabel(runtimeStatus) {
  if (runtimeStatus?.is_ready === true) {
    return "Ready";
  }
  if (runtimeStatus?.requires_test) {
    return "Needs test";
  }
  return runtimeStatus?.is_ready === false ? "Blocked" : "Unavailable";
}

function getRuntimeTone(state) {
  if (state === 'Ready') return 'success';
  if (state === 'Needs test') return 'warning';
  if (state === 'Blocked') return 'error';
  return 'default';
}

function getAggregateRuntimeState(jobRuntimeStatus, companyRuntimeStatus) {
  const states = [
    getRuntimeStateLabel(jobRuntimeStatus),
    getRuntimeStateLabel(companyRuntimeStatus),
  ];

  if (states.every((state) => state === "Ready")) {
    return "Ready";
  }
  if (states.includes("Needs test")) {
    return "Needs test";
  }
  if (states.includes('Unavailable')) return 'Unavailable';
  return "Blocked";
}

function getProfileSummaryProviderValue(
  profileKey,
  runtimeStatus,
  formProfile,
  settingsPayload,
) {
  const providerKey = getProfileProviderKey(profileKey);
  const configuredProvider =
    runtimeStatus?.configured_provider ||
    settingsPayload?.persisted_config?.[providerKey] ||
    settingsPayload?.effective_config?.[providerKey] ||
    null;

  if (configuredProvider) {
    return toProviderLabel(settingsPayload, configuredProvider);
  }

  const draftProvider = formProfile?.llm_provider;
  if (draftProvider && draftProvider !== "mock") {
    return toProviderLabel(settingsPayload, draftProvider);
  }

  return "Not configured";
}

function FeedbackBanner({ feedback, label, role = 'alert', focus = true, focusKey = feedback }) {
  const ref = useRef(null);
  const announcedRef = useRef(null);
  useEffect(() => {
    if (feedback && focus && announcedRef.current !== focusKey) {
      announcedRef.current = focusKey;
      ref.current?.focus();
    }
  }, [feedback, focus, focusKey]);
  if (!feedback) {
    return null;
  }

  return (
    <div
      ref={ref}
      tabIndex={-1}
      className={`ai-settings-message ai-settings-message-${feedback.tone} glass-panel`}
      role={role}
      aria-label={label}
    >
      <div className="ai-settings-message-title-row">
        {feedback.tone !== "success" ? (
          <AlertTriangle size={18} />
        ) : (
          <ShieldCheck size={18} />
        )}
        <strong>{feedback.title}</strong>
      </div>
      {feedback.lines?.length ? (
        <div className="ai-settings-message-copy">
          {feedback.lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function formatProfileTestTime(value) {
  // Settings stores UTC in timezone-free DateTime columns. Keep explicit
  // offsets intact; normalize their ISO serialization before local formatting.
  const utcValue = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(value)
    ? `${value}Z`
    : value;
  return formatControlDateTime(utcValue);
}

function ProfileReadiness({ profileLabel, profileKey, settingsPayload, draftChanged, statusReadPhase }) {
  const runtime = settingsPayload?.[profileKey === 'jobs' ? 'runtime_status' : 'company_runtime_status'];
  const state = getRuntimeStateLabel(runtime);
  const current = statusReadPhase === 'current';
  const testLabels = { passed: 'Passed', failed: 'Failed', untested: 'Not tested' };
  const provider = runtime && 'configured_provider' in runtime
    ? runtime.configured_provider
    : settingsPayload?.persisted_config?.[getProfileProviderKey(profileKey)] || settingsPayload?.effective_config?.[getProfileProviderKey(profileKey)];
  return (
    <div className={`ai-settings-profile-readiness tone-${current ? getRuntimeTone(state) : 'default'}`} role="region" aria-label={`${profileLabel} saved runtime`}>
      <dl>
        <div><dt>Saved provider</dt><dd>{provider ? toProviderLabel(settingsPayload, provider) : 'Not configured'}</dd></div>
        <div><dt>{current ? 'Saved runtime' : 'Last known saved runtime'}</dt><dd>{state}</dd></div>
        <div><dt>Recorded test status</dt><dd>{testLabels[runtime?.last_test_status] || 'Unavailable'}</dd></div>
        <div><dt>Current draft</dt><dd>{draftChanged ? 'Unsaved changes' : 'Matches saved configuration'}</dd></div>
      </dl>
      {runtime?.last_tested_at && <p>Last probe: {formatProfileTestTime(runtime.last_tested_at)}</p>}
      {statusReadPhase !== 'current' && <p>{statusReadPhase === 'checking' ? 'Refreshing saved status...' : 'Saved status is not current. Use Refresh saved status to check again.'}</p>}
      {state !== 'Ready' && <p>{runtime?.degradation_reason || (provider ? 'Test the intended configuration successfully before running.' : 'Choose a provider, test its configuration, then save it.')}</p>}
      {runtime?.last_test_error && <p>Last probe error: {runtime.last_test_error}</p>}
      {profileKey === 'companies' && <p>{typeof runtime?.web_search?.available !== 'boolean'
        ? 'Web Search status unavailable.'
        : runtime.web_search.available ? 'Web Search available.' : `Web Search unavailable: ${runtime.web_search.reason || 'Test the Company profile to check search support.'}`}</p>}
    </div>
  );
}

function ProfileSection({
  profileKey,
  profileLabel,
  formState,
  settingsPayload,
  saving,
  testing,
  isSecretVisible,
  toggleSecretVisibility,
  updateProfileProvider,
  updateProfileField,
  onTestProfile,
  draftTest,
  latestTestProfile,
  statusReadPhase,
  validationErrors,
  onClearValidationError,
}) {
  const catalogProviders = getProviderCatalogProviders(settingsPayload);
  const selectedProvider =
    formState?.llm_provider || getSelectedProvider(settingsPayload, profileKey);
  const selectedProviderLabel = toProviderLabel(
    settingsPayload,
    selectedProvider,
  );
  const providerFields = getProviderFields(settingsPayload, selectedProvider);
  const providerValues = formState?.providers?.[selectedProvider] || {};
  const providerConfig = getProviderConfig(
    settingsPayload,
    profileKey,
    selectedProvider,
  );
  const hasSavedApiKey = Boolean(providerConfig?.has_api_key);
  const providerDescription = getProviderDescription(
    settingsPayload,
    selectedProvider,
  );
  const secretRequestKey = getProviderSecretRequestKey(
    settingsPayload,
    selectedProvider,
  );
  const customApiFormatOptions = getCustomApiFormatOptions(settingsPayload);
  const selectedApiFormat = normalizeApiFormatValue(
    providerValues.api_format || "", settingsPayload,
  );
  const selectedApiFormatLabel = customApiFormatOptions.find(
    option => option.value === selectedApiFormat,
  )?.label || selectedApiFormat;
  const showProviderSetupHint =
    providerFields.length === 0 && !secretRequestKey;
  const draftChanged = JSON.stringify(formState) !== JSON.stringify(createProfileState(settingsPayload, profileKey));
  const testMatchesDraft = draftTest?.snapshot === JSON.stringify(buildProfileTestPayload(profileKey, { [profileKey]: formState }, settingsPayload));
  const testFeedback = draftTest ? testMatchesDraft ? draftTest.feedback : {
    tone: 'info', title: 'Draft changed after this test',
    lines: ['Test the edited configuration again before relying on this result. Saving applies the current draft.'],
  } : null;
  const requestPrefix = profileKey === "companies" ? "company_" : "";
  const getFieldError = (requestKey) => validationErrors?.[`${requestPrefix}${requestKey}`];

  return (
    <section id={`settings-${profileKey}`} tabIndex={-1} className="ai-settings-panel glass-panel">
      <div className="ai-settings-section-heading">
        <div>
          <h2>{profileLabel} Profile</h2>
          <p>
            {profileLabel} keeps its own provider, credentials, and model
            settings.
          </p>
        </div>
        <button
          type="button"
          className="ai-settings-save-button"
          onClick={() => onTestProfile(profileKey)}
          disabled={saving || testing}
        >
          <FlaskConical size={16} />
          <span>
            {testing ? "Testing..." : `Test ${profileLabel} configuration`}
          </span>
        </button>
      </div>

      <ProfileReadiness profileLabel={profileLabel} profileKey={profileKey} settingsPayload={settingsPayload} draftChanged={draftChanged} statusReadPhase={statusReadPhase} />
      <FeedbackBanner feedback={testFeedback} label={`${profileLabel} draft test`} role={latestTestProfile === profileKey ? 'alert' : 'status'} focus={testMatchesDraft && latestTestProfile === profileKey} focusKey={draftTest?.feedback} />
      <p className="ai-settings-test-note">Testing sends the current draft to the provider and may incur usage charges. Save settings to apply edited configuration; testing alone does not save the draft.</p>
      <div
        className="ai-settings-provider-picker"
        role="group"
        aria-label={`${profileLabel} provider`}
      >
        {catalogProviders.map((providerMetadata) => {
          const provider = providerMetadata.key;
          const isSelected = provider === selectedProvider;

          return (
            <button
              key={provider}
              type="button"
              className={`ai-settings-provider-card ${isSelected ? "selected" : ""}`}
              aria-pressed={isSelected}
              onClick={() => updateProfileProvider(profileKey, provider)}
              disabled={saving}
            >
              <strong>{toProviderLabel(settingsPayload, provider)}</strong>
              <span>{getProviderSetupLabel(settingsPayload, provider)}</span>
              <small>{getProviderDescription(settingsPayload, provider)}</small>
            </button>
          );
        })}
      </div>

      <fieldset
        className="ai-settings-provider-group"
        aria-label={`${profileLabel} ${selectedProviderLabel} settings`}
      >
        <legend>
          {profileLabel} {selectedProviderLabel} settings
        </legend>

        <p className="ai-settings-field-hint">{providerDescription}</p>

        <div className="ai-settings-form-grid">
          {providerFields.map((field) => {
            const requestKey = getProviderFieldRequestKey(field);
            const error = requestKey ? getFieldError(requestKey) : null;
            const errorId = `${profileKey}-${selectedProvider}-${field.key}-validation-error`;
            return (
              <label className="ai-settings-field" key={field.key}>
                <span>{field.label}</span>
                {field.key === "api_format" ? (
                  <>
                    <select
                      aria-label={`${profileLabel} ${field.label}`}
                      aria-invalid={Boolean(error)}
                      aria-describedby={error ? errorId : undefined}
                      value={selectedApiFormat}
                      onChange={(event) => {
                        onClearValidationError(`${requestPrefix}${requestKey}`);
                        updateProfileField(profileKey, selectedProvider, field.key, event.target.value);
                      }}
                      disabled={saving}
                    >
                      {customApiFormatOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    <span className="ai-settings-field-hint" aria-hidden="true">
                      Selected format: {selectedApiFormatLabel}
                    </span>
                  </>
                ) : (
                  <input
                    aria-label={`${profileLabel} ${field.label}`}
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? errorId : undefined}
                    type="text"
                    value={providerValues[field.key] || ""}
                    onChange={(event) => {
                      onClearValidationError(`${requestPrefix}${requestKey}`);
                      updateProfileField(profileKey, selectedProvider, field.key, event.target.value);
                    }}
                    disabled={saving}
                  />
                )}
                {error ? <small id={errorId} className="ai-settings-field-error">{error}</small> : null}
              </label>
            );
          })}

          {secretRequestKey ? (
            <label className="ai-settings-field ai-settings-secret-field">
              <div className="ai-settings-field-label-row">
                <span>API key</span>
                {hasSavedApiKey ? (
                  <span className="ai-settings-saved-badge">
                    <KeyRound size={12} />
                    <span>API key saved</span>
                  </span>
                ) : null}
              </div>
              <div className="ai-settings-password-row">
                <input
                  aria-label={`${profileLabel} API key`}
                  aria-invalid={Boolean(getFieldError(secretRequestKey))}
                  aria-describedby={getFieldError(secretRequestKey) ? `${profileKey}-${selectedProvider}-api-key-validation-error` : undefined}
                  type={isSecretVisible ? "text" : "password"}
                  value={providerValues.api_key || ""}
                  onChange={(event) => {
                    onClearValidationError(`${requestPrefix}${secretRequestKey}`);
                    updateProfileField(
                      profileKey,
                      selectedProvider,
                      "api_key",
                      event.target.value,
                    );
                  }}
                  placeholder={
                    hasSavedApiKey
                      ? "Leave blank to keep existing key"
                      : "Enter API key"
                  }
                  disabled={saving}
                />
                <button
                  type="button"
                  className="ai-settings-password-toggle"
                  aria-label={`${isSecretVisible ? "Hide" : "Show"} ${profileLabel} API key`}
                  onClick={() => toggleSecretVisibility(profileKey)}
                  disabled={saving}
                >
                  {isSecretVisible ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {getFieldError(secretRequestKey) ? <small id={`${profileKey}-${selectedProvider}-api-key-validation-error`} className="ai-settings-field-error">{getFieldError(secretRequestKey)}</small> : null}
              <div className="ai-settings-secret-meta">
                <div className="ai-settings-secret-value">
                  <KeyRound size={16} />
                  <strong>
                    {hasSavedApiKey ? "API key saved" : "No API key saved"}
                  </strong>
                  {providerConfig?.api_key_preview ? (
                    <code>{providerConfig.api_key_preview}</code>
                  ) : null}
                </div>
                <p className="ai-settings-field-hint">
                  {profileKey === "companies"
                    ? "Saved only for the Companies profile."
                    : "Saved only for the AI Enrichment profile."}
                </p>
              </div>
            </label>
          ) : null}

          {showProviderSetupHint ? (
            <div className="ai-settings-provider-empty-state">
              <p className="ai-settings-field-hint">
                {selectedProviderLabel} does not require extra setup.
              </p>
            </div>
          ) : null}
        </div>
      </fieldset>
    </section>
  );
}

function AIRuntimeSettings({ profileFocus }) {
  const [loadRevision, setLoadRevision] = useState(0);
  const [settingsPayload, setSettingsPayload] = useState(null);
  const [formState, setFormState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingProfile, setTestingProfile] = useState(null);
  const [error, setError] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [validationErrors, setValidationErrors] = useState({});
  const [draftTests, setDraftTests] = useState({ jobs: null, companies: null });
  const [latestTestProfile, setLatestTestProfile] = useState(null);
  const [statusReadPhase, setStatusReadPhase] = useState('current');
  const [statusReadError, setStatusReadError] = useState(null);
  const mountedRef = useRef(true);
  const statusControllerRef = useRef(null);
  const actionControllerRef = useRef(null);
  const [secretVisibility, setSecretVisibility] = useState(
    createSecretVisibilityState,
  );

  const dirty = Boolean(formState && settingsPayload && JSON.stringify(formState) !== JSON.stringify(createFormState(settingsPayload)));
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      statusControllerRef.current?.abort();
      actionControllerRef.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  useEffect(() => {
    if (!loading && profileFocus) {
      focusRuntimeSection(profileFocus);
    }
  }, [loading, profileFocus]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function loadSettings() {
      setLoading(true);
      setError(null);

      try {
        const payload = decodeAISettingsResponse(await apiFetchJson(apiPath("/settings/ai"), { signal: controller.signal }));
        if (!cancelled) {
          setSettingsPayload(payload);
          setFormState(createFormState(payload));
          setSecretVisibility(createSecretVisibilityState());
          setStatusReadPhase('current');
          setStatusReadError(null);
        }
      } catch (err) {
        if (!cancelled) {
          const readError = normalizeRequestError(err);
          if (err.status) readError.message = `Failed to load AI settings (${err.status})`;
          setError(readError);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadSettings();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [loadRevision]);

  function updateProfileProvider(profileKey, provider) {
    const requestPrefix = profileKey === "companies" ? "company_" : "";
    const providerRequestKeys = getProviderCatalogProviders(settingsPayload).flatMap((providerMetadata) => [
      ...getProviderFields(settingsPayload, providerMetadata.key)
        .map(getProviderFieldRequestKey)
        .filter(Boolean),
      getProviderSecretRequestKey(settingsPayload, providerMetadata.key),
    ]).filter(Boolean);
    setValidationErrors((currentErrors) => {
      const nextErrors = { ...currentErrors };
      providerRequestKeys.forEach((key) => delete nextErrors[`${requestPrefix}${key}`]);
      return nextErrors;
    });
    setFormState((currentState) => ({
      ...currentState,
      [profileKey]: {
        ...currentState[profileKey],
        llm_provider: provider,
      },
    }));
  }

  function updateProfileField(profileKey, provider, key, value) {
    const requestKey = getProviderFieldRequestKey(
      getProviderFields(settingsPayload, provider).find((field) => field.key === key),
    );
    if (requestKey) {
      setValidationErrors((currentErrors) => {
        const nextErrors = { ...currentErrors };
        delete nextErrors[`${profileKey === "companies" ? "company_" : ""}${requestKey}`];
        return nextErrors;
      });
    }
    setFormState((currentState) => ({
      ...currentState,
      [profileKey]: {
        ...currentState[profileKey],
        providers: {
          ...currentState[profileKey].providers,
          [provider]: {
            ...currentState[profileKey].providers[provider],
            [key]: value,
          },
        },
      },
    }));
  }

  function updateTopLevelField(key, value) {
    setValidationErrors((currentErrors) => {
      const nextErrors = { ...currentErrors };
      delete nextErrors[key];
      return nextErrors;
    });
    setFormState((currentState) => ({
      ...currentState,
      [key]: value,
    }));
  }

  function toggleSecretVisibility(profileKey) {
    setSecretVisibility((currentState) => ({
      ...currentState,
      [profileKey]: !currentState[profileKey],
    }));
  }

  async function refreshSavedStatus() {
    statusControllerRef.current?.abort();
    const controller = new AbortController();
    statusControllerRef.current = controller;
    const isCurrent = () => mountedRef.current && !controller.signal.aborted && statusControllerRef.current === controller;
    setStatusReadPhase('checking');
    try {
      const payload = decodeAISettingsResponse(await apiFetchJson(apiPath('/settings/ai'), { signal: controller.signal }));
      if (!isCurrent()) return;
      setSettingsPayload(payload);
      setStatusReadError(null);
      setStatusReadPhase('current');
    } catch (err) {
      if (!isCurrent()) return;
      setStatusReadError(normalizeRequestError(err));
      setStatusReadPhase('stale');
    } finally {
      if (statusControllerRef.current === controller) statusControllerRef.current = null;
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (actionControllerRef.current && !actionControllerRef.current.signal.aborted) return;
    statusControllerRef.current?.abort();
    const controller = new AbortController();
    actionControllerRef.current = controller;
    const isCurrent = () => mountedRef.current && !controller.signal.aborted && actionControllerRef.current === controller;
    const previousStatusPhase = statusReadPhase === 'checking' ? 'stale' : statusReadPhase;
    setSaving(true);
    setStatusReadPhase('checking');
    setFeedback(null);
    setValidationErrors({});
    try {
      const payload = decodeAISettingsResponse(await apiFetchJson(apiPath('/settings/ai'), {
        method: 'PUT', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildRequestBody(formState, settingsPayload)),
      }));
      if (!isCurrent()) return;
      setSettingsPayload(payload);
      setFormState(createFormState(payload));
      setSecretVisibility(createSecretVisibilityState());
      setDraftTests({ jobs: null, companies: null });
      setLatestTestProfile(null);
      setStatusReadPhase('current');
      setStatusReadError(null);
      const degradedLines = [];
      for (const [scope, key] of [['jobs', 'runtime_status'], ['companies', 'company_runtime_status']]) {
        if (payload?.[key]?.is_ready !== true) degradedLines.push(`${PROFILE_LABELS[scope]} saved runtime: ${getRuntimeStateLabel(payload?.[key])}. ${payload?.[key]?.degradation_reason || ''}`.trim());
      }
      setFeedback({ tone: degradedLines.length ? 'warning' : 'success', title: 'AI runtime settings saved', lines: degradedLines.length ? degradedLines : ['Runtime settings are saved.'] });
    } catch (err) {
      if (!isCurrent()) return;
      if (err.status === 422) {
        const parsedValidation = parseValidationErrors(err.detail, settingsPayload);
        setStatusReadPhase(previousStatusPhase);
        setValidationErrors(parsedValidation.fieldErrors);
        setFeedback({ tone: 'error', title: 'Validation failed', lines: [...parsedValidation.lines, 'Your unsaved changes are retained. Correct the fields and save again.'] });
      } else {
        setStatusReadPhase('stale');
        setFeedback({ tone: 'warning', title: 'Save not confirmed', lines: [err.message, 'Your unsaved changes are retained. Refresh saved status to inspect current configuration before explicitly saving again.'] });
      }
    } finally {
      if (actionControllerRef.current === controller) {
        actionControllerRef.current = null;
        if (mountedRef.current) setSaving(false);
      }
    }
  }

  async function handleTestProfile(profileKey) {
    if (actionControllerRef.current && !actionControllerRef.current.signal.aborted) return;
    statusControllerRef.current?.abort();
    const controller = new AbortController();
    actionControllerRef.current = controller;
    const isCurrent = () => mountedRef.current && !controller.signal.aborted && actionControllerRef.current === controller;
    const request = buildProfileTestPayload(profileKey, formState, settingsPayload);
    const snapshot = JSON.stringify(request);
    setTestingProfile(profileKey);
    setLatestTestProfile(profileKey);
    setDraftTests(current => ({ ...current, [profileKey]: null }));
    setFeedback(null);
    setStatusReadPhase('checking');
    let result;
    try {
      const payload = await apiFetchJson(apiPath('/settings/ai/test'), {
        method: 'POST', signal: controller.signal, timeoutMs: PROFILE_PROBE_TIMEOUT_MS,
        headers: { 'Content-Type': 'application/json' }, body: snapshot,
      });
      if (!isCurrent()) return;
      if (payload?.ok !== true || (payload.scope && payload.scope !== profileKey)) {
        throw new Error('Provider test response was not confirmed for this profile.');
      }
      result = buildProfileTestFeedback(profileKey, payload);
    } catch (err) {
      if (!isCurrent()) return;
      result = {
        tone: err.status ? 'error' : 'warning', title: err.status ? 'Configuration test failed' : 'Test result not confirmed',
        lines: Array.isArray(err.detail) ? formatValidationErrors(err.detail) : [err.detail?.error_message || err.message],
      };
      if (!err.status) result.lines.push('The provider test may still finish. Refresh saved status to inspect the latest result; no test is repeated automatically.');
    } finally {
      if (isCurrent()) {
        if (result) setDraftTests(current => ({ ...current, [profileKey]: { snapshot, feedback: result } }));
        // Every probe can change persisted test history/readiness, including a
        // rejected or unconfirmed response. This read must never reset drafts.
        await refreshSavedStatus();
      }
      if (actionControllerRef.current === controller) {
        actionControllerRef.current = null;
        if (mountedRef.current) setTestingProfile(null);
      }
    }
  }

  if (loading) {
    return (
      <section className="ai-settings-page">
        <div className="ai-settings-hero glass-panel">
          <div className="ai-settings-hero-copy">
            <p className="ai-settings-eyebrow">Settings</p>
            <h1>AI Runtime</h1>
            <p className="ai-settings-subtitle">
              Loading runtime configuration...
            </p>
          </div>
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="ai-settings-page">
        <div className="ai-settings-hero glass-panel">
          <div className="ai-settings-hero-copy">
            <p className="ai-settings-eyebrow">Settings</p>
            <h1>AI Runtime</h1>
          </div>
        </div>
        <div
          className="ai-settings-message ai-settings-message-error glass-panel"
          role="alert"
        >
          <div>{error.message}</div>
          <RequestDiagnostic key={error.requestId} requestId={error.requestId} />
          <button type="button" onClick={() => setLoadRevision(value => value + 1)}>Retry loading settings</button>
        </div>
      </section>
    );
  }

  const persistedConfig = settingsPayload?.persisted_config || {};
  const effectiveConfig = settingsPayload?.effective_config || {};
  const jobRuntimeStatus = settingsPayload?.runtime_status || {};
  const companyRuntimeStatus = settingsPayload?.company_runtime_status || {};
  const aggregateRuntimeState = getAggregateRuntimeState(
    jobRuntimeStatus,
    companyRuntimeStatus,
  );
  const displayedRuntimeState = statusReadPhase === 'current' ? aggregateRuntimeState : 'Unavailable';
  const isAnyDegraded = aggregateRuntimeState !== 'Ready';

  return (
    <section className="ai-settings-page">
      <header className="ai-settings-hero glass-panel">
        <div className="ai-settings-hero-copy">
          <p className="ai-settings-eyebrow">Settings</p>
          <h1>AI Runtime</h1>
          <p className="ai-settings-subtitle">
            Manage separate provider profiles for AI enrichment and company
            descriptions while reusing saved provider credentials.
          </p>
        </div>
        <div className="ai-settings-hero-badges">
          <span className="ai-settings-chip">
            {saving ? "Saving..." : dirty ? "Unsaved changes" : "Saved configuration"}
          </span>
          <span
            className={`ai-settings-chip ${getRuntimeTone(displayedRuntimeState)}`}
          >
            {displayedRuntimeState === "Ready"
              ? "Saved runtime ready"
              : statusReadPhase === 'checking' ? 'Refreshing status...' : `Saved runtime: ${displayedRuntimeState}`}
          </span>
        </div>
      </header>

      <FeedbackBanner feedback={feedback} />
      {statusReadError && <div className="ai-settings-message ai-settings-message-error glass-panel" role="alert">
        <div>Could not refresh saved runtime status: {statusReadError.message}. Showing last known values; your draft is retained.</div>
        <RequestDiagnostic key={statusReadError.requestId} requestId={statusReadError.requestId} />
      </div>}
      <div className="ai-settings-status-refresh">
        <button type="button" disabled={saving || Boolean(testingProfile)}
          aria-disabled={statusReadPhase === 'checking'} aria-busy={statusReadPhase === 'checking'} onClick={() => {
          if (actionControllerRef.current || (statusControllerRef.current && !statusControllerRef.current.signal.aborted)) return;
          refreshSavedStatus();
        }}>Refresh saved status</button>
      </div>

      <nav className="ai-settings-jump-nav" aria-label="Runtime configuration sections">
        {[["jobs", "AI Enrichment profile"], ["companies", "Companies profile"], ["throughput", "Throughput"]].map(([id, label]) => <button type="button" key={id} onClick={() => focusRuntimeSection(id)}>{label}</button>)}
      </nav>
      <section className="ai-settings-summary-grid">
        <SummaryCard
          icon={BrainCircuit}
          label="AI Enrichment"
          value={getProfileSummaryProviderValue(
            "jobs",
            jobRuntimeStatus,
            formState?.jobs,
            settingsPayload,
          )}
          hint={jobRuntimeStatus.model || "No model reported"}
          tone={jobRuntimeStatus.requires_test ? "warning" : "default"}
        />
        <SummaryCard
          icon={Layers3}
          label="Companies"
          value={getProfileSummaryProviderValue(
            "companies",
            companyRuntimeStatus,
            formState?.companies,
            settingsPayload,
          )}
          hint={companyRuntimeStatus.model || "No model reported"}
          tone={companyRuntimeStatus.requires_test ? "warning" : "default"}
        />
        <SummaryCard
          icon={Gauge}
          label="AI Enrichment Concurrency"
          value={String(
            effectiveConfig.ai_enrichment_run_concurrency ??
              persistedConfig.ai_enrichment_run_concurrency ??
              "Unavailable",
          )}
          hint="AI enrichment workers"
        />
        <SummaryCard
          icon={Gauge}
          label="Companies Concurrency"
          value={String(
            effectiveConfig.company_ai_enrichment_run_concurrency ??
              persistedConfig.company_ai_enrichment_run_concurrency ??
              effectiveConfig.ai_enrichment_run_concurrency ??
              persistedConfig.ai_enrichment_run_concurrency ??
              "Unavailable",
          )}
          hint="Company description workers"
        />
        <SummaryCard
          icon={isAnyDegraded ? AlertTriangle : ShieldCheck}
          label="Runtime state"
          value={displayedRuntimeState}
          hint={
            statusReadPhase !== 'current' ? 'Showing last known profile values. Refresh saved status to check readiness.' : jobRuntimeStatus.degradation_reason ||
            companyRuntimeStatus.degradation_reason ||
            (aggregateRuntimeState === 'Ready' ? 'Both profiles are ready to run' : 'Check each saved profile below before running.')
          }
          tone={getRuntimeTone(displayedRuntimeState)}
        />
      </section>

      <form className="ai-settings-shell" onSubmit={handleSubmit} noValidate>
        <section className="ai-settings-panel ai-settings-actions glass-panel">
          <div className="ai-settings-section-heading">
            <div>
              <h2>Edit profiles</h2>
              <p>
                Pick a provider card, update only the relevant fields, then save
                once to apply both profiles.
              </p>
            </div>
            <div className="ai-settings-edit-actions">
            <span role="status">{dirty ? 'Unsaved changes' : 'All changes saved'}</span>
            <button type="button" disabled={!dirty || saving || Boolean(testingProfile)} onClick={() => {
              setFormState(createFormState(settingsPayload));
              setSecretVisibility(createSecretVisibilityState());
              setDraftTests({ jobs: null, companies: null });
              setLatestTestProfile(null);
              setFeedback({ tone: 'success', title: 'Changes discarded', lines: ['The saved configuration is restored.'] });
            }}>Discard changes</button>
            <button
              className="ai-settings-save-button"
              type="submit"
              disabled={saving || Boolean(testingProfile)}
            >
              <Save size={16} />
              <span>{saving ? "Saving..." : "Save settings"}</span>
            </button>
            </div>
          </div>
        </section>

        <ProfileSection
          profileKey="jobs"
          profileLabel={PROFILE_LABELS.jobs}
          formState={formState.jobs}
          settingsPayload={settingsPayload}
          saving={saving || Boolean(testingProfile)}
          testing={testingProfile === "jobs"}
          isSecretVisible={secretVisibility.jobs}
          toggleSecretVisibility={toggleSecretVisibility}
          updateProfileProvider={updateProfileProvider}
          updateProfileField={updateProfileField}
          onTestProfile={handleTestProfile}
          draftTest={draftTests.jobs}
          latestTestProfile={latestTestProfile}
          statusReadPhase={statusReadPhase}
          validationErrors={validationErrors}
          onClearValidationError={(key) => setValidationErrors((current) => {
            const next = { ...current };
            delete next[key];
            return next;
          })}
        />

        <ProfileSection
          profileKey="companies"
          profileLabel={PROFILE_LABELS.companies}
          formState={formState.companies}
          settingsPayload={settingsPayload}
          saving={saving || Boolean(testingProfile)}
          testing={testingProfile === "companies"}
          isSecretVisible={secretVisibility.companies}
          toggleSecretVisibility={toggleSecretVisibility}
          updateProfileProvider={updateProfileProvider}
          updateProfileField={updateProfileField}
          onTestProfile={handleTestProfile}
          draftTest={draftTests.companies}
          latestTestProfile={latestTestProfile}
          statusReadPhase={statusReadPhase}
          validationErrors={validationErrors}
          onClearValidationError={(key) => setValidationErrors((current) => {
            const next = { ...current };
            delete next[key];
            return next;
          })}
       />

       <section id="settings-throughput" tabIndex={-1} className="ai-settings-panel glass-panel">
         <div className="ai-settings-section-heading">
            <div>
              <h2>AI Enrichment Throughput</h2>
              <p>
                AI Enrichment and Companies can now use different concurrency
                limits.
              </p>
            </div>
          </div>

          <div className="ai-settings-form-grid">
            <label className="ai-settings-field">
              <span>AI Enrichment concurrency</span>
              <input
                aria-label="AI Enrichment concurrency"
                aria-invalid={Boolean(validationErrors.ai_enrichment_run_concurrency)}
                aria-describedby={validationErrors.ai_enrichment_run_concurrency ? "ai-enrichment-concurrency-validation-error" : undefined}
                type="number"
                min="1"
                value={formState.ai_enrichment_run_concurrency}
                onChange={(event) =>
                  updateTopLevelField(
                    "ai_enrichment_run_concurrency",
                    event.target.value,
                  )
                }
                disabled={saving}
              />
              {validationErrors.ai_enrichment_run_concurrency ? <small id="ai-enrichment-concurrency-validation-error" className="ai-settings-field-error">{validationErrors.ai_enrichment_run_concurrency}</small> : null}
            </label>
            <label className="ai-settings-field">
              <span>Companies concurrency</span>
              <input
                aria-label="Companies concurrency"
                aria-invalid={Boolean(validationErrors.company_ai_enrichment_run_concurrency)}
                aria-describedby={validationErrors.company_ai_enrichment_run_concurrency ? "companies-concurrency-validation-error" : undefined}
                type="number"
                min="1"
                value={formState.company_ai_enrichment_run_concurrency}
                onChange={(event) =>
                  updateTopLevelField(
                    "company_ai_enrichment_run_concurrency",
                    event.target.value,
                  )
                }
                disabled={saving}
              />
              {validationErrors.company_ai_enrichment_run_concurrency ? <small id="companies-concurrency-validation-error" className="ai-settings-field-error">{validationErrors.company_ai_enrichment_run_concurrency}</small> : null}
            </label>
          </div>

          <div
            className={`ai-settings-throughput-note ${isAnyDegraded ? "warning" : ""}`}
          >
            <span>AI Enrichment effective value</span>
            <strong>
              {String(
                effectiveConfig.ai_enrichment_run_concurrency ??
                  persistedConfig.ai_enrichment_run_concurrency ??
                  "Unavailable",
              )}
            </strong>
            <span>Companies effective value</span>
            <strong>
              {String(
                effectiveConfig.company_ai_enrichment_run_concurrency ??
                  persistedConfig.company_ai_enrichment_run_concurrency ??
                  effectiveConfig.ai_enrichment_run_concurrency ??
                  persistedConfig.ai_enrichment_run_concurrency ??
                  "Unavailable",
              )}
            </strong>
            <p>
              AI Enrichment state: {getRuntimeStateLabel(jobRuntimeStatus)}.
              Companies state: {getRuntimeStateLabel(companyRuntimeStatus)}.
            </p>
            {isAnyDegraded ? (
              <p className="ai-settings-warning-copy">
                {displayedRuntimeState === 'Unavailable'
                  ? 'Readiness is unavailable. Refresh saved status before starting.'
                  : 'One or more profiles need configuration or a successful test before runtime can start.'}
              </p>
            ) : null}
          </div>
        </section>
      </form>
    </section>
  );
}

export default function AISettingsPage({
  initialSection = "ai-runtime",
  onOpenCrawlTasks,
}) {
  const [route, setRoute] = useState(() => parseSettingsRoute(window.location.hash, initialSection));
  const activeSection = route.section;
  const [visited, setVisited] = useState(() => new Set([activeSection]));
  useEffect(() => {
    const change = () => {
      const next = parseSettingsRoute(window.location.hash, initialSection);
      setRoute(next);
      setVisited(current => new Set([...current, next.section]));
    };
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, [initialSection]);
  function switchSection(section) {
    const next = { ...route, section, profile: null };
    setRoute(next);
    setVisited(current => new Set([...current, section]));
    window.location.hash = buildSettingsRoute(next);
  }

  return (
    <div className="settings-page-shell">
      <nav className="settings-section-nav glass-panel" aria-label="Settings sections">
        <button
          type="button"
          className={activeSection === "ai-runtime" ? "active" : ""}
          aria-current={activeSection === "ai-runtime" ? "page" : undefined}
          onClick={() => switchSection("ai-runtime")}
        >
          <BrainCircuit size={17} /> AI Runtime
        </button>
        <button
          type="button"
          className={activeSection === "scraper-pacing" ? "active" : ""}
          aria-current={activeSection === "scraper-pacing" ? "page" : undefined}
          onClick={() => switchSection("scraper-pacing")}
        >
          <Settings2 size={17} /> Scraper Pacing
        </button>
      </nav>
      {route.returnToAI && <a className="settings-return-link" href={route.returnRun ? `#ai?run=${encodeURIComponent(route.returnRun)}` : '#ai'}>Return to AI Enrichment</a>}
      <p className="ai-settings-draft-note">Switching Settings sections keeps your unsaved edits here. Save before leaving Settings or reloading.</p>
      {visited.has('ai-runtime') && <div hidden={activeSection !== 'ai-runtime'}><AIRuntimeSettings profileFocus={activeSection === 'ai-runtime' ? route.profile : null} /></div>}
      {visited.has('scraper-pacing') && <div hidden={activeSection !== 'scraper-pacing'}><ScraperPacingSettings onOpenCrawlTasks={onOpenCrawlTasks} /></div>}
    </div>
  );
}
