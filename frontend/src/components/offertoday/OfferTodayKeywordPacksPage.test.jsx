import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OfferTodayKeywordPacksPage from "./OfferTodayKeywordPacksPage";
import * as api from "../../api/offertodayKeywordPacks";

vi.mock("../../api/offertodayKeywordPacks", () => ({
  fetchOfferTodayKeywordPacks: vi.fn(),
  previewOfferTodayKeywordPacksCsv: vi.fn(),
  confirmOfferTodayKeywordPacksCsv: vi.fn(),
  downloadOfferTodayKeywordPacksCsv: vi.fn(),
}));

const proposed = (action, keyword, row, notes = "") => ({
  row,
  action,
  keyword,
  normalized_keyword: keyword.toLowerCase(),
  classification_id: "offertoday:118000",
  enabled: action !== "disable",
  notes,
});
const preview = (diff) => ({
  valid: true,
  diff,
  errors: [],
  warnings: [],
  confirmation_token: "reviewed-token",
  csv_hash: "reviewed-hash",
  resulting_enabled_counts: { "offertoday:118000": 4 },
  workload_impact: {
    current_enabled_keyword_count: 4,
    resulting_enabled_keyword_count: 4,
    enabled_keyword_delta: 0,
  },
});

async function upload(payload) {
  api.previewOfferTodayKeywordPacksCsv.mockResolvedValueOnce(payload);
  const file = new File(["actual-file-text"], "keywords.csv", {
    type: "text/csv",
  });
  Object.defineProperty(file, "text", {
    value: async () => "actual-file-text",
  });
  fireEvent.change(screen.getByLabelText("Upload CSV to preview"), {
    target: { files: [file] },
  });
  return screen.findByRole("region", { name: "CSV preview" });
}

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchOfferTodayKeywordPacks.mockResolvedValue({
    items: [
      {
        id: "python",
        classification_label: "Information Technology",
        classification_id: "offertoday:118000",
        keyword: "Python",
        enabled: true,
        notes: "old",
      },
    ],
  });
  api.confirmOfferTodayKeywordPacksCsv.mockResolvedValue({
    added: 1,
    updated: 1,
    disabled: 1,
    csv_hash: "reviewed-hash",
    resulting_enabled_counts: { "offertoday:118000": 4 },
  });
});

describe("OfferToday server-reviewed CSV proposals", () => {
  it("shows every proposed authored value and counts only actual changes before explicit confirmation", async () => {
    render(<OfferTodayKeywordPacksPage />);
    await screen.findByRole("cell", { name: "Python", exact: true });
    const diff = [
      proposed("disable", "PYTHON", 2, "Disable this row"),
      proposed("update", "SQL", 3, "Updated, multi-line\n完整备注"),
      proposed("add", "Go", 4, "Added note"),
      proposed("unchanged", "Java", 5, "Kept note"),
    ];
    const region = await upload(preview(diff));
    expect(region).toHaveTextContent("3 changes will be applied");
    for (const text of [
      "Row 2 · Disable",
      "PYTHON",
      "Disable this row",
      "Row 3 · Update",
      "Updated, multi-line",
      "完整备注",
      "Row 4 · Add",
      "Go",
      "Added note",
    ])
      expect(region).toHaveTextContent(text);
    expect(region).toHaveTextContent("1 unchanged row");
    expect(region).toHaveTextContent("Enabled keywords: 4 → 4 (change: 0)");
    expect(region).toHaveTextContent("Omitted keywords stay unchanged");
    expect(api.confirmOfferTodayKeywordPacksCsv).not.toHaveBeenCalled();
    fireEvent.click(
      within(region).getByRole("button", { name: "Confirm and apply" }),
    );
    await screen.findByText("Keyword changes applied successfully.");
    expect(api.confirmOfferTodayKeywordPacksCsv).toHaveBeenCalledTimes(1);
    expect(api.confirmOfferTodayKeywordPacksCsv).toHaveBeenCalledWith(
      expect.objectContaining({
        confirmation_token: "reviewed-token",
        csv_hash: "reviewed-hash",
        diff,
      }),
    );
    expect(api.fetchOfferTodayKeywordPacks).toHaveBeenCalledTimes(2);
  });

  it("makes an unchanged round trip explicit and sends no confirmation", async () => {
    render(<OfferTodayKeywordPacksPage />);
    const region = await upload(preview([proposed("unchanged", "Python", 2)]));
    expect(region).toHaveTextContent("No catalog changes");
    const button = within(region).getByRole("button", {
      name: "Confirm and apply",
    });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(api.confirmOfferTodayKeywordPacksCsv).not.toHaveBeenCalled();
  });

  it("invalidates a server-rejected stale token while retaining proposals and requiring another upload", async () => {
    api.confirmOfferTodayKeywordPacksCsv.mockRejectedValueOnce(
      Object.assign(new Error("Review is stale"), {
        code: "KEYWORD_CSV_REVIEW_STALE",
        status: 409,
      }),
    );
    render(<OfferTodayKeywordPacksPage />);
    const region = await upload(
      preview([proposed("add", "Go", 2, "Retain proposed note")]),
    );
    fireEvent.click(
      within(region).getByRole("button", { name: "Confirm and apply" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Upload the CSV again",
    );
    await waitFor(() =>
      expect(
        within(region).getByRole("button", { name: "Confirm and apply" }),
      ).toBeDisabled(),
    );
    expect(region).toHaveTextContent("Retain proposed note");
    expect(
      screen.queryByText("Keyword changes applied successfully."),
    ).not.toBeInTheDocument();
    await upload(preview([proposed("add", "Go", 2)]));
    expect(
      screen.getByRole("button", { name: "Confirm and apply" }),
    ).toBeEnabled();
    expect(api.confirmOfferTodayKeywordPacksCsv).toHaveBeenCalledTimes(1);
  });

  it("explains stale classification labels with the row and current label", async () => {
    render(<OfferTodayKeywordPacksPage />);
    const payload = preview([proposed("add", "Go", 2)]);
    payload.warnings = [
      {
        row: 2,
        code: "CLASSIFICATION_LABEL_STALE",
        supplied_label: "Old label",
        current_label: "Information Technology",
      },
    ];
    const region = await upload(payload);
    expect(region).toHaveTextContent("Row 2");
    expect(region).toHaveTextContent("Old label");
    expect(region).toHaveTextContent("Information Technology");
    expect(region).not.toHaveTextContent("CLASSIFICATION_LABEL_STALE");
  });

  it("keeps invalid row feedback and catalog inspection available without a command", async () => {
    render(<OfferTodayKeywordPacksPage />);
    await screen.findByRole("cell", { name: "Python", exact: true });
    const region = await upload({
      valid: false,
      errors: [
        {
          row: 3,
          code: "KEYWORD_DUPLICATE",
          message: "Keyword duplicates another row",
        },
      ],
      diff: [],
      resulting_enabled_counts: {},
    });
    expect(region).toHaveTextContent("Row 3: Keyword duplicates another row");
    expect(
      within(region).getByRole("button", { name: "Confirm and apply" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("region", { name: "Keyword catalog" }),
    ).toHaveAttribute("tabindex", "0");
    expect(api.confirmOfferTodayKeywordPacksCsv).not.toHaveBeenCalled();
  });
});
