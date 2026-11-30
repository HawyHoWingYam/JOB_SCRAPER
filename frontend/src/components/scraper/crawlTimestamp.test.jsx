/** @vitest-environment jsdom */

import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import CrawlTimestamp from "./CrawlTimestampDisplay";
import { getCrawlTimestampPresentation } from "./crawlTimestamp";

describe("Crawl timestamp presentation", () => {
  it.each([
    ["2026-07-15T12:00:00Z", "HKT"],
    ["2026-07-15T12:00:00", "timezone not supplied"],
    ["2026-07-15", "15 Jul 2026"],
  ])("keeps shared date evidence for %s", (value, expected) => {
    const presentation = getCrawlTimestampPresentation(value);
    expect(presentation.dateTime).toBe(value);
    expect(presentation.label).toContain(expected);
  });

  it("renders valid evidence as a semantic time element", () => {
    render(<CrawlTimestamp value="2026-07-15T12:00:00Z" />);
    const time = screen.getByText(/HKT/);
    expect(time).toHaveAttribute("dateTime", "2026-07-15T12:00:00Z");
  });

  it.each([undefined, "later", "2026-02-30T12:00:00Z"])(
    "uses a neutral fallback for invalid value %j",
    (value) => {
      expect(getCrawlTimestampPresentation(value, "time unavailable")).toEqual({
        dateTime: null,
        label: "time unavailable",
      });
    },
  );
});
