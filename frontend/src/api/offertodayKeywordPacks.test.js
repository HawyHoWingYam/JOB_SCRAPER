import { afterEach, describe, expect, it, vi } from "vitest";
import {
  confirmOfferTodayKeywordPacksCsv,
  downloadOfferTodayKeywordPacksCsv,
} from "./offertodayKeywordPacks";

const { logged } = vi.hoisted(() => ({ logged: vi.fn() }));
vi.mock("../monitoring", () => ({
  createMonitoringId: () => "keyword-request",
  logError: logged,
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("keyword CSV transport and acknowledgement", () => {
  it.each(["headers", "blob", "error body"])(
    "bounds the actual keyword %s acquisition with a complete-body deadline",
    async (phase) => {
      vi.useFakeTimers();
      const fetcher = vi.fn((_url, init) => {
        const pending = () =>
          new Promise((_resolve, reject) =>
            init?.signal?.addEventListener("abort", () =>
              reject(new DOMException("Cancelled response", "AbortError")),
            ),
          );
        return phase === "headers"
          ? pending()
          : Promise.resolve(
              phase === "blob"
                ? { ok: true, blob: pending }
                : { ok: false, status: 503, json: pending },
            );
      });
      vi.stubGlobal("fetch", fetcher);
      let settled = false;
      const result = downloadOfferTodayKeywordPacksCsv()
        .catch((error) => error)
        .finally(() => {
          settled = true;
        });
      await vi.advanceTimersByTimeAsync(60000);
      expect(settled).toBe(true);
      expect(await result).toMatchObject({ code: "REQUEST_TIMEOUT" });
      expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true);
      expect(fetcher).toHaveBeenCalledTimes(1);
    },
  );

  it("returns actual CSV bytes with a monitored GET and respects caller cancellation", async () => {
    const csv = new Blob(["keyword\n完整数据"]);
    const fetcher = vi.fn(async () => ({ ok: true, blob: async () => csv }));
    vi.stubGlobal("fetch", fetcher);
    expect(await downloadOfferTodayKeywordPacksCsv()).toBe(csv);
    expect(fetcher.mock.calls[0][0]).toBe("/api/offertoday-keyword-packs/csv");
    expect(fetcher.mock.calls[0][1]?.headers.get("X-Request-ID")).toBe(
      "keyword-request",
    );
    const owner = new AbortController();
    fetcher.mockImplementation((_url, init) =>
      Promise.resolve({
        ok: true,
        blob: () =>
          new Promise((_resolve, reject) =>
            init?.signal?.addEventListener("abort", () =>
              reject(new DOMException("Cancelled", "AbortError")),
            ),
          ),
      }),
    );
    let settled = false;
    const result = downloadOfferTodayKeywordPacksCsv({ signal: owner.signal })
      .catch((error) => error)
      .finally(() => {
        settled = true;
      });
    await Promise.resolve();
    await Promise.resolve();
    owner.abort();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(true);
    expect(await result).toMatchObject({ name: "AbortError" });
    expect(logged).not.toHaveBeenCalled();
  });

  it("preserves structured download reasons without hiding them behind a generic CSV error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 503,
        headers: new Headers({ "X-Request-ID": "server-keyword" }),
        json: async () => ({
          detail: {
            code: "CATALOG_UNAVAILABLE",
            message: "Keyword catalog unavailable",
          },
        }),
      })),
    );
    await expect(downloadOfferTodayKeywordPacksCsv()).rejects.toMatchObject({
      message: "Keyword catalog unavailable",
      code: "CATALOG_UNAVAILABLE",
      status: 503,
      requestId: "server-keyword",
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  const preview = {
    confirmation_token: "reviewed-token",
    csv_hash: "reviewed-hash",
    resulting_enabled_counts: { "offertoday:118000": 2 },
  };
  const receipt = {
    added: 1,
    updated: 0,
    disabled: 0,
    csv_hash: "reviewed-hash",
    resulting_enabled_counts: { "offertoday:118000": 2 },
  };
  it.each([
    null,
    {},
    { ...receipt, csv_hash: "other-hash" },
    { ...receipt, added: -1 },
    { ...receipt, resulting_enabled_counts: { "offertoday:118000": 1 } },
  ])(
    "rejects unverifiable confirmation receipt %j without reporting applied",
    async (payload) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({ ok: true, json: async () => payload })),
      );
      await expect(
        confirmOfferTodayKeywordPacksCsv(preview),
      ).rejects.toMatchObject({ code: "KEYWORD_CONFIRMATION_UNVERIFIED" });
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );

  it("accepts the complete matching receipt and sends only the reviewed token/hash once", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => receipt })),
    );
    expect(await confirmOfferTodayKeywordPacksCsv(preview)).toEqual(receipt);
    const [path, init] = fetch.mock.calls[0];
    expect(path).toBe("/api/offertoday-keyword-packs/csv/confirm");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({
      confirmation_token: preview.confirmation_token,
      csv_hash: preview.csv_hash,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
