import React, { useEffect, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import { Pencil, X } from 'lucide-react';
import SkillTags from './SkillTags';
import ManualJobForm from './jobs/ManualJobForm';
import { formatExperienceDisplay } from '../utils/experienceDisplay';
import { formatSalaryDisplay } from '../utils/salaryDisplay';
import { apiFetchJsonResponse } from '../api/client';
import { decodeJobDetail, decodeJobRecommendations } from './jobDetailResponses';
import useModalDialog from '../hooks/useModalDialog';
import PostedDate from './PostedDate';
import ExpiryDate from './ExpiryDate';
import RequestDiagnostic from './RequestDiagnostic';
import { normalizeRequestError } from './requestDiagnosticUtils';

const RELATED_JOBS_UNAVAILABLE_MESSAGE = 'Related jobs are unavailable in the current runtime profile.';

const DETAIL_SECTIONS = [
  ['job-role-evidence', 'Posting details'],
  ['job-description', 'Job Description'],
  ['job-governed-skills', 'Skills'],
  ['job-ai-insights', 'AI Insights'],
  ['job-company-description', 'Company AI description'],
  ['job-related-jobs', 'Related Jobs'],
];

function getAiStateMessage(job) {
  if (job.job_intelligence_freshness === 'stale') {
    return 'Job Intelligence may be out of date for the current job facts. Run AI enrichment again to refresh it.';
  }
  if (!job.ai_enriched_at) {
    return 'AI enrichment not run yet';
  }
  return null;
}

function getAwaitingAiCopy() {
  return 'Awaiting AI enrichment output';
}

function getExperienceLabel(job) {
  if (!job.ai_enriched_at) {
    return getAwaitingAiCopy();
  }
  return formatExperienceDisplay(job).label;
}

function isExperienceEmpty(job) {
  if (!job.ai_enriched_at) {
    return true;
  }

  return ['Not specified', 'Not available'].includes(formatExperienceDisplay(job).label);
}

function formatRelatedJobScore(score) {
  if (typeof score !== 'number' || !Number.isFinite(score)) {
    return 'Similarity score unavailable';
  }

  return `Similarity score: ${score.toFixed(3)}`;
}

function humanizeContractValue(value) {
  if (!value) {
    return 'Unknown';
  }

  return String(value)
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (character) => character.toUpperCase())
    .replace(/\bAi\b/g, 'AI');
}

function sourceClassificationPathLabel(path) {
  const labels = Array.isArray(path?.nodes)
    ? path.nodes.map((node) => node?.label).filter(Boolean)
    : [];
  return labels.length > 0 ? labels.join(' / ') : 'Unknown Source Classification Path';
}

function relatedEmploymentTypesLabel(relatedJob) {
  if (relatedJob?.origin !== 'manual_entry' && relatedJob?.job_intelligence_availability?.source_attributes?.available === false) {
    return 'Employment Types unavailable';
  }

  const labels = Array.isArray(relatedJob?.employment_types)
    ? relatedJob.employment_types.map((employmentType) => employmentType?.label).filter(Boolean)
    : [];
  return labels.length > 0 ? labels.join(', ') : 'Employment Types Unknown';
}

function JobDetailDialog({ jobId, apiUrl, onClose, onRestoreFocus, onJobUpdated, capabilities = null, capabilitiesLoading = false }) {
  const dialogRef = useRef(null);
  const contentRef = useRef(null);
  const closeButtonRef = useRef(null);
  const editButtonRef = useRef(null);
  const editFormRef = useRef(null);
  const editExitGuardRef = useRef(null);
  const detailControllerRef = useRef(null);
  const relatedControllerRef = useRef(null);
  const retainDetailOnRefreshRef = useRef(false);
  const retainRelatedOnRefreshRef = useRef(false);
  const relatedActionRefs = useRef(new Map());
  const returnRelatedIdRef = useRef(null);
  const [navigationPath, setNavigationPath] = useState([{ id: jobId, title: null }]);
  const activeJobId = navigationPath.at(-1).id;
  const previousJob = navigationPath.at(-2);
  const [job, setJob] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [relatedJobs, setRelatedJobs] = useState([]);
  const [relatedJobsLoading, setRelatedJobsLoading] = useState(true);
  const [relatedJobsError, setRelatedJobsError] = useState(null);
  const [relatedJobsResultSource, setRelatedJobsResultSource] = useState('similarity');
  const [isEditing, setIsEditing] = useState(false);
  const [recommendationRevision, setRecommendationRevision] = useState(0);
  const [detailRevision, setDetailRevision] = useState(0);
  const recommendationsAvailable = capabilities?.recommendations?.similar_jobs?.available !== false;

  const requestClose = () => {
    if (!editExitGuardRef.current || editExitGuardRef.current()) onClose();
  };
  useModalDialog(dialogRef, { initialFocusRef: closeButtonRef, onRequestClose: requestClose, onRestoreFocus });

  useEffect(() => {
    let isActive = true;
    const controller = new AbortController();
    detailControllerRef.current = controller;
    const retainCurrentDetail = retainDetailOnRefreshRef.current;
    retainDetailOnRefreshRef.current = false;
    if (!retainCurrentDetail) setJob(null);
    setLoading(true);
    setError(null);

    apiFetchJsonResponse(`${apiUrl}/api/jobs/${activeJobId}`, { signal: controller.signal })
      .then(({ data, requestId }) => {
        if (!isActive || controller.signal.aborted) {
          return;
        }
        setJob(decodeJobDetail(data, activeJobId, requestId));
        setLoading(false);
      })
      .catch((err) => {
        if (!isActive || controller.signal.aborted) {
          return;
        }
        const normalizedError = normalizeRequestError(err);
        setError({
          ...normalizedError,
          message: err.status === 404 ? 'Job not found' : normalizedError.message,
        });
        setLoading(false);
      });

    return () => {
      isActive = false;
      controller.abort();
      if (detailControllerRef.current === controller) detailControllerRef.current = null;
    };
  }, [activeJobId, apiUrl, detailRevision]);

  useEffect(() => {
    let isActive = true;

    const retainCurrentRelated = retainRelatedOnRefreshRef.current;
    retainRelatedOnRefreshRef.current = false;
    if (!retainCurrentRelated) setRelatedJobs([]);
    setRelatedJobsError(null);

    if (capabilitiesLoading) {
      setRelatedJobsLoading(true);
      return () => {
        isActive = false;
      };
    }

    if (!recommendationsAvailable) {
      setRelatedJobsLoading(false);
      setRelatedJobsError({ message: RELATED_JOBS_UNAVAILABLE_MESSAGE, requestId: null });
      return () => {
        isActive = false;
      };
    }

    setRelatedJobsLoading(true);

    const controller = new AbortController();
    relatedControllerRef.current = controller;
    apiFetchJsonResponse(`${apiUrl}/api/jobs/${activeJobId}/similar`, { signal: controller.signal, timeoutMs: 10000 })
      .then(({ data, requestId }) => {
        if (!isActive || controller.signal.aborted) {
          return;
        }
        const result = decodeJobRecommendations(data, activeJobId, requestId);
        setRelatedJobs(result.recommendations);
        setRelatedJobsResultSource(result.result_source);
        setRelatedJobsLoading(false);
      })
      .catch((err) => {
        if (!isActive || controller.signal.aborted) {
          return;
        }
        const normalizedError = normalizeRequestError(err);
        setRelatedJobsError({
          ...normalizedError,
          message: err.code === 'REQUEST_TIMEOUT'
            ? 'Related jobs timed out. Try again later.'
            : normalizedError.message,
        });
        setRelatedJobsLoading(false);
      });

    return () => {
      isActive = false;
      controller.abort();
      if (relatedControllerRef.current === controller) relatedControllerRef.current = null;
    };
  }, [activeJobId, apiUrl, capabilitiesLoading, recommendationsAvailable, recommendationRevision]);

  useEffect(() => {
    const returnId = returnRelatedIdRef.current;
    if (!returnId || loading || relatedJobsLoading) return;
    if (document.activeElement === closeButtonRef.current) {
      (relatedActionRefs.current.get(returnId) || closeButtonRef.current)?.focus();
    }
    returnRelatedIdRef.current = null;
  }, [loading, relatedJobsLoading, relatedJobs]);

  useEffect(() => {
    if (isEditing) {
      editFormRef.current?.querySelector('input:not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled)')?.focus();
    }
  }, [isEditing]);

  const closeEditForm = () => {
    editButtonRef.current?.focus();
    setIsEditing(false);
  };

  const prepareNavigation = ({ retainCurrentReads = false } = {}) => {
    detailControllerRef.current?.abort();
    relatedControllerRef.current?.abort();
    if (retainCurrentReads) {
      retainDetailOnRefreshRef.current = true;
      retainRelatedOnRefreshRef.current = true;
    } else {
      retainDetailOnRefreshRef.current = false;
      retainRelatedOnRefreshRef.current = false;
      setJob(null);
      setRelatedJobs([]);
    }
    setError(null);
    setRelatedJobsError(null);
    setIsEditing(false);
    setLoading(true);
    setRelatedJobsLoading(true);
    closeButtonRef.current?.focus();
    if (contentRef.current) contentRef.current.scrollTop = 0;
  };

  const openRelatedJob = (relatedJob) => {
    if (isEditing || loading || !relatedJob.id || relatedJob.id === activeJobId) return;
    returnRelatedIdRef.current = null;
    prepareNavigation();
    setNavigationPath((path) => [
      ...path.slice(0, -1), { id: activeJobId, title: job.title },
      { id: relatedJob.id, title: relatedJob.title },
    ]);
  };

  const goBack = () => {
    if (isEditing || !previousJob) return;
    returnRelatedIdRef.current = activeJobId;
    prepareNavigation();
    setNavigationPath((path) => path.slice(0, -1));
  };

  const retryCurrentReads = () => {
    if (isEditing) return;
    returnRelatedIdRef.current = null;
    prepareNavigation({ retainCurrentReads: true });
    setDetailRevision((revision) => revision + 1);
    setRecommendationRevision((revision) => revision + 1);
  };

  const handleOverlayClick = (e) => {
    if (e.target === e.currentTarget) {
      requestClose();
    }
  };

  const originalJobUrl = job?.original_job_url || null;
  const descriptionHtml = DOMPurify.sanitize(job?.description ?? '');
  const isManual = job?.origin === 'manual_entry';
  const sourceAttributesAvailable = job?.job_intelligence_availability?.source_attributes?.available === true;
  const skillsAvailable = job?.job_intelligence_availability?.skills?.available === true
    && Array.isArray(job?.skill_state?.skills);
  const aiStateMessage = job ? getAiStateMessage(job) : null;
  const sourceClassificationPaths = Array.isArray(job?.source_classification_paths)
    ? job.source_classification_paths
    : [];
  const employmentTypes = Array.isArray(job?.employment_types)
    ? job.employment_types
    : [];
  const sourceEmploymentLabels = Array.isArray(job?.source_employment_labels)
    ? job.source_employment_labels
    : [];
  const governedSkillNames = skillsAvailable
    ? job.skill_state.skills.map((skill) => skill?.name).filter(Boolean)
    : [];

  const jumpToSection = (id) => {
    const section = dialogRef.current?.querySelector(`#${id}`);
    section?.scrollIntoView?.({ block: 'start' });
    section?.focus({ preventScroll: true });
  };

  return (
    <dialog ref={dialogRef} className="modal-overlay" onClick={handleOverlayClick}
      aria-modal="true" aria-labelledby={job ? 'job-detail-title' : undefined}
      aria-label={job ? undefined : 'Job details'}>
      <div
        ref={contentRef}
        className="modal-content job-detail-modal"
      >
        <button
          ref={closeButtonRef}
          type="button"
          className="modal-close"
          onClick={requestClose}
          aria-label="Close job details"
        >
          <X size={18} />
        </button>

        {previousJob && (
          <button type="button" className="job-detail-back" onClick={goBack} disabled={isEditing}>
            Back to {previousJob.title || 'previous job'}
          </button>
        )}

        {loading && (
          <div className="modal-loading" role="status" aria-live="polite">
            Loading job details…
          </div>
        )}

        {error && (
          <div className="modal-error" role="alert">
            <p>{error.message}</p>
            <RequestDiagnostic requestId={error.requestId} />
            <button type="button" className="job-detail-recovery" onClick={retryCurrentReads}>Retry job details</button>
            <button type="button" className="job-detail-recovery" onClick={requestClose}>Close</button>
          </div>
        )}

        {job && (
          <>
            <div className="modal-header">
              <h2 id="job-detail-title">{job.title}</h2>
              <p className="modal-company">{job.company_name}</p>
              <p className="modal-location">{job.location?.trim() || 'Location not provided'}</p>
              <p className="modal-meta-item">
                Origin: {job.origin === 'manual_entry' ? 'Manual Entry' : humanizeContractValue(job.origin)}
              </p>
              {job.enrichment_eligibility === 'needs_job_description' && (
                <p className="modal-ai-state">Needs job description before AI enrichment</p>
              )}
              {job.manual_editable && (
                <button ref={editButtonRef} type="button" onClick={() => {
                  if (isEditing) {
                    if (!editExitGuardRef.current || editExitGuardRef.current()) closeEditForm();
                  }
                  else setIsEditing(true);
                }}>
                  <Pencil size={15} /> {isEditing ? 'Close edit form' : 'Edit Manual Job'}
                </button>
              )}
            </div>

            <nav className="job-detail-navigation" aria-label="Job detail sections">
              <span>Jump to</span>
              {DETAIL_SECTIONS.map(([id, label]) => (
                <button key={id} type="button" onClick={() => jumpToSection(id)}>{label}</button>
              ))}
              <button type="button" onClick={retryCurrentReads} disabled={isEditing}>Refresh job details</button>
            </nav>

            {isEditing && (
              <div ref={editFormRef}>
                <ManualJobForm
                  exitGuardRef={editExitGuardRef}
                  endpoint={`/jobs/manual/${job.id}`}
                  method="PATCH"
                  submitLabel="Save Job"
                  initialValue={{
                    title: job.title,
                    description: job.description || '',
                    company: {
                      mode: 'existing',
                      value: { id: job.company_id, name: job.company_name },
                    },
                    details: {
                      salaryMin: job.salary_min == null ? '' : String(job.salary_min),
                      salaryMax: job.salary_max == null ? '' : String(job.salary_max),
                      salaryCurrency: job.salary_currency || 'HKD',
                      location: job.location || '',
                      employmentTypeCodes: employmentTypes.map((item) => item.code),
                      postedDate: job.posted_date ? String(job.posted_date).slice(0, 10) : '',
                      experienceMin: job.experience_min_years == null ? '' : String(job.experience_min_years),
                      experienceMax: job.experience_max_years == null ? '' : String(job.experience_max_years),
                    },
                  }}
                  onSuccess={(updatedJob) => {
                    setJob(updatedJob);
                    closeEditForm();
                    setRecommendationRevision((revision) => revision + 1);
                    onJobUpdated?.(updatedJob);
                  }}
                  onCancel={closeEditForm}
                />
              </div>
            )}

           <section
              id="job-role-evidence"
              tabIndex={-1}
              className="modal-section"
              role="region"
              aria-labelledby="job-role-evidence-heading"
            >
              <h3 id="job-role-evidence-heading">Role Evidence</h3>
              <p className="modal-evidence-note">{isManual ? 'Details entered manually.' : 'Details recorded from the original posting.'}</p>
              {!isManual && !sourceAttributesAvailable && <p className="modal-empty">Source attributes unavailable. Refresh job details to check again.</p>}
              <dl className="modal-kv">
                {isManual && !job.ai_enriched_at && (job.experience_min_years != null || job.experience_max_years != null) && (
                  <>
                    <dt>Entered experience</dt>
                    <dd>{formatExperienceDisplay(job).detail}</dd>
                  </>
                )}
                <dt>Salary</dt>
                <dd>{formatSalaryDisplay(job)}</dd>
                <dt>Employment Types</dt>
                <dd>
                  {!isManual && !sourceAttributesAvailable ? 'Unavailable' : employmentTypes.length > 0 ? (
                    <span className="modal-inline-tags">
                      {employmentTypes.map((employmentType) => (
                        <span key={employmentType.code} className="tag type-tag">
                          {employmentType.label}
                        </span>
                      ))}
                    </span>
                  ) : (
                    'Employment Types not recorded'
                  )}
                </dd>
                <dt>Source Classification Paths</dt>
                <dd>
                  {isManual ? 'Not applicable to Manual Entry' : !sourceAttributesAvailable ? 'Unavailable' : sourceClassificationPaths.length > 0 ? (
                    <ul className="modal-contract-list">
                      {sourceClassificationPaths.map((path) => (
                        <li key={path.id}>
                          <strong>{sourceClassificationPathLabel(path)}</strong>
                          <span>
                            {path.is_primary
                              ? `Primary (${humanizeContractValue(path.primary_basis)})`
                              : 'Not declared Primary'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    'No Source Classification Path evidence'
                  )}
                </dd>
                <dt>Source Employment Labels</dt>
                <dd>
                  {isManual ? 'Not applicable to Manual Entry' : !sourceAttributesAvailable ? 'Unavailable' : sourceEmploymentLabels.length > 0 ? (
                    <ul className="modal-contract-list compact">
                      {sourceEmploymentLabels.map((label) => (
                        <li key={label.id}>
                          <span>{label.raw_label || label.raw_code || 'Unknown source label'}</span>
                          <span>
                            {label.mapped_type_code
                              ? `Mapped to ${humanizeContractValue(label.mapped_type_code)}`
                              : 'Unmapped evidence'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    'No Source Employment Label evidence'
                  )}
                </dd>
              </dl>

              <div className="modal-meta">
                <p className="modal-meta-item"><PostedDate postedDate={job.posted_date} /></p>
                <ExpiryDate expiryDate={job.expiry_date} isExpired={job.is_expired} />
                {originalJobUrl && (
                  <a className="modal-link" href={originalJobUrl} target="_blank" rel="noreferrer">
                    Original job post
                  </a>
                )}
              </div>
            </section>

            <section id="job-description" tabIndex={-1} className="modal-section" aria-labelledby="job-description-heading">
              <h3 id="job-description-heading">Job Description</h3>
              <p className="modal-evidence-note">{isManual ? 'Entered manually.' : 'Saved from the original posting.'}</p>
              {descriptionHtml.trim() ? (
                <div className="modal-description" dangerouslySetInnerHTML={{ __html: descriptionHtml }} />
              ) : (
                <p className="modal-empty">{isManual
                  ? 'Job Description not provided. Use Edit Manual Job to add it.'
                  : 'Job Description not available in the saved posting.'}</p>
              )}
            </section>

            <section id="job-governed-skills" tabIndex={-1} className="modal-section" aria-labelledby="governed-skills-heading">
              <h3 id="governed-skills-heading">Skills</h3>
              <p className="modal-evidence-note">Governed skills recorded for this job. Check the Job Description for source evidence.</p>
              {!skillsAvailable ? <p className="modal-empty">Skills unavailable. Refresh job details to check again.</p> : governedSkillNames.length > 0 ? (
                <SkillTags skills={governedSkillNames} />
              ) : (
                <p className="modal-empty">
                  {job.ai_enriched_at
                    ? 'No governed skills recorded for this job'
                    : getAwaitingAiCopy()}
                </p>
              )}
            </section>

            <section id="job-ai-insights" tabIndex={-1} className="modal-section modal-section-ai" aria-labelledby="job-ai-insights-heading">
              <h3 id="job-ai-insights-heading">AI Insights</h3>
              <p className="modal-evidence-note">Saved AI enrichment output. Check it against the Job Description.</p>
              {aiStateMessage && <p className="modal-ai-state">{aiStateMessage}</p>}

              <div className="modal-subsection">
                <h4>AI Summary</h4>
                <p className={!job.ai_summary ? 'modal-empty' : undefined}>
                  {job.ai_summary || (job.ai_enriched_at
                    ? 'No AI summary extracted from this posting'
                  : getAwaitingAiCopy())}
                </p>
              </div>

              <div className="modal-subsection">
                <h4>Experience</h4>
                <p className={isExperienceEmpty(job) ? 'modal-empty modal-experience-label' : 'modal-experience-label'}>
                  {getExperienceLabel(job)}
                </p>
                {job.ai_enriched_at && (
                  <p className="modal-experience-detail">{formatExperienceDisplay(job).detail}</p>
                )}
              </div>
            </section>

            <section id="job-company-description" tabIndex={-1} className="modal-section" aria-labelledby="company-description-heading">
              <h3 id="company-description-heading">Company AI description</h3>
              <p className="modal-evidence-note">Generated Company information shared across its jobs.</p>
              <dl className="modal-kv modal-company-description">
                <dt>Summary</dt>
                <dd>{job.company_ai_description || 'No company AI description available'}</dd>
              </dl>
            </section>

            <section id="job-related-jobs" tabIndex={-1} className="modal-section" aria-labelledby="job-related-jobs-heading">
              <h3 id="job-related-jobs-heading">Related Jobs</h3>
              {!relatedJobsLoading && !relatedJobsError && relatedJobs.length > 0 && <p className="modal-evidence-note">
                {relatedJobsResultSource === 'ai_ranked'
                  ? 'AI-ranked from the latest enrichment'
                  : relatedJobsResultSource === 'similarity'
                    ? 'Suggested by job similarity'
                    : 'Related jobs from an unspecified ranking source'}
              </p>}
              {relatedJobsLoading ? (
                <p className="modal-empty" role="status" aria-live="polite">Loading related jobs...</p>
              ) : relatedJobs.length > 0 ? (
                <div className="related-jobs-list">
                  {relatedJobs.map((relatedJob) => (
                    <article
                      key={relatedJob.id}
                      className="related-job-card"
                      aria-labelledby={`related-job-${relatedJob.id}-title`}
                    >
                      <div className="related-job-card-header">
                        <h4 id={`related-job-${relatedJob.id}-title`}>{relatedJob.title}</h4>
                        {relatedJobsResultSource === 'similarity' && (
                          <span className="related-job-score">
                            {formatRelatedJobScore(relatedJob.combined_score)}
                          </span>
                        )}
                      </div>
                      <p className="related-job-company">{relatedJob.company_name || 'Unknown company'}</p>
                      <div className="related-job-meta">
                        {relatedJob.location && <span>{relatedJob.location}</span>}
                        <span>{relatedEmploymentTypesLabel(relatedJob)}</span>
                        <PostedDate postedDate={relatedJob.posted_date} />
                      </div>
                      {relatedJob.reason && <p className="related-job-reason">{relatedJob.reason}</p>}
                      <button
                        ref={(button) => {
                          if (button) relatedActionRefs.current.set(relatedJob.id, button);
                          else relatedActionRefs.current.delete(relatedJob.id);
                        }}
                        type="button"
                        className="related-job-view"
                        aria-label={`View details for ${relatedJob.title} at ${relatedJob.company_name || 'Unknown company'}`}
                        disabled={isEditing || !relatedJob.id || relatedJob.id === activeJobId}
                        onClick={() => openRelatedJob(relatedJob)}
                      >View details</button>
                    </article>
                  ))}
                </div>
              ) : relatedJobsError ? (
                <div role={recommendationsAvailable ? 'alert' : undefined}>
                  <p className="modal-empty">{relatedJobsError.message}</p>
                  <RequestDiagnostic requestId={relatedJobsError.requestId} />
                  {recommendationsAvailable && !capabilitiesLoading && (
                    <button type="button" className="job-detail-recovery" disabled={isEditing} onClick={retryCurrentReads}>Retry related jobs</button>
                  )}
                </div>
              ) : (
                <p className="modal-empty">
                  No related jobs available
                </p>
              )}
            </section>
          </>
        )}
      </div>
    </dialog>
  );
}

function JobDetailModal({ jobId, ...props }) {
  return <JobDetailDialog key={jobId} jobId={jobId} {...props} />;
}

export default JobDetailModal;
