import React from 'react';
function CompanySummaryCard({ company, status, statusLabel, onClick }) {
    return (
        <button
            type="button"
            className="company-card glass-panel"
            onClick={onClick}
            aria-label={`Open details for ${company.name}`}
        >
            <div className="company-card-header">
                <div>
                    <h3>{company.name}</h3>
                    <p className="company-card-industry">
                        <span className="company-card-field-label">Industry:</span>{' '}
                        {company.industry || 'Industry unavailable'}
                    </p>
                    <p className="company-card-location">
                        <span className="company-card-field-label">Location:</span>{' '}
                        {company.location || 'Location unavailable'}
                    </p>
                </div>
                <span className={`company-status-pill ${status}`}>{statusLabel}</span>
            </div>
        </button>
    );
}

export default CompanySummaryCard;
