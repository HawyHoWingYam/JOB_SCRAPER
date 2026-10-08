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
beforeEach(() => {
  window.history.replaceState(null, "", "#ai?run=older-run");
  apiFetchJson.mockImplementation(async (url) => {
    if (url.includes("?limit=")) return { runs: [failed] };
    if (url.includes("/items"))
      return {
        items: [
          {
            id: "item-1",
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

it("keeps retry disabled while another run is active and filters excluded evidence separately", async () => {
  render(<AIEnrichmentHistory {...props} hasActiveRun />);
  expect(
    await screen.findByRole("button", {
      name: "Retry this run’s failed jobs (2)",
    }),
  ).toBeDisabled();
  await userEvent.selectOptions(
    screen.getByLabelText("Item outcome"),
    "excluded",
  );
  await waitFor(() =>
    expect(apiFetchJson).toHaveBeenCalledWith(
      "/api/ai/runs/older-run/items?status=excluded",
      expect.anything(),
    ),
  );
  expect(
    screen.getByText(/Excluded jobs were not attempted/),
  ).toBeInTheDocument();
});

it("recovers an unknown run error via a task-scoped retry", async () => {
  let unavailable = true;
  apiFetchJson.mockImplementation(async (url) => {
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
  apiFetchJson.mockImplementation(async (url) =>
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

it("retains same-scope items during a pending refresh and failed delivery", async () => {
  const view = render(<AIEnrichmentHistory {...props} />);
  expect(await screen.findByText("Provider timed out")).toBeInTheDocument();
  let rejectItems;
  apiFetchJson.mockImplementation((url) => {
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
    screen.getByRole("status", { name: "Run item read status" }),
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

it("retries an item-only failure without rereading history or the run or replaying commands", async () => {
  let unavailable = true;
  apiFetchJson.mockImplementation(async (url) => {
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
  apiFetchJson.mockImplementation(async (url) =>
    url.includes("?limit=")
      ? { runs: [failed] }
      : url.includes("/items")
        ? {
            items: Array.from({ length: count }, (_, index) => ({
              id: `item-${index}`,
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
  expect(screen.getByText("Job job-50")).toBeInTheDocument();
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
  apiFetchJson.mockImplementation(async (url) =>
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
  apiFetchJson.mockImplementation(async (url) => {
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
  apiFetchJson.mockImplementation((url) => {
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
        { id: "old", job_id: "old-job", status: "failed", attempt_count: 9 },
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
  apiFetchJson.mockImplementation((url) => {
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
  apiFetchJson.mockImplementation((url) => {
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
            job_id: "new-job",
            status: "failed",
            attempt_count: 1,
          },
        ],
      });
    return Promise.resolve(url.endsWith("/new-run") ? other : failed);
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
  await act(async () => rejectOld(new Error("Obsolete old item error")));
  expect(screen.queryByText(/Obsolete old item error/)).not.toBeInTheDocument();
  expect(
    screen.getByRole("heading", { name: "Run details: new-run" }),
  ).toHaveFocus();
  await userEvent.click(
    screen.getByRole("button", { name: "Retry this run’s failed jobs (2)" }),
  );
  expect(props.onRetry).toHaveBeenCalledWith(other);
});

it("keeps Stop unavailable while run details are stale and restores its exact callback after read recovery", async () => {
  const live = { ...failed, status: "running" };
  let unavailable = false;
  apiFetchJson.mockImplementation(async (url) => {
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
