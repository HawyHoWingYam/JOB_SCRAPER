import { getDateEvidencePresentation } from '../../utils/dateEvidenceDisplay';

export function getOfferTodayTimestampPresentation(value, fallback) {
    const presentation = getDateEvidencePresentation(value);
    if (!presentation) return { dateTime: null, label: fallback };
    return { dateTime: presentation.dateTime, label: presentation.absolute };
}
