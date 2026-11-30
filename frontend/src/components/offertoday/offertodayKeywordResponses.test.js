import { describe, expect, it } from "vitest";
import {
  OfferTodayKeywordPayloadError,
  decodeOfferTodayKeywordCatalog,
  decodeOfferTodayKeywordPreview,
} from "./offertodayKeywordResponses";

const catalogItem = {
  id: "python",
  classification_id: "offertoday:118000",
  classification_label: "Information Technology",
  keyword: "Python",
  normalized_keyword: "python",
  enabled: true,
  notes: "Original note",
  last_new_job_ids: 2,
  last_duplicate_rate: 0.25,
};

const catalog = () => ({
  items: [catalogItem],
  enabled_counts: { "offertoday:118000": 1 },
  catalog_fingerprint: "a".repeat(64),
  catalog_updated_at: "2026-10-11T00:00:00Z",
});

const diff = () => [{
  row: 2,
  action: "add",
  classification_id: "offertoday:118000",
  keyword: "Go",
  normalized_keyword: "go",
  enabled: true,
  notes: "New note",
}];

describe("OfferToday keyword response decoders", () => {
  it("preserve valid full, empty, legacy partial and unknown catalog data", () => {
    for (const payload of [
      catalog(),
      { items: [] },
      { items: [{ ...catalogItem, id: "legacy", notes: undefined }] },
      { ...catalog(), extra: { retained: true } },
    ]) {
      const original = JSON.stringify(payload);
      expect(decodeOfferTodayKeywordCatalog(payload)).toBe(payload);
      expect(JSON.stringify(payload)).toBe(original);
    }
  });

  it("preserves valid previews with optional diagnostic containers and unknown fields", () => {
    const payload = {
      valid: true,
      diff: diff(),
      errors: [],
      warnings: [{ row: 2, code: "CLASSIFICATION_LABEL_STALE", supplied_label: "Old", current_label: "New" }],
      resulting_enabled_counts: { "offertoday:118000": 2 },
      workload_impact: { current_enabled_keyword_count: 1, resulting_enabled_keyword_count: 2, enabled_keyword_delta: 1 },
      confirmation_token: "reviewed-token",
      csv_hash: "reviewed-hash",
      extra: { retained: true },
    };
    const original = JSON.stringify(payload);
    expect(decodeOfferTodayKeywordPreview(payload)).toBe(payload);
    expect(JSON.stringify(payload)).toBe(original);
  });

  it("preserves invalid legacy reviews, row-zero diagnostics, no-op reviews and signed workload deltas", () => {
    for (const payload of [
      { valid: false, errors: [{ row: 0, code: "CSV_PARSE_INVALID", message: "Invalid CSV" }] },
      { valid: true, diff: [] },
      { valid: true, diff: [{ ...diff()[0], action: "unchanged" }] },
      { valid: false, diff: diff(), workload_impact: {
        current_enabled_keyword_count: 3, resulting_enabled_keyword_count: 1,
        enabled_keyword_delta: -2, by_classification: { future: { preserved: true } },
      } },
    ]) expect(decodeOfferTodayKeywordPreview(payload)).toBe(payload);
  });

  it.each([
    [null, "$"],
    [{}, "$.items"],
    [{ items: {} }, "$.items"],
    [{ items: [null] }, "$.items[0]"],
    [{ items: [catalogItem, { ...catalogItem, id: "python" }] }, "$.items[1].id"],
    [{ items: [{ ...catalogItem, enabled: "false" }] }, "$.items[0].enabled"],
    [{ items: [{ ...catalogItem, last_new_job_ids: -1 }] }, "$.items[0].last_new_job_ids"],
    [{ items: [catalogItem], enabled_counts: [] }, "$.enabled_counts"],
    [{ items: [{ ...catalogItem, notes: {} }] }, "$.items[0].notes"],
    [{ items: [{ ...catalogItem, last_duplicate_rate: "0.25" }] }, "$.items[0].last_duplicate_rate"],
  ])("reject malformed catalog at %s", (payload, path) => {
    const original = JSON.stringify(payload);
    let error;
    try {
      decodeOfferTodayKeywordCatalog(payload);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(OfferTodayKeywordPayloadError);
    expect(error.kind).toBe("catalog");
    expect(error.path).toBe(path);
    expect(JSON.stringify(payload)).toBe(original);
  });

  it.each([
    [null, "$"],
    [{}, "$.valid"],
    [{ valid: true }, "$.diff"],
    [{ valid: true, diff: {} }, "$.diff"],
    [{ valid: true, diff: [null] }, "$.diff[0]"],
    [{ valid: true, diff: [{ ...diff()[0], row: "2" }] }, "$.diff[0].row"],
    [{ valid: true, diff: [{ ...diff()[0], enabled: 1 }] }, "$.diff[0].enabled"],
    [{ valid: true, diff: [{ ...diff()[0], action: "delete" }] }, "$.diff[0].action"],
    [{ valid: true, diff: [diff()[0], { ...diff()[0], row: 3 }] }, "$.diff[1].normalized_keyword"],
    [{ valid: true, diff: diff() }, "$.confirmation_token"],
    [{ valid: true, diff: diff(), confirmation_token: "token" }, "$.csv_hash"],
    [{ valid: true, diff: diff(), confirmation_token: "token", csv_hash: "hash" }, "$.resulting_enabled_counts"],
    [{ valid: false, errors: {} }, "$.errors"],
    [{ valid: false, warnings: [null] }, "$.warnings[0]"],
    [{ valid: false, warnings: [{ code: {} }] }, "$.warnings[0].code"],
    [{ valid: false, warnings: [{}] }, "$.warnings[0]"],
    [{ valid: false, warnings: [{ code: "CLASSIFICATION_LABEL_STALE", supplied_label: "Old" }] }, "$.warnings[0].current_label"],
    [{ valid: false, resulting_enabled_counts: [] }, "$.resulting_enabled_counts"],
    [{ valid: false, resulting_enabled_counts: { "offertoday:118000": "2" } }, "$.resulting_enabled_counts.offertoday:118000"],
    [{ valid: false, workload_impact: [] }, "$.workload_impact"],
    [{ valid: false, workload_impact: {} }, "$.workload_impact.current_enabled_keyword_count"],
    [{ valid: false, workload_impact: { current_enabled_keyword_count: 1, resulting_enabled_keyword_count: 2, enabled_keyword_delta: 0.5 } }, "$.workload_impact.enabled_keyword_delta"],
  ])("reject malformed preview at %s", (payload, path) => {
    const original = JSON.stringify(payload);
    let error;
    try {
      decodeOfferTodayKeywordPreview(payload);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(OfferTodayKeywordPayloadError);
    expect(error.kind).toBe("preview");
    expect(error.path).toBe(path);
    expect(JSON.stringify(payload)).toBe(original);
  });
});
