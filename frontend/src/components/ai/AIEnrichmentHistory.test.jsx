import {
  render,
  screen,
  waitFor,
  cleanup,
  act,
  fireEvent,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { apiFetchJson } from "../../api/client";
import AIEnrichmentHistory from "./AIEnrichmentHistory";

vi.mock("../../api/client", () => ({ apiFetchJson: vi.fn() }));
const failed = {
  id: "older-run",
  status: "completed_with_failures",
  total_items: 3,
  failed_items: 2,
  completed_items: 1,
  cancelled_items: 0,
  excluded_items: 0,
  created_at: "2026-09-23T08:00:00Z",
};
const props = {
  revision: 0,
  busy: false,
  hasActiveRun: false,
  onRetry: vi.fn(),
  onResume: vi.fn(),
  onStop: vi.fn(),
};
function mockRead(implementation) {
  apiFetchJson.mockImplementation(async (...args) => {
    const result = await implementation(...args);
    if (!args[0].includes("/items") || !Array.isArray(result?.items)
      || result.total !== undefined) return result;
    const page = Number(new URL(args[0], "http://test").searchParams.get("page"));
    return { ...result, page, page_size: 50, total: result.items.length,
      total_pages: Math.ceil(result.items.length / 50),
      items: result.items.slice((page - 1) * 50, page * 50) };
  });
}
beforeEach(() => {
  window.history.replaceState(null, "", "#ai?run=older-run");
  mockRead(async (url) => {
    if (url.includes("?limit=")) return { runs: [failed] };
    if (url.includes("/items"))
      return {
        items: [
          {
            id: "item-1",
            run_id: failed.id,
            job_id: "job-1",
            status: "failed",
            attempt_count: 2,
            error_message: "Provider timed out",
          },
        ],
      };
    return failed;
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.useRealTimers();
  window.history.replaceState(null, "", "#ai");
});

it("inspects an exact older run and retries only its failures", async () => {
  render(<AIEnrichmentHistory {...props} />);
  expect(await screen.findByText("Provider timed out")).toBeInTheDocument();
  expect(screen.getByText("failed · 2 attempts")).toBeInTheDocument();
  expect(
    screen.getByRole("heading", { name: "Run details: older-run" }),
  ).toHaveFocus();
  await userEvent.click(
    screen.getByRole("button", { name: "Retry this run’s failed jobs (2)" }),
  );
  expect(props.onRetry).toHaveBeenCalledWith(failed);
});

it("uses membership-free metadata on initial reads, refresh and scoped GET recovery", async () => {
  let failRun = false;
  mockRead(async url => {
    if (url.includes("?limit=")) return { runs: [failed] };
    if (url.includes("/items")) return { items: [] };
    if (failRun) throw new Error("Details unavailable");
    return failed;
  });
  render(<AIEnrichmentHistory {...props} />);
  const command = await screen.findByRole("button", { name: "Retry this run’s failed jobs (2)" });
  await waitFor(() => expect(command).toBeEnabled());
  expect(failed).not.toHaveProperty("job_ids");
  const metadataUrls = () => apiFetchJson.mock.calls.map(([url]) => url).filter(url => !url.includes("/items"));
  expect(metadataUrls()).toEqual([
    "/api/ai/runs?limit=20&include_job_ids=false&include_excluded_job_ids=false",
    "/api/ai/runs/older-run?include_job_ids=false&include_excluded_job_ids=false",
  ]);
  failRun = true;
  await userEvent.click(screen.getByRole("button", { name: "Refresh history", exact: true }));
  const retry = await screen.findByRole("button", { name: "Retry run details" });
  expect(command).toBeDisabled();
  const historyReads = metadataUrls().filter(url => url.includes("?limit=")).length;
  failRun = false;
  await userEvent.click(retry);
  await waitFor(() => expect(command).toBeEnabled());
  expect(metadataUrls().filter(url => url.includes("?limit="))).toHaveLength(historyReads);
  expect(metadataUrls().every(url => {
    const params = new URL(url, 'http://localhost').searchParams;
    return params.get('include_job_ids') === 'false' && params.get('include_excluded_job_ids') === 'false';
  })).toBe(true);
  await userEvent.click(command);
  expect(props.onRetry).toHaveBeenCalledWith(failed);
  expect(props.onStop).not.toHaveBeenCalled();
});

it("preserves recovery focus on late initial mount and focuses a later explicit run selection", async () => {
  const { rerender } = render(<><button>Console recovery</button></>);
  const recovery = screen.getByRole("button", { name: "Console recovery" });
  recovery.focus();
  rerender(<><button>Console recovery</button><AIEnrichmentHistory {...props} focusInitialSelection={false} /></>);
  expect(await screen.findByText("Provider timed out")).toBeInTheDocument();
  expect(recovery).toHaveFocus();
  rerender(<><button>Console recovery</button><AIEnrichmentHistory {...props} focusInitialSelection /></>);
  expect(recovery).toHaveFocus();
  mockRead(async url => url.includes("?limit=") ? { runs: [] }
    : url.includes("/items") ? { items: [] } : { ...failed, id: "new-run" });
  await act(async () => {
    window.history.replaceState(null, "", "#ai?run=new-run");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  expect(await screen.findByRole("heading", { name: "Run details: new-run" })).toHaveFocus();
});

it("keeps retry disabled while another run is active and filters excluded evidence separately", async () => {
  render(<AIEnrichmentHistory {...props} hasActiveRun />);
  expect(
    await screen.findByRole("button", {
      name: "Retry this run’s failed jobs (2)",
    }),
  ).toBeDisabled();
  mockRead(async url => url.includes("?limit=") ? { runs: [failed] }
    : url.includes("/items") ? { items: [] } : failed);
  await userEvent.selectOptions(
    screen.getByLabelText("Item outcome"),
    "excluded",
  );
  await waitFor(() =>
    expect(apiFetchJson).toHaveBeenCalledWith(
      "/api/ai/runs/older-run/items?page=1&page_size=50&status=excluded",
      expect.anything(),
    ),
  );
  expect(
    screen.getByText(/Excluded jobs were not attempted/),
  ).toBeInTheDocument();
});

it("recovers an unknown run error via a task-scoped retry", async () => {
  let unavailable = true;
  mockRead(async (url) => {
    if (url.includes("?limit=")) return { runs: [] };
    if (unavailable) throw new Error("Run not found");
    return url.includes("/items") ? { items: [] } : failed;
  });
  render(<AIEnrichmentHistory {...props} />);
  const retry = await screen.findByRole("button", {
    name: "Retry run details",
  });
  unavailable = false;
  await userEvent.click(retry);
  expect(
    await screen.findByText("No items match this outcome."),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Retry this run’s failed jobs (2)" }),
  ).toBeEnabled();
});

it("links waiting runs to their exact crawl and preserves exclusion-only authority", async () => {
  const waiting = {
    ...failed,
    status: "waiting",
    failed_items: 0,
    trigger_crawl_job_id: "crawl/specific",
    pending_gate_crawl_job_status: "running",
  };
  mockRead(async (url) =>
    url.includes("?limit=")
      ? { runs: [waiting] }
      : url.includes("/items")
        ? { items: [] }
        : waiting,
  );
  render(<AIEnrichmentHistory {...props} />);
  expect(
    await screen.findByRole("link", { name: "Open linked crawl task" }),
  ).toHaveAttribute("href", "#crawl-tasks?task=crawl%2Fspecific");
  expect(
    screen.queryByRole("button", { name: /Retry this run/ }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Stop this run" })).toBeEnabled();
});

it.each([
  ["RUNNING", "Stop this run", null],
  ["STOPPING", null, "Stop requested; in-flight jobs may still finish."],
])("keeps mixed-case %s lifecycle semantics operational", async (status, action, guidance) => {
  const liveRun = { ...failed, status, failed_items: 0 };
  mockRead(async (url) => {
    if (url.includes("?limit=")) return { runs: [liveRun] };
    if (url.includes("/items")) return { items: [] };
    return liveRun;
  });
  render(<AIEnrichmentHistory {...props} />);
  if (action) {
    expect(await screen.findByRole("button", { name: action })).toBeEnabled();
  } else {
    expect(await screen.findByText(guidance)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Stop this run" })).not.toBeInTheDocument();
  }
});

it("retains same-scope items during a pending refresh and failed delivery", async () => {
  const view = render(<AIEnrichmentHistory {...props} />);
  expect(await screen.findByText("Provider timed out")).toBeInTheDocument();
  let rejectItems;
  mockRead((url) => {
    if (url.includes("?limit=")) return Promise.resolve({ runs: [failed] });
    if (url.includes("/items"))
      return new Promise((_, reject) => {
        rejectItems = reject;
      });
    return Promise.resolve(failed);
  });
  view.rerender(<AIEnrichmentHistory {...props} revision={1} />);
  expect(screen.getByText("Provider timed out")).toBeInTheDocument();
  expect(
    screen.getByRole("status", {
      name: "Refreshing run items. Previous items remain visible.",
    }),
  ).toHaveTextContent(/Refreshing.*previous/i);
  await act(async () => rejectItems(new Error("Items unavailable")));
  expect(screen.getByText("Provider timed out")).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent(
    /previous.*items remain visible/i,
  );
  expect(
    screen.queryByText("No items match this outcome."),
  ).not.toBeInTheDocument();
});

it("does not claim empty item pages remain visible during refresh", async () => {
  let releaseRefresh;
  mockRead((url) => {
    if (url.includes("?limit=")) return Promise.resolve({ runs: [failed] });
    if (url.includes("/items")) return Promise.resolve({ items: [] });
    return Promise.resolve(failed);
  });
  const view = render(<AIEnrichmentHistory {...props} />);
  expect(await screen.findByText("No items match this outcome.")).toBeInTheDocument();
  mockRead((url) => {
    if (url.includes("?limit=")) return Promise.resolve({ runs: [failed] });
    if (url.includes("/items")) {
      return new Promise((resolve) => {
        releaseRefresh = resolve;
      });
    }
    return Promise.resolve(failed);
  });
  view.rerender(<AIEnrichmentHistory {...props} revision={1} />);
  await waitFor(() => expect(releaseRefresh).toBeTypeOf("function"));
  expect(
    screen.getByRole("status", { name: "Loading run items…" }),
  ).toHaveTextContent("Loading run items…");
  expect(
    screen.queryByRole("status", {
      name: "Refreshing run items. Previous items remain visible.",
    }),
  ).not.toBeInTheDocument();
  await act(async () => releaseRefresh({ items: [] }));
  expect(await screen.findByText("No items match this outcome.")).toBeInTheDocument();
});

it("retries an item-only failure without rereading history or the run or replaying commands", async () => {
  let unavailable = true;
  mockRead(async (url) => {
    if (url.includes("?limit=")) return { runs: [failed] };
    if (url.includes("/items")) {
      if (unavailable) throw new Error("Items unavailable");
      return { items: [] };
    }
    return failed;
  });
  render(<AIEnrichmentHistory {...props} />);
  const retry = await screen.findByRole("button", { name: "Retry run items" });
  const before = apiFetchJson.mock.calls.filter(
    ([url]) => !url.includes("/items"),
  ).length;
  unavailable = false;
  await userEvent.click(retry);
  expect(
    await screen.findByText("No items match this outcome."),
  ).toBeInTheDocument();
  expect(
    apiFetchJson.mock.calls.filter(([url]) => !url.includes("/items")),
  ).toHaveLength(before);
  expect(props.onRetry).not.toHaveBeenCalled();
  expect(props.onStop).not.toHaveBeenCalled();
});

it("corrects the visible item page when the successful list shrinks", async () => {
  let count = 75;
  mockRead(async (url) =>
    url.includes("?limit=")
      ? { runs: [failed] }
      : url.includes("/items")
        ? {
            items: Array.from({ length: count }, (_, index) => ({
              id: `item-${index}`,
              run_id: failed.id,
              job_id: `job-${index}`,
              status: "failed",
              attempt_count: 1,
            })),
          }
        : failed,
  );
  const view = render(<AIEnrichmentHistory {...props} />);
  await userEvent.click(
    await screen.findByRole("button", { name: "Next items" }),
  );
  expect(await screen.findByText("Job job-50")).toBeInTheDocument();
  count = 3;
  view.rerender(<AIEnrichmentHistory {...props} revision={1} />);
  expect(await screen.findByText("Job job-0")).toBeInTheDocument();
  expect(screen.getByText("Job job-2")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Next items" }),
  ).not.toBeInTheDocument();
  count = 0;
  view.rerender(<AIEnrichmentHistory {...props} revision={2} />);
  expect(
    await screen.findByText("No items match this outcome."),
  ).toBeInTheDocument();
});

it("does not interpret a missing items array as a successful empty outcome", async () => {
  mockRead(async (url) =>
    url.includes("?limit=")
      ? { runs: [failed] }
      : url.includes("/items")
        ? {}
        : failed,
  );
  render(<AIEnrichmentHistory {...props} />);
  expect(
    await screen.findByRole("button", { name: "Retry run items" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Run items response is unavailable",
  );
  expect(
    screen.queryByText("No items match this outcome."),
  ).not.toBeInTheDocument();
});

it("keeps known run details readable but disables their commands after a failed refresh", async () => {
  const view = render(<AIEnrichmentHistory {...props} />);
  expect(
    await screen.findByRole("button", {
      name: "Retry this run’s failed jobs (2)",
    }),
  ).toBeEnabled();
  mockRead(async (url) => {
    if (url.includes("?limit=")) return { runs: [failed] };
    if (url.includes("/items")) return { items: [] };
    throw new Error("Run details unavailable");
  });
  view.rerender(<AIEnrichmentHistory {...props} revision={1} />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Run details unavailable",
  );
  expect(
    screen.getByRole("button", { name: "Retry this run’s failed jobs (2)" }),
  ).toBeDisabled();
  expect(
    screen.getByText(/Refresh run details before using run actions/),
  ).toBeInTheDocument();
});

it("isolates outcome scopes and ignores an obsolete item success", async () => {
  let settleOld;
  mockRead((url) => {
    if (url.includes("?limit=")) return Promise.resolve({ runs: [failed] });
    if (url.endsWith("status=failed"))
      return new Promise((resolve) => {
        settleOld = resolve;
      });
    if (url.includes("/items"))
      return Promise.resolve({
        items: [
          {
            id: "excluded",
            run_id: failed.id,
            job_id: "excluded-job",
            status: "excluded",
            attempt_count: 0,
          },
        ],
      });
    return Promise.resolve(failed);
  });
  render(<AIEnrichmentHistory {...props} />);
  await userEvent.selectOptions(
    screen.getByLabelText("Item outcome"),
    "excluded",
  );
  const oldSignal = apiFetchJson.mock.calls.find(([url]) =>
    url.endsWith("status=failed"),
  )[1].signal;
  expect(oldSignal.aborted).toBe(true);
  expect(await screen.findByText("Job excluded-job")).toBeInTheDocument();
  await act(async () =>
    settleOld({
      items: [
        { id: "old", run_id: failed.id, job_id: "old-job", status: "failed", attempt_count: 9 },
      ],
    }),
  );
  expect(screen.queryByText("Job old-job")).not.toBeInTheDocument();
  expect(screen.getByText("Job excluded-job")).toBeInTheDocument();
});

it("does not replace a slow live item read at each polling interval, and pauses hidden", async () => {
  vi.useFakeTimers();
  const live = { ...failed, status: "running", failed_items: 0 };
  let finishItems;
  mockRead((url) => {
    if (url.includes("?limit=")) return Promise.resolve({ runs: [live] });
    if (url.includes("/items"))
      return new Promise((resolve) => {
        finishItems = resolve;
      });
    return Promise.resolve(live);
  });
  await act(async () => render(<AIEnrichmentHistory {...props} />));
  const initialItems = apiFetchJson.mock.calls.find(([url]) =>
    url.includes("/items"),
  );
  await act(async () => vi.advanceTimersByTimeAsync(20000));
  expect(
    apiFetchJson.mock.calls.filter(([url]) => url.includes("/items")),
  ).toHaveLength(1);
  expect(initialItems[1].signal.aborted).toBe(false);
  await act(async () => finishItems({ items: [] }));
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  fireEvent(document, new Event("visibilitychange"));
  await act(async () => vi.advanceTimersByTimeAsync(15000));
  expect(
    apiFetchJson.mock.calls.filter(([url]) => url.includes("/items")),
  ).toHaveLength(1);
  hidden.mockReturnValue(false);
  fireEvent(document, new Event("visibilitychange"));
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  expect(
    apiFetchJson.mock.calls.filter(([url]) => url.includes("/items")),
  ).toHaveLength(2);
});

it("keeps a new run isolated from an obsolete item error", async () => {
  const other = { ...failed, id: "new-run" };
  let rejectOld;
  mockRead((url) => {
    if (url.includes("?limit="))
      return Promise.resolve({ runs: [failed, other] });
    if (url.includes("/older-run/items"))
      return new Promise((_, reject) => {
        rejectOld = reject;
      });
    if (url.includes("/new-run/items"))
      return Promise.resolve({
        items: [
          {
            id: "new-item",
            run_id: other.id,
            job_id: "new-job",
            status: "failed",
            attempt_count: 1,
          },
        ],
      });
    return Promise.resolve(new URL(url, "http://test").pathname.endsWith("/new-run") ? other : failed);
  });
  render(<AIEnrichmentHistory {...props} />);
  await screen.findByRole("button", {
    name: "Retry this run’s failed jobs (2)",
  });
  await act(async () => {
    window.history.replaceState(null, "", "#ai?run=new-run");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  expect(await screen.findByText("Job new-job")).toBeInTheDocument();
  await act(async () => rejectOld(Object.assign(new Error("Obsolete old item error"), {
    requestId: "obsolete-item-diagnostic",
  })));
  expect(screen.queryByText(/Obsolete old item error/)).not.toBeInTheDocument();
  expect(screen.queryByText("obsolete-item-diagnostic")).not.toBeInTheDocument();
  expect(
    screen.getByRole("heading", { name: "Run details: new-run" }),
  ).toHaveFocus();
  await userEvent.click(
    screen.getByRole("button", { name: "Retry this run’s failed jobs (2)" }),
  );
  expect(props.onRetry).toHaveBeenCalledWith(other);
});

it.each([
  ["history", "Refresh history"],
  ["run", "Retry run details"],
  ["items", "Retry run items"],
])("copies the %s read diagnostic and clears it on exact read recovery", async (kind, retryName) => {
  // setup installs the Clipboard stub before the spy; bare JSDOM has none.
  const user = userEvent.setup();
  const copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  const successfulRead = apiFetchJson.getMockImplementation();
  const requestId = `ai-${kind}-diagnostic`;
  let unavailable = false;
  mockRead(async (url, options) => {
    const owner = url.includes("?limit=") ? "history" : url.includes("/items") ? "items" : "run";
    if (unavailable && owner === kind) {
      throw Object.assign(new Error(`${kind} read unavailable`), { requestId });
    }
    return successfulRead(url, options);
  });
  const view = render(<AIEnrichmentHistory {...props} />);
  expect(await screen.findByText("Provider timed out")).toBeInTheDocument();
  unavailable = true;
  view.rerender(<AIEnrichmentHistory {...props} revision={1} />);
  expect(await screen.findByText(requestId)).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent(`${kind} read unavailable`);
  expect(screen.getByText("Provider timed out")).toBeInTheDocument();
  const beforeCopy = apiFetchJson.mock.calls.length;
  await user.click(screen.getByRole("button", { name: "Copy diagnostic ID" }));
  expect(copy).toHaveBeenCalledWith(requestId);
  expect(screen.getByText("Copied")).toBeInTheDocument();
  expect(apiFetchJson).toHaveBeenCalledTimes(beforeCopy);
  expect(window.location.hash).toBe("#ai?run=older-run");
  const historyReads = apiFetchJson.mock.calls.filter(([url]) => url.includes("?limit=")).length;
  const nonItemReads = apiFetchJson.mock.calls.filter(([url]) => !url.includes("/items")).length;
  unavailable = false;
  await user.click(screen.getByRole("button", { name: retryName, exact: true }));
  await waitFor(() => expect(screen.queryByText(requestId)).not.toBeInTheDocument());
  await waitFor(() => expect(screen.getByRole("button", { name: "Refresh history" })).toBeEnabled());
  expect(screen.queryByText("Copied")).not.toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByText("Provider timed out")).toBeInTheDocument();
  if (kind !== "history") {
    expect(apiFetchJson.mock.calls.filter(([url]) => url.includes("?limit="))).toHaveLength(historyReads);
  }
  if (kind === "items") {
    expect(apiFetchJson.mock.calls.filter(([url]) => !url.includes("/items"))).toHaveLength(nonItemReads);
  }
  expect(props.onRetry).not.toHaveBeenCalled();
  expect(props.onStop).not.toHaveBeenCalled();
});

it("keeps Stop unavailable while run details are stale and restores its exact callback after read recovery", async () => {
  const live = { ...failed, status: "running" };
  let unavailable = false;
  mockRead(async (url) => {
    if (url.includes("?limit=")) return { runs: [live] };
    if (url.includes("/items")) return { items: [] };
    if (unavailable) throw new Error("Run details unavailable");
    return live;
  });
  const view = render(<AIEnrichmentHistory {...props} />);
  expect(
    await screen.findByRole("button", { name: "Stop this run" }),
  ).toBeEnabled();
  unavailable = true;
  view.rerender(<AIEnrichmentHistory {...props} revision={1} />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Run details unavailable",
  );
  expect(screen.getByRole("button", { name: "Stop this run" })).toBeDisabled();
  const historyReads = apiFetchJson.mock.calls.filter(([url]) =>
    url.includes("?limit="),
  ).length;
  unavailable = false;
  await userEvent.click(
    screen.getByRole("button", { name: "Retry run details" }),
  );
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Stop this run" })).toBeEnabled(),
  );
  expect(
    apiFetchJson.mock.calls.filter(([url]) => url.includes("?limit=")),
  ).toHaveLength(historyReads);
  await userEvent.click(screen.getByRole("button", { name: "Stop this run" }));
  expect(props.onStop).toHaveBeenCalledWith(live);
});
