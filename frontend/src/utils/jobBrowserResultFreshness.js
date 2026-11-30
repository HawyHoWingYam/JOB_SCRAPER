import { getDateEvidencePresentation } from './dateEvidenceDisplay';

export function getJobBrowserResultFreshness(value) {
    const presentation = getDateEvidencePresentation(value);
    if (!presentation) {
        return {
            dateTime: null,
            label: 'Last loaded time unavailable',
        };
    }

    return {
        dateTime: presentation.dateTime,
        label: presentation.absolute,
    };
}
