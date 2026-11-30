import React, { useRef } from 'react';
import { X } from 'lucide-react';
import useModalDialog from '../../hooks/useModalDialog';
import RequestDiagnostic from '../RequestDiagnostic';
import { requestErrorMessage } from '../requestDiagnosticUtils';
import { hasCompanyAIDescription } from './useCompanyEnrichmentRun';
import { getDateEvidencePresentation } from '../../utils/dateEvidenceDisplay';

function CompanyDetailModal({ company, statusLabel, statusClassName, descriptionText, failureMessage,
    listReadError, listReadAnnouncement, isRefreshingList, onRetryList, onClose, onRestoreFocus }) {
    const dialogRef = useRef(null);
    const closeRef = useRef(null);
    useModalDialog(dialogRef, { initialFocusRef: closeRef, onRequestClose: onClose, onRestoreFocus, active: Boolean(company) });
    const handleOverlayClick = (event) => {
        if (event.target.className === 'modal-overlay') {
            onClose();
        }
    };

    if (!company) {
        return null;
    }
    const hasSavedDescription = hasCompanyAIDescription(company);
    const descriptionUpdated = hasSavedDescription
        ? getDateEvidencePresentation(company.ai_description_updated_at) : null;

    return (
        <dialog ref={dialogRef} className="modal-overlay" onClick={handleOverlayClick} aria-modal="true" aria-labelledby="company-detail-title">
            <div className="modal-content company-detail-modal">
                <button ref={closeRef} type="button" className="modal-close" onClick={onClose} aria-label="Close company details">
                    <X size={18} />
                </button>

                <div className="modal-header">
                    <h2 id="company-detail-title">{company.name}</h2>
                    <p className="modal-location">{company.location || 'Location unavailable'}</p>
                </div>

                <div className="company-detail-meta">
                    <div className="modal-section">
                        <h3>Company ID</h3>
                        <p>{company.company_id}</p>
                    </div>
                    <div className="modal-section company-detail-status">
                        <h3>Status</h3>
                        <span className={`company-status-pill ${statusClassName}`}>{statusLabel}</span>
                    </div>
                </div>

                {listReadAnnouncement !== undefined && (
                    <p className="companies-result-scope company-list-read-state" role="status" aria-label="Company list updates" aria-live="polite" aria-atomic="true">
                        {listReadAnnouncement}
                    </p>
                )}
                {(listReadError || isRefreshingList) && (
                    <div className={`company-list-read-notice${isRefreshingList ? '' : ' companies-error'}`} role={isRefreshingList ? listReadAnnouncement === undefined ? 'status' : undefined : 'alert'}>
                        {isRefreshingList ? listReadAnnouncement === undefined && <p>Refreshing Company list. Last loaded details remain available.</p> : <>
                            <p>Could not refresh Company list: {requestErrorMessage(listReadError)}{' '}<RequestDiagnostic key={listReadError.requestId} requestId={listReadError.requestId} /></p>
                            <p>Showing the last loaded Company details.</p>
                        </>}
                        <button className="companies-search-button" type="button" onClick={() => {
                            if (!isRefreshingList) onRetryList();
                        }} aria-disabled={isRefreshingList} aria-busy={isRefreshingList}>
                            {isRefreshingList ? 'Refreshing company list...' : 'Retry company list'}
                        </button>
                    </div>
                )}
                {failureMessage && (
                    <div className="company-detail-failure companies-error" role="alert">
                        <p>Latest description attempt failed: {failureMessage}</p>
                        {company.ai_description?.trim() && <p>Previously saved description is still available.</p>}
                    </div>
                )}
                <div className="modal-section">
                    <h3>AI Description</h3>
                    {hasSavedDescription && (
                        <p className="company-description-updated">
                            {descriptionUpdated ? <>
                                Saved description updated: <time dateTime={descriptionUpdated.dateTime}>{descriptionUpdated.absolute}</time>
                            </> : 'Saved description update time unavailable.'}
                        </p>
                    )}
                    <div className="modal-description">
                        <p>{descriptionText}</p>
                    </div>
                </div>
            </div>
        </dialog>
    );
}

export default CompanyDetailModal;
