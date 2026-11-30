import { useId, useMemo, useState } from "react";
import { metricCount } from "../../utils/metricCount";
import { isSkillStatsPayload } from "../../utils/skillStats";
import { getDateEvidencePresentation } from "../../utils/dateEvidenceDisplay";
import RequestDiagnostic from "../RequestDiagnostic";

const SKILL_BUCKET_ORDER = [
  "Backend",
  "Database",
  "Frontend",
  "Data",
  "Platform & Cloud",
  "Systems & Network",
  "Security & Identity",
  "Support",
  "Infrastructure",
];

const VISIBLE_SKILLS_PER_BUCKET = 4;

function groupSkills(skills) {
  const grouped = new Map(SKILL_BUCKET_ORDER.map((bucket) => [bucket, []]));

  for (const skill of skills || []) {
    const bucket = String(skill?.dashboard_bucket || "").trim();
    if (!bucket) continue;
    if (!grouped.has(bucket)) grouped.set(bucket, []);
    grouped.get(bucket).push(skill);
  }

  return Array.from(grouped, ([bucket, bucketSkills]) => ({
    bucket,
    skills: bucketSkills,
  })).filter((entry) => entry.skills.length > 0);
}

function formatUpdatedAt(value) {
  const timestamp = typeof value === "number" ? value : Date.parse(value);
  if (!Number.isFinite(timestamp)) return null;
  return getDateEvidencePresentation(new Date(timestamp).toISOString())?.absolute || null;
}

function percentageLabel(value, denominator) {
  if (denominator === 0) return "N/A";
  const percent = metricCount(value);
  return denominator > 0 && percent != null && percent <= 100 ? `${percent}%` : "Unavailable";
}

function skillActionLabel(skill) {
  return `Browse retained Jobs matched to ${skill.name}`;
}

function skillValuesLabel(skill, denominator) {
  const count = metricCount(skill.count);
  const prevalence = percentageLabel(skill.prevalence, denominator);
  return `${count == null ? "Enriched Job count unavailable" : `${count.toLocaleString()} enriched Jobs`} · ${prevalence === "Unavailable" ? "Prevalence unavailable" : prevalence}`;
}

function ChartError({ error, errorRequestId, hasData, loading, lastUpdated, onRetry }) {
  return (
    <div className="dashboard-chart-error" role={loading ? "status" : "alert"} aria-label="Skills read">
      <strong>
        {loading ? "Refreshing matched canonical Skills…" : hasData ? "Skills data is stale." : "Skills data is unavailable."}
      </strong>
      <span>{loading ? `Previous failure: ${error}` : error}</span>
      <RequestDiagnostic key={errorRequestId} requestId={errorRequestId} />
      {hasData && lastUpdated ? (
        <span>Last successful update: {formatUpdatedAt(lastUpdated)}</span>
      ) : null}
      <button
        type="button"
        className="dashboard-inline-button"
        onClick={onRetry}
        aria-disabled={loading}
        aria-busy={loading}
      >
        Retry skills
      </button>
    </div>
  );
}

export default function SkillChart({
  data = null,
  loading = false,
  error = null,
  errorRequestId = null,
  lastUpdated = null,
  onRetry,
  onSelectSkill,
}) {
  const browseScopeId = useId();
  const [expandedBuckets, setExpandedBuckets] = useState(() => new Set());
  const snapshot = isSkillStatsPayload(data) ? data : null;
  const readError = error || (data != null && !snapshot ? "Skills response is unavailable." : null);
  const groups = useMemo(() => groupSkills(snapshot?.skills), [snapshot]);
  const processedTotal = metricCount(snapshot?.processed_total);
  const matchedTotal = metricCount(snapshot?.matched_job_total);
  const coverage = processedTotal === 0 ? "N/A" : matchedTotal == null
    ? "Unavailable" : percentageLabel(snapshot?.match_coverage, processedTotal);
  const returnedCount = groups.reduce(
    (count, entry) => count + entry.skills.length,
    0,
  );
  const visibleCount = groups.reduce(
    (count, entry) =>
      count +
      (expandedBuckets.has(entry.bucket)
        ? entry.skills.length
        : Math.min(entry.skills.length, VISIBLE_SKILLS_PER_BUCKET)),
    0,
  );

  function toggleBucket(bucket) {
    setExpandedBuckets((current) => {
      const next = new Set(current);
      if (next.has(bucket)) next.delete(bucket);
      else next.add(bucket);
      return next;
    });
  }

  return (
    <section
      className="chart-container dashboard-skill-chart"
      aria-labelledby="skill-chart-title"
    >
      <div className="dashboard-chart-heading">
        <div>
          <h3 id="skill-chart-title" tabIndex={-1}>Top Matched Canonical Skills</h3>
          <p>
            Current canonical matches in successfully enriched corpus Jobs.
            Unresolved, generic, and rejected mentions are outside this ranking.
          </p>
        </div>
        {snapshot ? (
          <div className="dashboard-chart-badge">
            {visibleCount === returnedCount
              ? `${returnedCount} returned`
              : `${visibleCount} of ${returnedCount} visible`}
          </div>
        ) : null}
      </div>

      {loading && !snapshot && !readError ? (
        <p className="dashboard-chart-status" role="status">
          Loading matched canonical Skills…
        </p>
      ) : null}
      {loading && snapshot && !readError ? (
        <p className="dashboard-chart-status" role="status">
          Refreshing matched canonical Skills…
        </p>
      ) : null}
      {readError ? (
        <ChartError
          error={readError}
          errorRequestId={errorRequestId}
          hasData={Boolean(snapshot)}
          loading={loading}
          lastUpdated={lastUpdated}
          onRetry={onRetry}
        />
      ) : null}

      {snapshot ? (
        <>
          <div className="category-chart-summary-grid skill-chart-summary-grid">
            <div className="category-chart-summary-card">
              <span>Canonical Skill Match Coverage</span>
              <strong>{coverage}</strong>
              <small>
                {processedTotal === 0 ? "No successfully enriched Jobs are in this corpus."
                  : matchedTotal == null || processedTotal == null
                    ? "The matched or successfully enriched Job count is unavailable."
                    : `${matchedTotal.toLocaleString()} of ${processedTotal.toLocaleString()} successfully enriched Jobs have at least one match.`}
              </small>
            </div>
          </div>

          {groups.length === 0 ? (
            <p className="chart-empty-state">
              {snapshot.skills.length === 0 ? "No ranked canonical Skills returned for this view."
                : "No dashboard Skill groups in this response."}
            </p>
          ) : (
            <div className="skill-chart-grid">
              {groups.map(({ bucket, skills }, bucketIndex) => {
                const expanded = expandedBuckets.has(bucket);
                const visibleSkills = expanded
                  ? skills
                  : skills.slice(0, VISIBLE_SKILLS_PER_BUCKET);
                const hiddenCount = Math.max(
                  skills.length - VISIBLE_SKILLS_PER_BUCKET,
                  0,
                );

                return (
                  <section
                    key={bucket}
                    className="skill-chart-card"
                    aria-labelledby={`skill-bucket-${bucketIndex}`}
                  >
                    <div className="skill-chart-card-header">
                      <h4 id={`skill-bucket-${bucketIndex}`}>{bucket}</h4>
                      <span
                        aria-label={`${skills.length} returned Skills in ${bucket}`}
                      >
                        {skills.length}
                      </span>
                    </div>

                    <ul className="skill-chart-list">
                      {visibleSkills.map((skill, skillIndex) => (
                        <li key={skill.code}>
                          <button
                            type="button"
                            className="skill-chart-row skill-chart-row-action"
                            aria-label={skillActionLabel(skill)}
                            aria-describedby={`${browseScopeId}-${bucketIndex}-${skillIndex} ${browseScopeId}`}
                            onClick={() => onSelectSkill?.(skill)}
                          >
                            <span>{skill.name}</span>
                            <strong id={`${browseScopeId}-${bucketIndex}-${skillIndex}`}>
                              {skillValuesLabel(skill, processedTotal)}
                            </strong>
                          </button>
                        </li>
                      ))}
                    </ul>

                    {hiddenCount > 0 ? (
                      <button
                        type="button"
                        className="skill-chart-overflow"
                        aria-expanded={expanded}
                        onClick={() => toggleBucket(bucket)}
                      >
                        {expanded ? "Show less" : `Show ${hiddenCount} more`}
                      </button>
                    ) : null}
                  </section>
                );
              })}
            </div>
          )}

          <p id={browseScopeId} className="category-chart-footnote">
            Skill prevalence uses successfully enriched, non-deleted Jobs as its
            denominator. Jobs may have multiple Skills, so percentages do not
            sum to 100%. Browsing a Skill includes all retained Jobs with that
            match, so the result total may differ.
          </p>
        </>
      ) : null}
    </section>
  );
}
