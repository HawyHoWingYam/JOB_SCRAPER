import { useEffect, useRef, useState } from 'react';
import { normalizeRequestError } from './requestDiagnosticUtils';

const KNOWN_REJECTIONS = new Set([400, 404, 409, 422]);
const storageWarning = 'This tab could not save the command review. Keep it open until you have checked current runs.';

function restoreReview(storageKey) {
  let saved;
  try { saved = window.sessionStorage.getItem(storageKey); } catch { return null; }
  if (!saved) return null;
  try {
    const value = JSON.parse(saved);
    if (value?.version !== 1 || !['create', 'retry', 'stop'].includes(value.kind)
      || (value.sourceRunId != null && typeof value.sourceRunId !== 'string')
      || (value.returnedRunId != null && typeof value.returnedRunId !== 'string')) throw new Error('Invalid command context');
    return { version: 1, kind: value.kind, sourceRunId: value.sourceRunId ?? null,
      returnedRunId: value.returnedRunId ?? null,
      submittedAt: typeof value.submittedAt === 'string' ? value.submittedAt : null,
      error: typeof value.error?.message === 'string' && value.error.message.trim()
        ? normalizeRequestError(value.error)
        : { message: 'The previous command response was not confirmed. Check current runs before another command.', requestId: null } };
  } catch {
    return { version: 1, kind: 'unknown', sourceRunId: null, returnedRunId: null,
      error: { message: 'The previous command context could not be read. Check current runs before another command.', requestId: null } };
  }
}

export default function useRunCommandRecovery({ storageKey, sendCommand, reviewCommand, onAccepted, onRejected }) {
  const [uncertainty, setUncertainty] = useState(() => restoreReview(storageKey));
  const [pending, setPending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [reviewed, setReviewed] = useState(null);
  const [reviewError, setReviewError] = useState(null);
  const [persistenceWarning, setPersistenceWarning] = useState(null);
  const unresolved = useRef(uncertainty);
  const operation = useRef(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; operation.current?.abort(); operation.current = null; };
  }, []);

  function persist(value) {
    try {
      if (value) window.sessionStorage.setItem(storageKey, JSON.stringify(value));
      else window.sessionStorage.removeItem(storageKey);
      if (!value) setPersistenceWarning(null);
    } catch { setPersistenceWarning(storageWarning); }
  }
  async function command(kind, sourceRunId = null, body = null) {
    if (operation.current || unresolved.current) return false;
    const controller = new AbortController(); operation.current = controller;
    const current = () => mounted.current && !controller.signal.aborted && operation.current === controller;
    const descriptor = { version: 1, kind, sourceRunId, returnedRunId: null, submittedAt: new Date().toISOString() };
    setPersistenceWarning(null);
    persist(descriptor);
    setPending(true); setReviewError(null); setReviewed(null);
    try {
      const receipt = await sendCommand({ kind, sourceRunId, body, signal: controller.signal });
      if (!current()) return false;
      persist(null);
      await onAccepted(kind, receipt, sourceRunId);
      return true;
    } catch (error) {
      if (!current()) return;
      if (KNOWN_REJECTIONS.has(error.status)) {
        persist(null); onRejected(error, kind);
      } else {
        const record = { ...descriptor, returnedRunId: error.returnedRunId ?? null, error: normalizeRequestError(error) };
        unresolved.current = record; setUncertainty(record); persist(record);
      }
      return false;
    } finally {
      if (current()) { operation.current = null; setPending(false); }
    }
  }

  async function check() {
    if (operation.current || !unresolved.current) return;
    const controller = new AbortController(); operation.current = controller;
    const current = () => mounted.current && !controller.signal.aborted && operation.current === controller;
    const record = unresolved.current;
    setChecking(true); setReviewError(null);
    try {
      const result = await reviewCommand(record, controller.signal);
      if (!current()) return;
      setReviewed(result);
    } catch (error) {
      if (current()) { setReviewed(null); setReviewError(normalizeRequestError(error)); }
    } finally {
      if (current()) { operation.current = null; setChecking(false); }
    }
  }

  function acknowledge() {
    if (operation.current || !reviewed || reviewError) return false;
    unresolved.current = null; setUncertainty(null); setReviewed(null); setReviewError(null);
    setPersistenceWarning(null); persist(null);
    return true;
  }
  return { command, check, acknowledge, uncertainty, pending, checking, reviewed, reviewError,
    persistenceWarning, busy: pending || checking || Boolean(uncertainty),
    isBlocked: () => Boolean(operation.current || unresolved.current) };
}
