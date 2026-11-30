import { getPostedDatePresentation } from '../utils/postedDateDisplay';

export default function PostedDate({ postedDate, compact = false }) {
  const presentation = getPostedDatePresentation(postedDate);
  if (!presentation) return <span>Posted date unavailable</span>;
  const absoluteLabel = `Posted ${presentation.absolute}`;
  const accessibleLabel = !compact && presentation.relative
    ? `${presentation.relative}; ${absoluteLabel}` : absoluteLabel;
  const visibleLabel = compact ? `Posted ${presentation.dateLabel}`
    : presentation.relative ? `${presentation.relative} · ${presentation.absolute}` : absoluteLabel;
  return (
    <time dateTime={presentation.dateTime} aria-label={accessibleLabel} title={absoluteLabel}>
      {visibleLabel}
    </time>
  );
}
