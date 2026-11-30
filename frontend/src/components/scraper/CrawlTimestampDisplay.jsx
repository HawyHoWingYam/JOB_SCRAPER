import React from "react";
import { getCrawlTimestampPresentation } from "./crawlTimestamp";

export default function CrawlTimestampDisplay({ value, fallback = "Time unavailable" }) {
  const presentation = getCrawlTimestampPresentation(value, fallback);
  if (!presentation.dateTime) {
    return <span>{presentation.label}</span>;
  }
  return (
    <time dateTime={presentation.dateTime} title={presentation.label}>
      {presentation.label}
    </time>
  );
}
