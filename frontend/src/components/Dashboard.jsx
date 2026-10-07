import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  BrainCircuit,
  Clock3,
  Database,
  RefreshCw,
} from "lucide-react";
import SkillChart from "./charts/SkillChart";
import { apiPath } from "../api/base";
import { apiFetchJson } from "../api/client";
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
  if (!value) return null;
  return new Date(value).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export default function Dashboard({
  onNavigateToAI,
  onNavigateToJobs,
}) {
  const [sections, setSections] = useState(initialSections);
  const controllersRef = useRef(new Map());
  const mountedRef = useRef(false);

  const loadSection = useCallback(async (key) => {
    const previousController = controllersRef.current.get(key);
    if (previousController) previousController.abort();

    const controller = new AbortController();
    controllersRef.current.set(key, controller);
    setSections((current) => ({
      ...current,
      [key]: { ...current[key], loading: true, error: null },
    }));

    try {
      const payload = await apiFetchJson(apiPath(SECTION_ENDPOINTS[key]), {
        signal: controller.signal,
      });
      if (!mountedRef.current || controller.signal.aborted
        || controllersRef.current.get(key) !== controller) return;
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
          error: error?.message || "Request failed",
          loading: false,
        },
      }));
    } finally {
      if (controllersRef.current.get(key) === controller) {
        controllersRef.current.delete(key);
      }
    }
  }, []);

  const refreshAll = useCallback(
    () =>
      Promise.allSettled(
        Object.keys(SECTION_ENDPOINTS).map((key) => loadSection(key)),
      ),
    [loadSection],
  );

  useEffect(() => {
    const controllers = controllersRef.current;
    mountedRef.current = true;
    refreshAll();
    return () => {
      mountedRef.current = false;
      controllers.forEach((controller) => controller.abort());
      controllers.clear();
    };
  }, [refreshAll]);

  const isRefreshing = Object.values(sections).some(
    (section) => section.loading,
  );
  const hasSectionError = Object.values(sections).some(
    (section) => section.error,
  );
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
  const failedJobsValue =
    aiOverview?.failed_jobs == null
      ? aiOverview?.failed_items == null
        ? null
        : Number(aiOverview.failed_items || 0)
      : Number(aiOverview.failed_jobs || 0);
  const totalJobs = Number(stats?.total_jobs || 0);
  const eligibleEnrichedJobs = Number(
    stats?.eligible_enriched_jobs ?? stats?.enriched_jobs ?? 0,
  );
  const pendingEnrichment = Number(stats?.pending_enrichment || 0);
  const aiEligibleJobs = Number(
    stats?.ai_eligible_jobs || eligibleEnrichedJobs + pendingEnrichment,
  );
  const ineligibleJobs = Number(
    stats?.ineligible_jobs || Math.max(totalJobs - aiEligibleJobs, 0),
  );
  const activeRunsRaw = aiOverview?.active_runs ?? aiOverview?.running_runs;
  const activeRunsCount = activeRunsRaw == null ? null : Number(activeRunsRaw);
  const manualPendingJobs = aiOverview.manual_pending_jobs == null
    ? null : Number(aiOverview.manual_pending_jobs);
  const needsJobDescription = aiOverview.needs_job_description == null
    ? null : Number(aiOverview.needs_job_description);
  const hasAiEligibleCohort = aiEligibleJobs > 0;
  const enrichmentCoverage = hasAiEligibleCohort
    ? Math.round((eligibleEnrichedJobs / aiEligibleJobs) * 100)
    : null;
  const pendingShare = hasAiEligibleCohort
    ? Math.round((pendingEnrichment / aiEligibleJobs) * 100)
    : null;
  const hasLastCompletedRun = Boolean(aiSection.data)
    && Object.prototype.hasOwnProperty.call(aiSection.data, "last_completed_run");
  const lastCompletedRun = aiOverview.last_completed_run;
  const lastCompletedRunLabel = !hasLastCompletedRun
    ? "Unavailable"
    : lastCompletedRun == null
      ? "No completed run yet"
      : lastCompletedRun.id || "Unavailable";
  const lastCompletedRunDescription = !hasLastCompletedRun
    ? "Completion history is unavailable."
    : lastCompletedRun == null
      ? "No completed run has been recorded."
      : lastCompletedRun.id
        ? "Most recently completed enrichment run."
        : "Completion history is unavailable.";
  const activeRunsLabel = activeRunsCount == null ? "Unavailable" : activeRunsCount.toLocaleString();
  const activeRunsDescription = activeRunsCount == null
    ? "Active run count is unavailable."
    : activeRunsCount === 0
      ? "No active AI runs."
      : "AI runs currently in progress.";
  const failedJobsLabel = failedJobsValue == null ? "Unavailable" : failedJobsValue.toLocaleString();
  const failedJobsDescription = failedJobsValue == null
    ? "Failure telemetry is unavailable."
    : failedJobsValue === 0
      ? "No failed Jobs currently open."
      : "Failed Jobs require attention.";

  return (
    <div className="dashboard-container" aria-busy={isRefreshing}>
      <header className="dashboard-header">
        <div className="dashboard-header-copy">
          <h2>Command Center</h2>
          <p className="subtitle">
            Review collected jobs, enrichment progress, and Skills that need attention.
          </p>
          <p className="dashboard-refresh-status" role="status">
            {isRefreshing
              ? "Refreshing Dashboard…"
              : hasSectionError
                ? "Refresh completed with stale sections."
                : latestSuccessfulUpdate
                  ? `Latest section update at ${formatUpdatedAt(latestSuccessfulUpdate)}`
                  : "Dashboard has not loaded yet."}
          </p>
          <ul className="dashboard-section-status-list" aria-label="Dashboard data status">
            {Object.keys(SECTION_ENDPOINTS).map((key) => (
              <li key={key}>
                <span className="dashboard-section-status-label">{SECTION_LABELS[key]}</span>
                <strong>{sectionStatus(sections[key])}</strong>
                <small>{sectionStatusDescription(sections[key])}</small>
              </li>
            ))}
          </ul>
        </div>
        <div className="dashboard-header-actions">
          <button
            type="button"
            className="dashboard-refresh-button"
            onClick={refreshAll}
            disabled={isRefreshing}
          >
            <RefreshCw size={16} aria-hidden="true" />
            Refresh
          </button>
          <button
            type="button"
            className="dashboard-link-button"
            onClick={onNavigateToAI}
          >
            Open AI Enrichment
          </button>
        </div>
      </header>

      {statsSection.loading && !stats ? (
        <div className="dashboard-section-status glass-panel" role="status">
          <Activity className="spinner" size={28} />
          <p>Loading operational overview…</p>
        </div>
      ) : null}

      {statsSection.error ? (
        <div className="dashboard-section-error glass-panel" role="alert">
          <strong>
            {stats
              ? "Operational overview is stale."
              : "Operational overview is unavailable."}
          </strong>
          <span>{statsSection.error}</span>
          {stats && statsSection.lastUpdated ? (
            <span>
              Last successful update:{" "}
              {formatUpdatedAt(statsSection.lastUpdated)}
            </span>
          ) : null}
          <button
            type="button"
            className="dashboard-inline-button"
            onClick={() => loadSection("overview")}
          >
            Retry overview
          </button>
        </div>
      ) : null}

      {stats ? (
        <>
          <section
            className="dashboard-command-grid"
            aria-label="Operations snapshot"
          >
            <article className="dashboard-hero-panel glass-panel">
              <div className="dashboard-hero-copy">
                <p className="dashboard-panel-eyebrow">Operations Snapshot</p>
                <h3>Current operating posture</h3>
                <p>
                  Captured Jobs, enrichment backlog, and failure pressure for
                  the retained corpus.
                </p>
              </div>

              <div className="dashboard-signal-grid">
                <div className="dashboard-signal-item">
                  <span>AI coverage</span>
                  <strong>
                    {enrichmentCoverage == null
                      ? "N/A"
                      : `${enrichmentCoverage}%`}
                  </strong>
                  <small>
                    {hasAiEligibleCohort
                      ? `${eligibleEnrichedJobs.toLocaleString()} of ${aiEligibleJobs.toLocaleString()} AI-eligible Jobs enriched`
                      : "No AI-eligible Jobs are in the current corpus."}
                  </small>
                </div>
                <div className="dashboard-signal-item">
                  <span>Pending share</span>
                  <strong>
                    {pendingShare == null ? "N/A" : `${pendingShare}%`}
                  </strong>
                  <small>
                    {hasAiEligibleCohort
                      ? `${pendingEnrichment.toLocaleString()} AI-eligible Jobs still waiting for AI`
                      : "Pending share is unavailable until AI-eligible Jobs appear."}
                  </small>
                </div>
              </div>
            </article>

            <article className="dashboard-action-panel glass-panel">
              <p className="dashboard-panel-eyebrow">Next Action</p>
              <h3>Pending enrichment</h3>
              <p className="dashboard-action-copy">
                {pendingEnrichment > 0
                  ? `${pendingEnrichment.toLocaleString()} AI-eligible Jobs await enrichment. Preview candidates before starting a run.`
                  : "The AI-eligible enrichment backlog is clear."}
              </p>
              {ineligibleJobs > 0 ? (
                <p className="dashboard-action-copy">
                  {ineligibleJobs.toLocaleString()} retained Jobs are currently ineligible for AI enrichment.
                </p>
              ) : null}

            </article>
          </section>

          <div className="stats-grid">
            <div className="stat-card glass-panel">
              <div className="stat-icon-wrapper blue-glow">
                <Database size={24} className="stat-icon" />
              </div>
              <div className="stat-info">
                <div className="stat-value">{totalJobs.toLocaleString()}</div>
                <div className="stat-label">Total Jobs Acquired</div>
              </div>
            </div>
            <div className="stat-card glass-panel">
              <div className="stat-icon-wrapper purple-glow">
                <BrainCircuit size={24} className="stat-icon" />
              </div>
              <div className="stat-info">
                <div className="stat-value">
                  {eligibleEnrichedJobs.toLocaleString()}
                </div>
                <div className="stat-label">AI-Eligible Jobs Enriched</div>
              </div>
            </div>
            <div className="stat-card glass-panel">
              <div className="stat-icon-wrapper green-glow">
                <Clock3 size={24} className="stat-icon" />
              </div>
              <div className="stat-info">
                <div className="stat-value">
                  {pendingEnrichment.toLocaleString()}
                </div>
                <div className="stat-label">Pending AI-Eligible Jobs</div>
              </div>
            </div>
          </div>
        </>
      ) : null}

      <section className="dashboard-telemetry-panel glass-panel" aria-labelledby="ai-telemetry-heading">
        <div className="dashboard-chart-heading">
          <div>
            <h3 id="ai-telemetry-heading">AI run telemetry</h3>
            <p>Run activity and completion history from the independent AI overview read.</p>
          </div>
        </div>
        {aiSection.loading ? (
          <p className="dashboard-action-copy" role="status">
            {aiSection.data ? "Refreshing AI run telemetry. Last successful values remain visible." : "Loading AI run telemetry…"}
          </p>
        ) : null}
        {aiSection.error ? (
          <div className="dashboard-compact-error" role="alert">
            <strong>AI run telemetry {aiSection.data ? "is stale" : "is unavailable"}.</strong>
            <span>{aiSection.error}</span>
            {aiSection.lastUpdated ? (
              <span>Last successful update: {formatUpdatedAt(aiSection.lastUpdated)}</span>
            ) : null}
            <button type="button" className="dashboard-inline-button" onClick={() => loadSection("aiOverview")}>
              Retry AI telemetry
            </button>
          </div>
        ) : null}
        <div className="dashboard-telemetry-grid">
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
          <article className="category-chart-summary-card" aria-label="Failed AI Jobs">
            <span>Failed Jobs</span>
            <strong>{failedJobsLabel}</strong>
            <small>{failedJobsDescription}</small>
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
            onRetry={() => loadSection("skills")}
            onSelectSkill={(skill) =>
              onNavigateToJobs?.({ skillIds: [skill.code] })
            }
          />
        </div>
      </div>
    </div>
  );
}
