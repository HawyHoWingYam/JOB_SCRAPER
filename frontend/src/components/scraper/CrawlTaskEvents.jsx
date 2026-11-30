import React, { useEffect, useRef, useState } from 'react';
import { apiPath } from '../../api/base';
import { apiFetchJson } from '../../api/client';
import RequestDiagnostic from '../RequestDiagnostic';
import { normalizeRequestError } from '../requestDiagnosticUtils';
import { formatControlDateTime } from '../../features/taskControl/shared/controlTime';
import { BoardPayloadError, decodeTaskEvents } from '../../features/taskControl/board/boardDecoders';

export default function CrawlTaskEvents({ taskId, onBack }) {
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const pendingRef = useRef(true);
  useEffect(() => {
    const controller = new AbortController();
    pendingRef.current = true;
    setLoading(true);
    setError(null);
    apiFetchJson(apiPath(`/crawl-jobs/${encodeURIComponent(taskId)}/events?limit=100`), { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setSnapshot(decodeTaskEvents(result)); })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(normalizeRequestError(
          failure instanceof BoardPayloadError
            ? 'Audit events could not be read. The server returned an invalid response. Retry events.'
            : failure,
          'Unable to load audit events.',
        ));
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          pendingRef.current = false;
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [taskId, revision]);

  const refreshEvents = () => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setLoading(true);
    setRevision((value) => value + 1);
  };
  const loadingMessage = snapshot
    ? 'Refreshing audit events. Previously loaded events remain visible.'
    : 'Loading audit events…';

  return <section aria-label="Task audit events">
    <div className="crawl-tasks-detail-header">
      <div><h2>Audit events</h2><p className="crawl-task-id">{taskId}</p></div>
      <button type="button" onClick={onBack}>Back to task details</button>
    </div>
    <p>Recorded activity for this task. Task Details contains the authoritative progress and available actions.</p>
    <button type="button" className="crawl-tasks-refresh" aria-disabled={loading} aria-busy={loading} onClick={refreshEvents}>{loading ? 'Loading events…' : error ? 'Retry events' : 'Refresh events'}</button>
    {loading && <p className="crawl-tasks-list-read-state" role="status" aria-label={loadingMessage}>{loadingMessage}</p>}
    {error && <p role="alert" aria-label="Task audit events read">{snapshot ? 'Refresh failed; previously loaded events remain visible. ' : ''}{error.message}{' '}<RequestDiagnostic key={error.requestId} requestId={error.requestId} /></p>}
    {snapshot && <>
      <p role={loading ? undefined : 'status'}>Showing {snapshot.events.length} of {snapshot.total} recorded events (latest 100).</p>
      {snapshot.events.length === 0 ? <p>No audit events have been recorded for this task.</p> : <ol className="crawl-task-events">
        {snapshot.events.map((event) => <li key={event.id}>
          <strong>{event.event_type.replaceAll('_', ' ')}</strong>
          <p>#{event.sequence_no} · {formatControlDateTime(event.created_at)}{event.emitted_by ? ` · ${event.emitted_by}` : ''}</p>
          <details><summary>Event details</summary><pre>{JSON.stringify(event.payload, null, 2)}</pre></details>
        </li>)}
      </ol>}
    </>}
  </section>;
}
