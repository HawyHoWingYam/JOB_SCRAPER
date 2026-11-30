import { apiPath } from "./base";
import { apiFetchBlob, apiFetchJson, ApiRequestError } from "./client";

const ROOT = "/offertoday-keyword-packs";

export function fetchOfferTodayKeywordPacks(options) {
  return apiFetchJson(apiPath(ROOT), options);
}

export function downloadOfferTodayKeywordPacksCsv(options) {
  return apiFetchBlob(apiPath(`${ROOT}/csv`), { timeoutMs: 60000, ...options });
}

export function previewOfferTodayKeywordPacksCsv(csvContent, options) {
  return apiFetchJson(apiPath(`${ROOT}/csv/preview`), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ csv_content: csvContent }),
    ...options,
  });
}

export async function confirmOfferTodayKeywordPacksCsv(preview, options) {
  const receipt = await apiFetchJson(apiPath(`${ROOT}/csv/confirm`), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      confirmation_token: preview.confirmation_token,
      csv_hash: preview.csv_hash,
    }),
    ...options,
    retryTransient: false,
  });
  const counts = receipt?.resulting_enabled_counts;
  const expected = preview.resulting_enabled_counts;
  const completeCounts = ["added", "updated", "disabled"].every(
    (key) => Number.isSafeInteger(receipt?.[key]) && receipt[key] >= 0,
  );
  const matchingEnabledCounts =
    counts &&
    typeof counts === "object" &&
    expected &&
    !Array.isArray(counts) &&
    Object.keys(counts).length === Object.keys(expected).length &&
    Object.entries(expected).every(
      ([key, value]) =>
        Number.isSafeInteger(counts[key]) &&
        counts[key] >= 0 &&
        counts[key] === value,
    );
  if (
    receipt?.csv_hash !== preview.csv_hash ||
    !completeCounts ||
    !matchingEnabledCounts
  ) {
    throw new ApiRequestError(
      "The CSV confirmation response could not be verified.",
      { code: "KEYWORD_CONFIRMATION_UNVERIFIED" },
    );
  }
  return receipt;
}
