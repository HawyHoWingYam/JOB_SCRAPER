import React, { useRef } from 'react';
import useModalDialog from '../../../hooks/useModalDialog';
import RequestDiagnostic from '../../../components/RequestDiagnostic';
import './ConfirmActionDialog.css';

export default function ConfirmActionDialog({ title, summary, confirmLabel, pendingLabel = 'Working…', pending, error, onCancel, onConfirm, restoreFocusRef, onRestoreFocus }) {
  const dialogRef = useRef(null);
  const cancelRef = useRef(null);
  useModalDialog(dialogRef, {
    initialFocusRef: cancelRef,
    onRequestClose: () => { if (!pending) onCancel(); },
    onRestoreFocus: () => {
      const target = restoreFocusRef?.current;
      if (target?.isConnected && !target.matches(':disabled')) target.focus();
      else onRestoreFocus?.();
    },
  });

  return (
    <dialog ref={dialogRef} className="control-dialog-overlay" aria-modal="true" aria-labelledby="control-dialog-title" aria-describedby="control-dialog-summary">
      <section className="control-dialog">
        <h2 id="control-dialog-title">{title}</h2>
        <p id="control-dialog-summary">{summary}</p>
        {error && <div role="alert" aria-label="Confirmation request" className="control-error"><p>{error.message}</p><RequestDiagnostic key={error.requestId} requestId={error.requestId} /></div>}
        <div className="control-dialog-actions">
          <button ref={cancelRef} type="button" disabled={pending} onClick={onCancel}>Cancel</button>
          <button type="button" className="control-danger" disabled={pending} onClick={onConfirm}>{pending ? pendingLabel : confirmLabel}</button>
        </div>
      </section>
    </dialog>
  );
}
