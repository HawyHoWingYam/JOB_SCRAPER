import React, { useEffect, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import { Pencil, X } from 'lucide-react';
import SkillTags from './SkillTags';
import ManualJobForm from './jobs/ManualJobForm';
import { formatExperienceDisplay } from '../utils/experienceDisplay';
import { apiFetchJson } from '../api/client';

const RELATED_JOBS_UNAVAILABLE_MESSAGE = 'Related jobs are unavailable in the current runtime profile.';

const DETAIL_SECTIONS = [
  ['job-role-evidence', 'Posting details'],
  ['job-description', 'Job Description'],
  ['job-governed-skills', 'Skills'],
  ['job-ai-insights', 'AI Insights'],
  ['job-company-description', 'Company AI description'],
  ['job-related-jobs', 'Related Jobs'],
];

function salaryLabel(job) {
  const value = job.salary_range;
  if (value != null && String(value).trim() && !/^n\/a$/i.test(String(value).trim())) {
    return value;
  }
  const minimum = typeof job.salary_min === 'number' && Number.isFinite(job.salary_min) ? job.salary_min : null;
  const maximum = typeof job.salary_max === 'number' && Number.isFinite(job.salary_max) ? job.salary_max : null;
  const currency = String(job.salary_currency || '').trim();
  const amount = number => `${currency ? `${currency} ` : ''}${number.toLocaleString('en-HK')}`;
  if (minimum !== null && maximum !== null) {
    return minimum === maximum ? amount(minimum) : `${amount(minimum)}–${maximum.toLocaleString('en-HK')}`;
  }
  if (minimum !== null) return `${amount(minimum)} or more`;
  if (maximum !== null) return `Up to ${amount(maximum)}`;
  return job.origin === 'manual_entry' ? 'Salary not provided' : 'Salary not provided in this posting';
}

function formatRelativePostedState(postedDate) {
  if (!postedDate) {
    return 'Posted date unavailable';
  }

  const parsed = new Date(postedDate);
  if (Number.isNaN(parsed.getTime())) {
    return 'Posted date unavailable';
  }

  const diffMs = Math.max(0, Date.now() - parsed.getTime());
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays === 0) {
    return 'Posted today';
  }
  if (diffDays === 1) {
    return 'Posted 1 day ago';
  }
  return `Posted ${diffDays} days ago`;
}

function formatLongDate(value) {
  if (!value) {
    return null;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return parsed.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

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

function getExpiryLabel(job) {
  const formatted = formatLongDate(job.expiry_date);
  if (!formatted) {
    return null;
  }

  if (job.is_expired) {
    return `Expired on ${formatted}`;
  }
  return `Application closes ${formatted}`;
}

function formatRelatedJobScore(score) {
  if (typeof score !== 'number' || !Number.isFinite(score)) {
    return 'Score unavailable';
  }

  return `${Math.round(score * 100)}%`;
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
  if (relatedJob?.job_intelligence_availability?.source_attributes?.available === false) {
    return 'Employment Types unavailable';
  }

  const labels = Array.isArray(relatedJob?.employment_types)
    ? relatedJob.employment_types.map((employmentType) => employmentType?.label).filter(Boolean)
    : [];
  return labels.length > 0 ? labels.join(', ') : 'Employment Types Unknown';
}

function JobDetailDialog({ jobId, apiUrl, onClose, onRestoreFocus, onJobUpdated, capabilities = null, capabilitiesLoading = false }) {
  const dialogRef = useRef(null);
  const closeButtonRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const restoreFocusRef = useRef(onRestoreFocus);
  const editButtonRef = useRef(null);
  const editFormRef = useRef(null);
  const editExitGuardRef = useRef(null);
  const detailControllerRef = useRef(null);
  const relatedControllerRef = useRef(null);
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
  const [relatedJobsError, setRelatedJobsError] = useState('');
  const [relatedJobsResultSource, setRelatedJobsResultSource] = useState('similarity');
  const [isEditing, setIsEditing] = useState(false);
  const [recommendationRevision, setRecommendationRevision] = useState(0);
  const [detailRevision, setDetailRevision] = useState(0);
  const recommendationsAvailable = capabilities?.recommendations?.similar_jobs?.available !== false;

  useEffect(() => {
    onCloseRef.current = onClose;
    restoreFocusRef.current = onRestoreFocus;
  }, [onClose, onRestoreFocus]);

  useEffect(() => {
    const previouslyFocused = document.activeElement;
    closeButtonRef.current?.focus();

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (!editExitGuardRef.current || editExitGuardRef.current()) onCloseRef.current();
        return;
      }

      if (event.key !== 'Tab') {
        return;
      }

      const focusable = Array.from(dialogRef.current?.querySelectorAll(
        'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
      ) || []).filter((element) => element.getAttribute('aria-hidden') !== 'true');
      if (focusable.length === 0) {
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const activeElement = document.activeElement;
      const focusIsOutsideDialog = !dialogRef.current?.contains(activeElement);

      if (event.shiftKey && (activeElement === first || focusIsOutsideDialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (activeElement === last || focusIsOutsideDialog)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (previouslyFocused instanceof HTMLElement && previouslyFocused.isConnected) {
        previouslyFocused.focus();
      } else {
        restoreFocusRef.current?.();
      }
    };
  }, []);

  useEffect(() => {
    let isActive = true;
    const controller = new AbortController();
    detailControllerRef.current = controller;
    setJob(null);
    setLoading(true);
    setError(null);

    apiFetchJson(`${apiUrl}/api/jobs/${activeJobId}`, { signal: controller.signal })
      .then((data) => {
        if (!isActive || controller.signal.aborted) {
          return;
        }
        setJob(data);
        setLoading(false);
      })
      .catch((err) => {
        if (!isActive || controller.signal.aborted) {
          return;
        }
        setError(err.status === 404 ? 'Job not found' : err.message);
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

    setRelatedJobs([]);
    setRelatedJobsError('');

    if (capabilitiesLoading) {
      setRelatedJobsLoading(true);
      return () => {
        isActive = false;
      };
    }

    if (!recommendationsAvailable) {
      setRelatedJobsLoading(false);
      setRelatedJobsError(RELATED_JOBS_UNAVAILABLE_MESSAGE);
      return () => {
        isActive = false;
      };
    }

    setRelatedJobsLoading(true);

    const controller = new AbortController();
    relatedControllerRef.current = controller;
    apiFetchJson(`${apiUrl}/api/jobs/${activeJobId}/similar`, { signal: controller.signal, timeoutMs: 10000 })
      .then((data) => {
        if (!isActive || controller.signal.aborted) {
          return;
        }
        setRelatedJobs(data.recommendations || []);
        setRelatedJobsResultSource(data.result_source || 'similarity');
        setRelatedJobsLoading(false);
      })
      .catch((err) => {
        if (!isActive || controller.signal.aborted) {
          return;
        }
        if (err.code === 'REQUEST_TIMEOUT') {
          setRelatedJobsError('Related jobs timed out. Try again later.');
        } else {
          setRelatedJobsError(err.message);
        }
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
  const requestClose = () => {
    if (!editExitGuardRef.current || editExitGuardRef.current()) onClose();
  };

  const prepareNavigation = () => {
    detailControllerRef.current?.abort();
    relatedControllerRef.current?.abort();
    setJob(null);
    setRelatedJobs([]);
    setError(null);
    setRelatedJobsError('');
    setIsEditing(false);
    setLoading(true);
    setRelatedJobsLoading(true);
    closeButtonRef.current?.focus();
    if (dialogRef.current) dialogRef.current.scrollTop = 0;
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
    prepareNavigation();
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
  const expiryLabel = job ? getExpiryLabel(job) : null;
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
    <div className="modal-overlay" onClick={handleOverlayClick}>
      <div
        ref={dialogRef}
        className="modal-content job-detail-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={job ? 'job-detail-title' : undefined}
        aria-label={job ? undefined : 'Job details'}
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
            <p>{error}</p>
            <button type="button" onClick={retryCurrentReads}>Retry job details</button>
            <button type="button" onClick={requestClose}>Close</button>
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
                <dt>Salary</dt>
                <dd>{salaryLabel(job)}</dd>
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
                <p className="modal-meta-item">{formatRelativePostedState(job.posted_date)}</p>
                {expiryLabel && <p className="modal-meta-item">{expiryLabel}</p>}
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
                  : 'Suggested by job similarity'}
              </p>}
              {relatedJobsLoading ? (
                <p className="modal-empty">Loading related jobs...</p>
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
                        {relatedJobsResultSource !== 'ai_ranked' && (
                          <span className="related-job-score">
                            {formatRelatedJobScore(relatedJob.combined_score)}
                          </span>
                        )}
                      </div>
                      <p className="related-job-company">{relatedJob.company_name || 'Unknown company'}</p>
                      <div className="related-job-meta">
                        {relatedJob.location && <span>{relatedJob.location}</span>}
                        <span>{relatedEmploymentTypesLabel(relatedJob)}</span>
                        {relatedJob.posted_date && <span>{formatRelativePostedState(relatedJob.posted_date)}</span>}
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
                  <p className="modal-empty">{relatedJobsError}</p>
                  {recommendationsAvailable && !capabilitiesLoading && (
                    <button type="button" disabled={isEditing} onClick={retryCurrentReads}>Retry related jobs</button>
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
    </div>
  );
}

function JobDetailModal({ jobId, ...props }) {
  return <JobDetailDialog key={jobId} jobId={jobId} {...props} />;
}

export default JobDetailModal;
