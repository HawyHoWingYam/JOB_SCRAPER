import { getDateEvidencePresentation } from '../utils/dateEvidenceDisplay';

export default function ExpiryDate({ expiryDate, isExpired }) {
  const presentation = getDateEvidencePresentation(expiryDate);
  if (!presentation) {
    const supplied = typeof expiryDate === 'string' ? expiryDate.trim().length > 0 : expiryDate != null;
    if (!supplied && isExpired !== true) return null;
    const label = supplied
      ? `${isExpired === true ? 'Expired · ' : ''}Application deadline unavailable`
      : 'Posting marked expired';
    return <p className="modal-meta-item"><span>{label}</span></p>;
  }
  const prefix = isExpired === true ? 'Expired on'
    : isExpired === false ? 'Application closes' : 'Application deadline';
  const label = `${prefix} ${presentation.absolute}`;
  return (
    <p className="modal-meta-item">
      <time dateTime={presentation.dateTime} aria-label={label} title={label}>{label}</time>
    </p>
  );
}
