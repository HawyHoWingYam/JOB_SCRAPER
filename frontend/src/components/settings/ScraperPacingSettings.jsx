import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, RotateCcw, Save, SlidersHorizontal } from "lucide-react";
import RequestDiagnostic from "../RequestDiagnostic";
import { normalizeRequestError } from "../requestDiagnosticUtils";
import {
  SCRAPER_PACING_SOURCES,
  loadScraperPacingSettings,
  resetScraperPacingSettings,
  saveScraperPacingSettings,
} from "../../api/scraperPacing";

const FIELD_DEFINITIONS = [
  {
    key: "interval_min_seconds",
    label: "Minimum interval",
    min: 0.1,
    max: 60,
    step: 0.1,
    help: "0.1-60 seconds",
  },
  {
    key: "interval_max_seconds",
    label: "Maximum interval",
    min: 0.1,
    max: 60,
    step: 0.1,
    help: "0.1-60 seconds",
  },
  {
    key: "burst_size",
    label: "Burst size",
    min: 1,
    max: 1000,
    step: 1,
    help: "1-1000 attempts",
  },
  {
    key: "burst_pause_seconds",
    label: "Burst pause",
    min: 0,
    max: 3600,
    step: 0.1,
    help: "0-3600 seconds",
  },
];

function toFormValues(settings) {
  return Object.fromEntries(
    FIELD_DEFINITIONS.map(({ key }) => [key, String(settings?.[key] ?? "")]),
  );
}

function createCardState(settings) {
  const form = toFormValues(settings);
  return {
    saved: form,
    form,
    pending: null,
    feedback: null,
    feedbackTone: null,
    requestId: null,
    needsRead: false,
  };
}

function validateCard(form) {
  const errors = {};
  for (const field of FIELD_DEFINITIONS) {
    const value = Number(form[field.key]);
    if (form[field.key] === "" || !Number.isFinite(value)) {
      errors[field.key] = "Enter a number.";
    } else if (value < field.min || value > field.max) {
      errors[field.key] = `Use a value from ${field.min} to ${field.max}.`;
    } else if (field.key === "burst_size" && !Number.isInteger(value)) {
      errors[field.key] = "Use a whole number.";
    }
  }

  const minimum = Number(form.interval_min_seconds);
  const maximum = Number(form.interval_max_seconds);
  if (Number.isFinite(minimum) && Number.isFinite(maximum) && minimum > maximum) {
    errors.interval_max_seconds = "Maximum must be greater than or equal to minimum.";
  }
  return errors;
}

function validSourceSettings(item, source) {
  return item && typeof item === "object" && !Array.isArray(item)
    && item.source_site === source
    && FIELD_DEFINITIONS.every(({ key }) => typeof item[key] === "number" && Number.isFinite(item[key]))
    && Object.keys(validateCard(toFormValues(item))).length === 0;
}

function requirePacingPayload(payload) {
  const unavailable = () => {
    throw new Error("Scraper pacing response is incomplete. Retry loading pacing.");
  };
  if (!Array.isArray(payload?.items)
    || !Number.isInteger(payload.active_detail_task_count)
    || payload.active_detail_task_count < 0) unavailable();
  const itemsBySource = new Map();
  for (const item of payload.items) {
    if (!item || typeof item !== "object" || Array.isArray(item)) unavailable();
    if (!SCRAPER_PACING_SOURCES.some(({ value }) => value === item.source_site)) continue;
    if (itemsBySource.has(item.source_site)
      || !validSourceSettings(item, item.source_site)) unavailable();
    itemsBySource.set(item.source_site, item);
  }
  if (SCRAPER_PACING_SOURCES.some(({ value }) => !itemsBySource.has(value))) unavailable();
  return { itemsBySource, activeDetailTaskCount: payload.active_detail_task_count };
}

function isDirty(card) {
  return FIELD_DEFINITIONS.some(({ key }) => card.form[key] !== card.saved[key]);
}

function toRequestValues(form) {
  return {
    interval_min_seconds: Number(form.interval_min_seconds),
    interval_max_seconds: Number(form.interval_max_seconds),
    burst_size: Number(form.burst_size),
    burst_pause_seconds: Number(form.burst_pause_seconds),
  };
}

export default function ScraperPacingSettings({ onOpenCrawlTasks }) {
  const [loadRevision, setLoadRevision] = useState(0);
  const [cards, setCards] = useState({});
  const [activeDetailTaskCount, setActiveDetailTaskCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const operations = useRef(new Map());

  useEffect(() => {
    const owned = operations.current;
    return () => {
      for (const controller of owned.values()) controller.abort();
      owned.clear();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    loadScraperPacingSettings({ signal: controller.signal })
      .then((payload) => {
        if (cancelled) return;
        const { itemsBySource, activeDetailTaskCount: count } = requirePacingPayload(payload);
        setCards(
          Object.fromEntries(
            SCRAPER_PACING_SOURCES.map(({ value }) => [
              value,
              createCardState(itemsBySource.get(value)),
            ]),
          ),
        );
        setActiveDetailTaskCount(count);
      })
      .catch((error) => {
        if (!cancelled) setLoadError(normalizeRequestError(error));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [loadRevision]);

  const hasUnsavedChanges = Object.values(cards).some(card => isDirty(card) || card.needsRead);
  useEffect(() => {
    if (!hasUnsavedChanges) return undefined;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasUnsavedChanges]);

  const validationBySource = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(cards).map(([source, card]) => [source, validateCard(card.form)]),
      ),
    [cards],
  );

  function updateField(source, field, value) {
    setCards((current) => ({
      ...current,
      [source]: {
        ...current[source],
        form: { ...current[source].form, [field]: value },
        feedback: current[source].needsRead ? current[source].feedback : null,
        feedbackTone: current[source].needsRead ? current[source].feedbackTone : null,
        requestId: current[source].needsRead ? current[source].requestId : null,
      },
    }));
  }

  async function runAction(source, action) {
    if (!cards[source] || cards[source].needsRead || operations.current.has(source)) return;
    if (action === 'reset' && isDirty(cards[source]) && !window.confirm('Reset this source to defaults? This replaces its unsaved edits and saves the defaults for future tasks.')) return;
    const controller = new AbortController();
    operations.current.set(source, controller);
    setCards((current) => ({
      ...current,
      [source]: { ...current[source], pending: action, feedback: null, feedbackTone: null, requestId: null },
    }));
    try {
      const response =
        action === "reset"
          ? await resetScraperPacingSettings(source, { signal: controller.signal })
          : await saveScraperPacingSettings(source, toRequestValues(cards[source].form), { signal: controller.signal });
      if (operations.current.get(source) !== controller) return;
      if (!validSourceSettings(response, source)) {
        throw new Error("Scraper pacing response is incomplete or belongs to another source.");
      }
      setCards((current) => ({
        ...current,
        [source]: {
          ...createCardState(response),
          feedback: action === "reset" ? "Defaults restored." : "Settings saved.",
          feedbackTone: "success",
        },
      }));
    } catch (error) {
      if (operations.current.get(source) !== controller) return;
      const diagnostic = normalizeRequestError(error);
      // This route's 422 contract rejects validation and rolls back the update.
      // Other failures can arrive after commit, so inspect current settings first.
      const needsRead = error.status !== 422;
      setCards((current) => ({
        ...current,
        [source]: {
          ...current[source],
          pending: null,
          needsRead,
          requestId: diagnostic.requestId,
          feedback: needsRead
            ? `${diagnostic.message} ${action === "reset" ? "Reset" : "Save"} outcome is unconfirmed. Your edits are retained. Check saved settings before trying another command.`
            : `${diagnostic.message} Your unsaved changes are retained.`,
          feedbackTone: "error",
        },
      }));
    } finally {
      if (operations.current.get(source) === controller) operations.current.delete(source);
    }
  }

  async function checkSavedSettings(source, trigger) {
    if (!cards[source]?.needsRead || operations.current.has(source)) return;
    const controller = new AbortController();
    operations.current.set(source, controller);
    setCards(current => ({
      ...current,
      [source]: { ...current[source], pending: "check", feedback: null, feedbackTone: null, requestId: null },
    }));
    try {
      const payload = await loadScraperPacingSettings({ signal: controller.signal });
      if (operations.current.get(source) !== controller) return;
      const { itemsBySource, activeDetailTaskCount: count } = requirePacingPayload(payload);
      const saved = toFormValues(itemsBySource.get(source));
      setCards(current => {
        const card = { ...current[source], saved, pending: null, needsRead: false, requestId: null, feedbackTone: "success" };
        card.feedback = isDirty(card)
          ? "Saved settings checked. Your edits are retained; save them to apply changes."
          : "Saved settings checked. Your values match the saved settings.";
        return { ...current, [source]: card };
      });
      setActiveDetailTaskCount(count);
      if (trigger && document.activeElement === trigger) trigger.closest('article')?.querySelector('h2')?.focus();
    } catch (error) {
      if (operations.current.get(source) !== controller) return;
      const diagnostic = normalizeRequestError(error);
      setCards(current => ({
        ...current,
        [source]: {
          ...current[source], pending: null, requestId: diagnostic.requestId, feedbackTone: "error",
          feedback: `${diagnostic.message} Saved settings remain unconfirmed. Your edits are retained.`,
        },
      }));
    } finally {
      if (operations.current.get(source) === controller) operations.current.delete(source);
    }
  }

  function discardChanges(source) {
    if (operations.current.has(source) || cards[source]?.needsRead) return;
    setCards(current => ({
      ...current,
      [source]: { ...current[source], form: { ...current[source].saved }, feedback: "Unsaved changes discarded.", feedbackTone: "success", requestId: null },
    }));
  }

  if (loading) {
    return <div className="ai-settings-message glass-panel" role="status" aria-live="polite" aria-label="Loading scraper pacing">Loading scraper pacing...</div>;
  }
  if (loadError) {
    return (
      <div className="ai-settings-message ai-settings-message-error glass-panel" role="alert">
        <div>{loadError.message}</div>
        <RequestDiagnostic key={loadError.requestId} requestId={loadError.requestId} />
        <button type="button" onClick={() => setLoadRevision(value => value + 1)}>Retry loading pacing</button>
      </div>
    );
  }

  return (
    <div className="scraper-pacing-shell">
      <header className="ai-settings-hero glass-panel">
        <div className="ai-settings-hero-copy">
          <p className="ai-settings-eyebrow">Settings</p>
          <h1>Scraper Pacing</h1>
          <p className="ai-settings-subtitle">
            Tune manual Job Detail request spacing independently for each source.
            Listing crawls are unchanged.
          </p>
        </div>
        <span className="ai-settings-chip">
          <SlidersHorizontal size={15} /> New tasks only
        </span>
      </header>

      <section className="scraper-pacing-active-note glass-panel">
        <AlertTriangle size={18} aria-hidden="true" />
        <div>
          <strong>{activeDetailTaskCount} active manual detail task{activeDetailTaskCount === 1 ? "" : "s"}</strong>
          <p>Edits are allowed, but running and paused tasks keep the pacing snapshot they started with.</p>
        </div>
        <button type="button" onClick={onOpenCrawlTasks}>Open Crawl Tasks</button>
      </section>

      <section className="scraper-pacing-grid" aria-label="Source pacing settings">
        {SCRAPER_PACING_SOURCES.map(({ value: source, label }) => {
          const card = cards[source];
          const errors = validationBySource[source] || {};
          const invalid = Object.keys(errors).length > 0;
          const dirty = isDirty(card);
          const pending = Boolean(card.pending);
          const feedbackIsError = card.feedbackTone === "error";
          return (
            <article className="scraper-pacing-card glass-panel" key={source}>
              <div className="scraper-pacing-card-heading">
                <div>
                  <p className="ai-settings-eyebrow">Job Detail</p>
                  <h2 tabIndex={-1}>{label}</h2>
                </div>
                <span className={`scraper-pacing-state ${dirty || card.needsRead ? "dirty" : "saved"}`}>
                  {pending ? (card.pending === "check" ? "Checking..." : `${card.pending === "reset" ? "Resetting" : "Saving"}...`) : card.needsRead ? "Unconfirmed" : dirty ? "Unsaved" : "Saved"}
                </span>
              </div>

              <div className="scraper-pacing-fields">
                {FIELD_DEFINITIONS.map((field) => {
                  const errorId = `${source}-${field.key}-error`;
                  return (
                    <label className="ai-settings-field" key={field.key}>
                      <span>{field.label}</span>
                      <input
                        aria-label={`${label} ${field.label}`}
                        aria-invalid={Boolean(errors[field.key])}
                        aria-describedby={errors[field.key] ? errorId : undefined}
                        type="number"
                        min={field.min}
                        max={field.max}
                        step={field.step}
                        value={card.form[field.key]}
                        disabled={pending && card.pending !== "check"}
                        onChange={(event) => updateField(source, field.key, event.target.value)}
                      />
                      <small>{field.help}</small>
                      {errors[field.key] ? <small id={errorId} className="scraper-pacing-field-error">{errors[field.key]}</small> : null}
                    </label>
                  );
                })}
              </div>

              {card.pending === "check" ? <div role="status" aria-live="polite" aria-label={`Checking saved ${label} settings`}>Checking saved settings. Your edits remain available.</div> : null}

              {card.feedback ? (
                <div className={`scraper-pacing-feedback ${feedbackIsError ? "error" : ""}`} role={feedbackIsError ? "alert" : "status"}>
                  <div>{card.feedback}</div>
                  <RequestDiagnostic key={card.requestId} requestId={card.requestId} />
                </div>
              ) : null}

              <div className="scraper-pacing-actions">
                {card.needsRead ? <button type="button" aria-disabled={pending} onClick={event => checkSavedSettings(source, event.currentTarget)}>Check saved {label} settings</button> : null}
                <button type="button" disabled={pending || card.needsRead || !dirty} onClick={() => discardChanges(source)}>Discard {label} changes</button>
                <button type="button" onClick={() => runAction(source, "reset")} disabled={pending || card.needsRead}>
                  <RotateCcw size={15} /> Reset defaults
                </button>
                <button type="button" className="ai-settings-save-button" onClick={() => runAction(source, "save")} disabled={pending || card.needsRead || invalid || !dirty}>
                  <Save size={15} /> Save {label}
                </button>
              </div>
            </article>
          );
        })}
      </section>
    </div>
  );
}
