import { getDateEvidencePresentation } from "../../utils/dateEvidenceDisplay";

export function getCrawlTimestampPresentation(value, fallback = "Time unavailable") {
  const presentation = getDateEvidencePresentation(value);
  if (!presentation) {
    return { dateTime: null, label: fallback };
  }
  return {
    dateTime: presentation.dateTime,
    label: presentation.absolute,
  };
}
