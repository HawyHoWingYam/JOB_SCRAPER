import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Activity, RefreshCw } from "lucide-react";
import SkillChart from "./charts/SkillChart";
import { apiPath } from "../api/base";
import { apiFetchJson } from "../api/client";
import { metricCount } from "../utils/metricCount";
import { isSkillStatsPayload } from "../utils/skillStats";
import { getDateEvidencePresentation } from "../utils/dateEvidenceDisplay";
import RequestDiagnostic from "./RequestDiagnostic";
import { normalizeRequestError } from "./requestDiagnosticUtils";
import "./Dashboard.css";

const SECTION_ENDPOINTS = {
  overview: "/stats/overview",
  aiOverview: "/ai/overview",
  skills: "/stats/skills?limit=30",
};

const SECTION_LABELS = {
  overview: "Operational overview",
  aiOverview: "AI run telemetry",
  skills: "Skills",
};

function initialSections() {
  return Object.fromEntries(
    Object.keys(SECTION_ENDPOINTS).map((key) => [
      key,
      { data: null, error: null, loading: true, lastUpdated: null },
    ]),
  );
}

function formatUpdatedAt(value) {
  const timestamp = typeof value === "number" ? value : Date.parse(value);
  if (!Number.isFinite(timestamp)) return null;
  return getDateEvidencePresentation(new Date(timestamp).toISOString())?.absolute || null;
}

function formatCompletedRunAt(value) {
  return getDateEvidencePresentation(value)?.absolute || null;
}

export default function Dashboard({
  onNavigateToAI,
  onNavigateToJobs,
  onNavigateToAddJob,
  onNavigateToTaskControl,
}) {
  const [sections, setSections] = useState(initialSections);
  const controllersRef = useRef(new Map());
  const mountedRef = useRef(false);
  const headingRef = useRef(null);
  const recoveryFocusRef = useRef(null);
  const recoveryTargetRef = useRef(new Map());

  const loadSection = useCallback(async (key, trigger = null) => {
    const previousController = controllersRef.current.get(key);
    if (previousController) previousController.abort();

    const controller = new AbortController();
    controllersRef.current.set(key, controller);
    setSections((current) => ({
      ...current,
      [key]: { ...current[key], loading: true },
    }));

    try {
      const payload = await apiFetchJson(apiPath(SECTION_ENDPOINTS[key]), {
        signal: controller.signal,
      });
      if (key === "skills" ? !isSkillStatsPayload(payload)
        : !payload || typeof payload !== "object" || Array.isArray(payload)) {
        throw new Error(`${SECTION_LABELS[key]} response is unavailable.`);
      }
      if (!mountedRef.current || controller.signal.aborted
        || controllersRef.current.get(key) !== controller) return;
      if (trigger && document.activeElement === trigger) {
        recoveryFocusRef.current = {
          trigger,
          target: trigger.closest("section")?.querySelector("h3")
            || recoveryTargetRef.current.get(key)
            || headingRef.current,
        };
        recoveryTargetRef.current.delete(key);
      }
      setSections((current) => ({
        ...current,
        [key]: {
          data: payload,
          error: null,
          loading: false,
          lastUpdated: Date.now(),
        },
      }));
    } catch (error) {
      if (error?.name === "AbortError" || !mountedRef.current
        || controller.signal.aborted || controllersRef.current.get(key) !== controller) return;
      setSections((current) => ({
        ...current,
        [key]: {
          ...current[key],
          error: normalizeRequestError(error),
          loading: false,
        },
      }));
    } finally {
      if (controllersRef.current.get(key) === controller) {
        controllersRef.current.delete(key);
      }
    }
  }, []);

  const refreshAll = useCallback(() => {
    if (!mountedRef.current || controllersRef.current.size > 0) return;
    return Promise.allSettled(Object.keys(SECTION_ENDPOINTS).map((key) => loadSection(key)));
  }, [loadSection]);

  const retrySection = useCallback((key, event) => {
    if (!mountedRef.current || controllersRef.current.has(key)) return;
    recoveryTargetRef.current.set(
      key,
      event.currentTarget.closest("section")?.querySelector("h3") || headingRef.current,
    );
    return loadSection(key, event.currentTarget);
  }, [loadSection]);

  useLayoutEffect(() => {
    const recovery = recoveryFocusRef.current;
    recoveryFocusRef.current = null;
    if (recovery && !recovery.trigger.isConnected
      && (document.activeElement === document.body || document.activeElement === recovery.trigger)
      && recovery.target?.isConnected) {
      recovery.target.focus();
    }
  }, [sections]);

  useEffect(() => {
    const controllers = controllersRef.current;
    const recoveryTargets = recoveryTargetRef.current;
    mountedRef.current = true;
    refreshAll();
    return () => {
      mountedRef.current = false;
      controllers.forEach((controller) => controller.abort());
      controllers.clear();
      recoveryTargets.clear();
    };
  }, [refreshAll]);

  const isRefreshing = Object.values(sections).some(
    (section) => section.loading,
  );
  const staleSections = Object.entries(sections)
    .filter(([, section]) => section.error && section.data)
    .map(([key]) => SECTION_LABELS[key]);
  const unavailableSections = Object.entries(sections)
    .filter(([, section]) => section.error && !section.data)
    .map(([key]) => SECTION_LABELS[key]);
  const refreshErrors = [
    staleSections.length ? `Stale: ${staleSections.join(", ")}.` : "",
    unavailableSections.length ? `Unavailable: ${unavailableSections.join(", ")}.` : "",
  ].filter(Boolean).join(" ");
  const latestSuccessfulUpdate = useMemo(() => {
    const values = Object.values(sections)
      .map((section) => section.lastUpdated)
      .filter(Boolean);
    return values.length > 0 ? Math.max(...values) : null;
  }, [sections]);

  const sectionStatus = (section) => {
    if (section.loading && section.data) return "Refreshing";
    if (section.loading) return "Loading";
    if (section.error && section.data) return "Stale";
    if (section.error) return "Unavailable";
    return section.data ? "Current" : "Unavailable";
  };

  const sectionStatusDescription = (section) => {
    const status = sectionStatus(section);
    if (status === "Refreshing") return "Updating; last successful data remains visible.";
    if (status === "Stale") return "Last successful data remains visible.";
    if (status === "Unavailable") return "No successful read is available.";
    if (status === "Loading") return "Waiting for the first successful read.";
    return section.lastUpdated
      ? `Updated at ${formatUpdatedAt(section.lastUpdated)}.`
      : "Successfully loaded.";
  };

  const statsSection = sections.overview;
  const aiSection = sections.aiOverview;
  const stats = statsSection.data;
  const aiOverview = aiSection.data || {};
  const failedJobsValue = metricCount(aiOverview?.failed_jobs ?? aiOverview?.failed_items);
  const totalJobs = metricCount(stats?.total_jobs);
  const eligibleEnrichedJobs = metricCount(stats?.eligible_enriched_jobs);
  const pendingEnrichment = metricCount(stats?.pending_enrichment);
  const aiEligibleJobs = metricCount(stats?.ai_eligible_jobs);
  const ineligibleJobs = metricCount(stats?.ineligible_jobs);
  const activeRunsRaw = aiOverview?.active_runs ?? aiOverview?.running_runs;
  const activeRunsCount = metricCount(activeRunsRaw);
  const manualPendingJobs = metricCount(aiOverview.manual_pending_jobs);
  const needsJobDescription = metricCount(aiOverview.needs_job_description);
  const showCollectionStart = totalJobs === 0 && !statsSection.loading && !statsSection.error;
  const hasAiEligibleCohort = aiEligibleJobs > 0;
  const hasLastCompletedRun = Boolean(aiSection.data)
    && Object.prototype.hasOwnProperty.call(aiSection.data, "last_completed_run");
  const lastCompletedRun = aiOverview.last_completed_run;
  const lastCompletedRunAt = lastCompletedRun
    ? formatCompletedRunAt(lastCompletedRun.completed_at)
    : null;
  const lastCompletedRunLabel = !hasLastCompletedRun
    ? "Unavailable"
    : lastCompletedRun == null
      ? "No completed run yet"
      : lastCompletedRunAt || lastCompletedRun.id || "Unavailable";
  const lastCompletedRunDescription = !hasLastCompletedRun
    ? "Completion history is unavailable."
    : lastCompletedRun == null
      ? "No completed run has been recorded."
      : lastCompletedRun.id
        ? lastCompletedRunAt
          ? `Run ${lastCompletedRun.id}. Recorded completion time from AI telemetry.`
          : lastCompletedRun.completed_at
            ? `Run ${lastCompletedRun.id}. Completion time is unavailable.`
            : "Most recently completed enrichment run."
        : "Completion history is unavailable.";
  const activeRunsLabel = activeRunsCount == null ? "Unavailable" : activeRunsCount.toLocaleString();
  const activeRunsDescription = activeRunsCount == null
    ? "Active run count is unavailable."
    : activeRunsCount === 0
      ? "No active AI runs."
      : "AI runs currently in progress.";
  const failedJobsLabel = failedJobsValue == null ? "Unavailable" : failedJobsValue.toLocaleString();
  const legacyFailureCount = aiOverview.failed_jobs == null && aiOverview.failed_items != null;
  const failureMetricName = legacyFailureCount ? "Failed AI attempts" : "Failed AI Jobs";
  const failedJobsDescription = failedJobsValue == null
    ? "Failure telemetry is unavailable."
    : legacyFailureCount
      ? "Recorded failed run attempts; a Job may appear more than once."
      : failedJobsValue === 0
        ? "No failed Jobs."
        : "Retained Jobs without recorded enrichment whose latest run attempt failed.";

  return (
    <div className="dashboard-container">
      <header className="dashboard-header">
        <div className="dashboard-header-copy">
          <h2 ref={headingRef} tabIndex={-1}>Dashboard</h2>
          <p className="subtitle">
            Review retained Jobs, pending enrichment, AI run outcomes, and matched Skills.
          </p>
          <p className="dashboard-refresh-status" aria-live="off">
            {isRefreshing
              ? "Refreshing Dashboard…"
              : refreshErrors
                ? `Refresh completed. ${refreshErrors}`
                : latestSuccessfulUpdate
                  ? `Latest section update at ${formatUpdatedAt(latestSuccessfulUpdate)}`
                  : "Dashboard has not loaded yet."}
          </p>
          <ul className="dashboard-section-status-list" aria-label="Dashboard data status">
            {Object.keys(SECTION_ENDPOINTS).map((key) => (
              <li key={key}>
                <div className="dashboard-section-read-state" role="status"
                  aria-label={`${SECTION_LABELS[key]} updates`} aria-live="polite" aria-atomic="true">
                  <span className="dashboard-section-status-label">{SECTION_LABELS[key]}</span>
                  <strong>{sectionStatus(sections[key])}</strong>
                  <small>{sectionStatusDescription(sections[key])}</small>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="dashboard-header-actions">
          <button
            type="button"
            className="dashboard-refresh-button"
            onClick={refreshAll}
            aria-disabled={isRefreshing}
            aria-busy={isRefreshing}
          >
            <RefreshCw size={16} aria-hidden="true" />
            Refresh
          </button>
        </div>
      </header>

      {showCollectionStart ? (
        <section className="dashboard-collection-start glass-panel" aria-labelledby="collection-start-heading">
          <h3 id="collection-start-heading">Start a Job collection</h3>
          <p>No retained Jobs in this overview.</p>
          <p>Add a Manual Job to browse and export it, or open Scheduler to review sources and plan a crawl. You can configure AI Enrichment later.</p>
          <div className="dashboard-collection-actions">
            <button type="button" className="dashboard-inline-button" onClick={onNavigateToAddJob}>Add a Manual Job</button>
            <button type="button" className="dashboard-inline-button" onClick={onNavigateToTaskControl}>Open Scheduler</button>
          </div>
        </section>
      ) : null}

      {statsSection.loading && !stats ? (
        <div className="dashboard-section-status glass-panel" role="status">
          <Activity className="spinner" size={28} />
          <p>Loading operational overview…</p>
        </div>
      ) : null}

      {statsSection.error ? (
        <div className="dashboard-section-error glass-panel" role={statsSection.loading ? "status" : "alert"} aria-label="Operational overview read">
          <strong>
            {statsSection.loading
              ? "Refreshing operational overview…"
              : stats
              ? "Operational overview is stale."
              : "Operational overview is unavailable."}
          </strong>
          <span>{statsSection.loading ? `Previous failure: ${statsSection.error.message}` : statsSection.error.message}</span>
          <RequestDiagnostic key={statsSection.error.requestId} requestId={statsSection.error.requestId} />
          {stats && statsSection.lastUpdated ? (
            <span>
              Last successful update:{" "}
              {formatUpdatedAt(statsSection.lastUpdated)}
            </span>
          ) : null}
          <button
            type="button"
            className="dashboard-inline-button"
            aria-disabled={statsSection.loading}
            aria-busy={statsSection.loading}
            onClick={(event) => retrySection("overview", event)}
          >
            Retry overview
          </button>
        </div>
      ) : null}

      {stats ? (
        <section className="dashboard-overview-panel glass-panel" aria-label="Operations snapshot">
          <div className="dashboard-chart-heading">
            <div>
              <h3>Job corpus overview</h3>
              <p>Retained, non-deleted Jobs at the last successful overview read.</p>
            </div>
          </div>
          <div className="dashboard-corpus-grid">
            <article className="category-chart-summary-card" aria-label="Retained Jobs">
              <span>Retained Jobs</span>
              <strong>{totalJobs == null ? "Unavailable" : totalJobs.toLocaleString()}</strong>
              <small>All sources, including Manual Entry.</small>
            </article>
            <article className="category-chart-summary-card" aria-label="AI-eligible Jobs">
              <span>AI-eligible Jobs</span>
              <strong>{aiEligibleJobs == null ? "Unavailable" : aiEligibleJobs.toLocaleString()}</strong>
              <small>Evidence available for AI enrichment.</small>
            </article>
            <article className="category-chart-summary-card" aria-label="Recorded enrichment">
              <span>Recorded enrichment</span>
              <strong>{aiEligibleJobs == null || eligibleEnrichedJobs == null
                ? "Unavailable"
                : hasAiEligibleCohort
                  ? `${eligibleEnrichedJobs.toLocaleString()} / ${aiEligibleJobs.toLocaleString()}`
                  : "N/A"}</strong>
              <small>{aiEligibleJobs == null || eligibleEnrichedJobs == null
                ? "The eligible enrichment population is unavailable."
                : hasAiEligibleCohort
                  ? "AI-eligible Jobs with a saved enrichment timestamp."
                  : "No AI-eligible Jobs are in the current corpus."}</small>
            </article>
          </div>
          <p className="dashboard-action-copy dashboard-population-note">
            Recorded enrichment and pending Jobs can overlap when saved results need a refresh.
            {ineligibleJobs > 0
              ? ` ${ineligibleJobs.toLocaleString()} retained Jobs are currently ineligible for AI enrichment.`
              : ""}
          </p>
          <div className="dashboard-pending-action" aria-labelledby="pending-enrichment-heading">
            <div>
              <h3 id="pending-enrichment-heading">Pending enrichment</h3>
              <p className="dashboard-action-copy">
                <strong>{pendingEnrichment == null ? "Unavailable" : pendingEnrichment.toLocaleString()}</strong>{" "}
                {pendingEnrichment == null
                  ? "The pending enrichment population is unavailable."
                  : pendingEnrichment > 0
                  ? "AI-eligible Jobs need initial enrichment or a refresh."
                  : "unreserved AI-eligible Jobs need enrichment or a refresh."}
              </p>
              <p className="dashboard-action-copy">
                Excludes Jobs already reserved for a run. Preview candidates in AI Enrichment before starting a run.
              </p>
            </div>
            {pendingEnrichment > 0 ? (
              <button type="button" className="dashboard-link-button" onClick={onNavigateToAI}>
                Preview pending Jobs
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      <section className="dashboard-telemetry-panel glass-panel" aria-labelledby="ai-telemetry-heading">
        <div className="dashboard-chart-heading">
          <div>
            <h3 id="ai-telemetry-heading" tabIndex={-1}>AI run telemetry</h3>
            <p>Current Job failures and active runs, with the most recent completed run.</p>
          </div>
        </div>
        {aiSection.loading && !aiSection.error ? (
          <p className="dashboard-action-copy" role="status">
            {aiSection.data ? "Refreshing AI run telemetry. Last successful values remain visible." : "Loading AI run telemetry…"}
          </p>
        ) : null}
        {aiSection.error ? (
          <div className="dashboard-compact-error" role={aiSection.loading ? "status" : "alert"} aria-label="AI telemetry read">
            <strong>{aiSection.loading ? "Refreshing AI run telemetry…" : `AI run telemetry ${aiSection.data ? "is stale" : "is unavailable"}.`}</strong>
            <span>{aiSection.loading ? `Previous failure: ${aiSection.error.message}` : aiSection.error.message}</span>
            <RequestDiagnostic key={aiSection.error.requestId} requestId={aiSection.error.requestId} />
            {aiSection.lastUpdated ? (
              <span>Last successful update: {formatUpdatedAt(aiSection.lastUpdated)}</span>
            ) : null}
            <button type="button" className="dashboard-inline-button" aria-disabled={aiSection.loading}
              aria-busy={aiSection.loading} onClick={(event) => retrySection("aiOverview", event)}>
              Retry AI telemetry
            </button>
          </div>
        ) : null}
        <div className="dashboard-telemetry-grid">
          <article className="category-chart-summary-card dashboard-failure-card" aria-label={failureMetricName}>
            <span>{legacyFailureCount ? "Failed attempts" : "Failed Jobs"}</span>
            <div className="dashboard-failure-count-action">
              <strong>{failedJobsLabel}</strong>
              <button type="button" className="dashboard-inline-button" onClick={onNavigateToAI}>
                Open AI Enrichment
              </button>
            </div>
            <small>{failedJobsDescription}</small>
            <small>Choose a run in the console to inspect its failed Jobs.</small>
          </article>
          <article className="category-chart-summary-card" aria-label="Active AI runs">
            <span>Active runs</span>
            <strong>{activeRunsLabel}</strong>
            <small>{activeRunsDescription}</small>
          </article>
          <article className="category-chart-summary-card" aria-label="Last completed AI run">
            <span>Last completed run</span>
            <strong>{lastCompletedRunLabel}</strong>
            <small>{lastCompletedRunDescription}</small>
          </article>
        </div>
      </section>

      <section className="dashboard-manual-panel glass-panel" aria-labelledby="manual-readiness-heading">
        <div className="dashboard-chart-heading">
          <div>
            <h3 id="manual-readiness-heading">Manual Job readiness</h3>
            <p>Add descriptions before sending Manual Jobs to AI Enrichment.</p>
          </div>
          <button
            type="button"
            className="dashboard-inline-button"
            onClick={() => onNavigateToJobs?.({ sourceSite: "manual" })}
          >
            Review Manual Jobs
          </button>
        </div>
        {aiSection.loading ? (
          <p className="dashboard-action-copy" role="status">
            {aiSection.data ? "Refreshing AI readiness values…" : "Waiting for AI readiness values…"}
          </p>
        ) : null}
        {aiSection.error ? (
          <p className="dashboard-action-copy dashboard-retained-readiness">
            {aiSection.data
              ? "Manual readiness values are retained while AI telemetry refreshes."
              : "Manual readiness is unavailable until AI telemetry loads."}
          </p>
        ) : null}
        <div className="dashboard-manual-grid">
          <article className="category-chart-summary-card" aria-label="Manual Jobs awaiting AI">
            <span>Manual Jobs awaiting AI</span>
            <strong>{manualPendingJobs == null ? "Unavailable" : manualPendingJobs.toLocaleString()}</strong>
            <small>Pending Manual candidates with descriptions, excluding Jobs already reserved for a run. Preview in AI Enrichment before starting a run.</small>
          </article>
          <article className="category-chart-summary-card" aria-label="Needs job description">
            <span>Needs job description</span>
            <strong>{needsJobDescription == null ? "Unavailable" : needsJobDescription.toLocaleString()}</strong>
            <small>{needsJobDescription === 0
              ? "No Manual Jobs need a description."
              : "Manual Jobs with blank descriptions need an edit before AI enrichment."}</small>
          </article>
        </div>
        <p className="dashboard-action-copy">Opens all Manual Entry Jobs. Open a Job, choose Edit Manual Job, and add its description. Saving does not start AI enrichment.</p>
      </section>

      <div className="charts-grid">
        <div className="chart-wrapper glass-panel dashboard-chart-panel">
          <SkillChart
            {...sections.skills}
            error={sections.skills.error?.message}
            errorRequestId={sections.skills.error?.requestId}
            onRetry={(event) => retrySection("skills", event)}
            onSelectSkill={(skill) =>
              onNavigateToJobs?.({ skillIds: [skill.code] })
            }
          />
        </div>
      </div>
    </div>
  );
}
