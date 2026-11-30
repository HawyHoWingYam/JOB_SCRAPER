import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  getManualActionHelperHealth,
  getManualActionReuseStatus,
  openManualActionBrowser,
  resumeCrawlJob,
} from "./crawlTaskActions";

vi.mock("../../monitoring", () => ({
  createMonitoringId: () => "helper-request",
  logError: vi.fn(),
}));

const helperUrl = "http://127.0.0.1:47652";
let fetchMock;
beforeEach(() => {
  vi.useFakeTimers();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function pendingBody() {
  fetchMock.mockImplementation(async (_url, { signal }) => ({
    ok: true,
    json: () =>
      new Promise((_resolve, reject) => {
        const abort = () =>
          reject(new DOMException("Cancelled body", "AbortError"));
        if (signal.aborted) abort();
        else signal.addEventListener("abort", abort, { once: true });
      }),
  }));
}

it.each(["health", "reuse"])(
  "forwards caller cancellation through the actual %s body read",
  async (stream) => {
    pendingBody();
    const caller = new AbortController();
    const request =
      stream === "health"
        ? getManualActionHelperHealth({ helperUrl, signal: caller.signal })
        : getManualActionReuseStatus("task-a", helperUrl, {
            signal: caller.signal,
          });
    const rejected = expect(request).rejects.toMatchObject({
      name: "AbortError",
    });
    await vi.advanceTimersByTimeAsync(0);
    caller.abort();
    await rejected;
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  },
);

it("keeps the 2500ms complete-body health deadline and offline feedback", async () => {
  pendingBody();
  const request = getManualActionHelperHealth({ helperUrl });
  await vi.advanceTimersByTimeAsync(2499);
  expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  await expect(request).resolves.toMatchObject({
    available: false,
    reason: "helper_unreachable",
    error: "Request timed out after 2500 ms",
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});

it("keeps the 15000ms reuse POST deadline without automatic replay", async () => {
  pendingBody();
  const request = getManualActionReuseStatus("task-a", helperUrl);
  const rejected = expect(request).rejects.toThrow(
    "Request timed out after 15000 ms",
  );
  await vi.advanceTimersByTimeAsync(14999);
  expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  await rejected;
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});

it("preserves explicit health URL and reuse Task POST body", async () => {
  fetchMock.mockResolvedValue({
    ok: true,
    json: async () => ({ status: "ok", available: true }),
  });
  await expect(
    getManualActionHelperHealth({
      helperUrl,
      healthUrl: `${helperUrl}/custom-health`,
    }),
  ).resolves.toMatchObject({ available: true });
  await expect(
    getManualActionReuseStatus("task-a", helperUrl),
  ).resolves.toMatchObject({ available: true });
  expect(fetchMock.mock.calls[0][0]).toBe(`${helperUrl}/custom-health`);
  const [url, options] = fetchMock.mock.calls[1];
  expect(url).toBe(`${helperUrl}/manual-actions/reuse-status`);
  expect(options.method).toBe("POST");
  expect(JSON.parse(options.body)).toEqual({ crawl_job_id: "task-a" });
  expect(options.headers.get("X-Request-ID")).toBe("helper-request");
});

it.each(["reuse", "open", "resume"])(
  "does not retry a rejected explicit %s POST",
  async (action) => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({ detail: "Boundary unavailable" }),
    });
    const request =
      action === "reuse"
        ? getManualActionReuseStatus("task-a", helperUrl)
        : action === "open"
          ? openManualActionBrowser("task-a", helperUrl)
          : resumeCrawlJob("task-a", "fresh_profile");
    await expect(request).rejects.toThrow("Boundary unavailable");
    await vi.advanceTimersByTimeAsync(16000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(options.method).toBe("POST");
    expect(JSON.parse(options.body)).toEqual(
      action === "resume"
        ? { strategy: "fresh_profile" }
        : { crawl_job_id: "task-a" },
    );
    expect(url).toContain(
      action === "resume"
        ? "/crawl-jobs/task-a/resume"
        : `/manual-actions/${action === "open" ? "open-browser" : "reuse-status"}`,
    );
  },
);
