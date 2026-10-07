import React, { useRef } from 'react';
import { X } from 'lucide-react';
import useModalDialog from '../../hooks/useModalDialog';

function CompanyDetailModal({ company, statusLabel, statusClassName, descriptionText, failureMessage,
    listReadError, isRefreshingList, onRetryList, onClose, onRestoreFocus }) {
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

                {isRefreshingList && <p className="company-list-read-notice" role="status">Refreshing Company list. Last loaded details remain available.</p>}
                {listReadError && (
                    <div className="company-list-read-notice companies-error" role="alert">
                        <p>Could not refresh Company list: {listReadError}</p>
                        <p>Showing the last loaded Company details.</p>
                        <button className="companies-search-button" type="button" onClick={onRetryList} disabled={isRefreshingList}>Retry company list</button>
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
                    <div className="modal-description">
                        <p>{descriptionText}</p>
                    </div>
                </div>
            </div>
        </dialog>
    );
}

export default CompanyDetailModal;
