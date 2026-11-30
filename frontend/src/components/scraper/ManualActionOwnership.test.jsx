import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { StrictMode } from "react";
import ManualActionRecoveryPanel, {
  MANUAL_ACTION_POLL_MS,
} from "./ManualActionRecoveryPanel";
import * as actions from "./crawlTaskActions";

vi.mock("./crawlTaskActions", () => ({
  DEFAULT_MANUAL_ACTION_HELPER_START_COMMAND: "python3 helper",
  DEFAULT_MANUAL_ACTION_HELPER_START_WORKDIR: "backend",
  DEFAULT_MANUAL_ACTION_HELPER_URL: "http://127.0.0.1:47652",
  getManualActionHelperHealth: vi.fn(),
  getManualActionReuseStatus: vi.fn(),
  openManualActionBrowser: vi.fn(),
  closeManualActionWindows: vi.fn(),
  resetBrowserProfile: vi.fn(),
  resumeCrawlJob: vi.fn(),
}));

const task = {
  crawl_job_id: "task-a",
  source_site: "jobsdb",
  manual_action: {
    resume_supported: true,
    reuse_open_browser_supported: true,
    reset_supported: true,
  },
};
const capability = {
  helper_url: "http://127.0.0.1:47652",
  health_url: "http://127.0.0.1:47652/health",
};
const props = { task, capability, onTaskChanged: vi.fn() };
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};
const flush = async () => {
  await act(async () => {});
};
const fresh = () =>
  screen.getByRole("button", { name: "Resume with Fresh Profile" });

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  actions.getManualActionHelperHealth.mockResolvedValue({ available: true });
  actions.getManualActionReuseStatus.mockResolvedValue({
    available: false,
    reason: "no_live_browser",
  });
  actions.resumeCrawlJob.mockResolvedValue({});
  actions.openManualActionBrowser.mockResolvedValue({});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("coalesces initial and polling helper checks while the first check remains pending", async () => {
  const held = deferred();
  actions.getManualActionHelperHealth.mockReturnValue(held.promise);
  render(<ManualActionRecoveryPanel {...props} />);
  await flush();
  await act(async () => vi.advanceTimersByTimeAsync(3 * MANUAL_ACTION_POLL_MS));
  expect(actions.getManualActionHelperHealth).toHaveBeenCalledTimes(1);
  await act(async () => held.resolve({ available: false }));
});

it("aborts old Task health and ignores its late online result", async () => {
  const held = deferred();
  actions.getManualActionHelperHealth
    .mockReturnValueOnce(held.promise)
    .mockResolvedValue({ available: false });
  const view = render(<ManualActionRecoveryPanel {...props} />);
  await flush();
  const options = actions.getManualActionHelperHealth.mock.calls[0][0];
  view.rerender(
    <ManualActionRecoveryPanel
      {...props}
      task={{ ...task, crawl_job_id: "task-b" }}
    />,
  );
  await flush();
  await act(async () => held.resolve({ available: true }));
  expect(screen.getByText("Host helper is offline")).toBeInTheDocument();
  expect(actions.getManualActionReuseStatus).not.toHaveBeenCalled();
  expect(options.signal?.aborted).toBe(true);
});

it.each(["success", "error"])(
  "ignores old Task reuse %s after the current Task check settles",
  async (outcome) => {
    const held = deferred();
    actions.getManualActionReuseStatus.mockReturnValueOnce(held.promise);
    const view = render(<ManualActionRecoveryPanel {...props} />);
    await flush();
    const options = actions.getManualActionReuseStatus.mock.calls[0][2];
    view.rerender(
      <ManualActionRecoveryPanel
        {...props}
        task={{ ...task, crawl_job_id: "task-b" }}
      />,
    );
    await flush();
    await act(async () =>
      outcome === "success"
        ? held.resolve({ available: true })
        : held.reject(new Error("Obsolete Task reuse failure")),
    );
    expect(
      screen.getByRole("button", { name: "Open Verification Browser" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Obsolete Task reuse failure"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Resume Task with Open Browser" }),
    ).not.toBeInTheDocument();
    expect(options?.signal.aborted).toBe(true);
  },
);

it("keeps a pending resume owned when an independent connection check fails", async () => {
  render(<ManualActionRecoveryPanel {...props} />);
  await flush();
  const read = deferred(),
    command = deferred();
  actions.getManualActionReuseStatus.mockReturnValue(read.promise);
  actions.resumeCrawlJob.mockReturnValue(command.promise);
  fireEvent.click(screen.getByText("Advanced troubleshooting"));
  fireEvent.click(
    screen.getByRole("button", { name: "Check Browser Connection" }),
  );
  fireEvent.click(fresh());
  await act(async () =>
    read.reject(new Error("Current connection unavailable")),
  );
  expect(fresh()).toBeDisabled();
  expect(screen.getByText("Resume request in progress...")).toBeInTheDocument();
  expect(actions.resumeCrawlJob).toHaveBeenCalledTimes(1);
  await act(async () => command.resolve({}));
});

it("guards duplicate resume before React disables the control", async () => {
  const command = deferred();
  actions.resumeCrawlJob.mockReturnValue(command.promise);
  render(<ManualActionRecoveryPanel {...props} />);
  await flush();
  act(() => {
    fresh().click();
    fresh().click();
  });
  expect(actions.resumeCrawlJob).toHaveBeenCalledTimes(1);
  expect(actions.resumeCrawlJob).toHaveBeenCalledWith(
    "task-a",
    "fresh_profile",
  );
  await act(async () => command.resolve({}));
  expect(props.onTaskChanged).toHaveBeenCalledTimes(1);
});

it("ignores late old Task action callbacks and feedback after navigation", async () => {
  const command = deferred();
  actions.resumeCrawlJob.mockReturnValue(command.promise);
  const view = render(<ManualActionRecoveryPanel {...props} />);
  await flush();
  fireEvent.click(fresh());
  view.rerender(
    <ManualActionRecoveryPanel
      {...props}
      task={{ ...task, crawl_job_id: "task-b" }}
    />,
  );
  await flush();
  await act(async () => command.resolve({}));
  expect(props.onTaskChanged).not.toHaveBeenCalled();
  expect(
    screen.queryByText("Resume with fresh profile requested."),
  ).not.toBeInTheDocument();
  expect(fresh()).toBeEnabled();
});

it("aborts current helper reads on unmount and ignores late success", async () => {
  const read = deferred();
  actions.getManualActionHelperHealth.mockReturnValue(read.promise);
  const view = render(<ManualActionRecoveryPanel {...props} />);
  await flush();
  const options = actions.getManualActionHelperHealth.mock.calls[0][0];
  view.unmount();
  await act(async () => read.resolve({ available: true }));
  expect(options.signal?.aborted).toBe(true);
  expect(actions.getManualActionReuseStatus).not.toHaveBeenCalled();
});

it("coalesces duplicate connection checks and aborts them on unmount", async () => {
  render(<ManualActionRecoveryPanel {...props} />);
  await flush();
  const held = deferred();
  actions.getManualActionReuseStatus.mockReturnValue(held.promise);
  fireEvent.click(screen.getByText("Advanced troubleshooting"));
  const check = screen.getByRole("button", {
    name: "Check Browser Connection",
  });
  act(() => {
    check.click();
    check.click();
  });
  expect(actions.getManualActionReuseStatus).toHaveBeenCalledTimes(2);
  const options = actions.getManualActionReuseStatus.mock.calls[1][2];
  cleanup();
  expect(options?.signal.aborted).toBe(true);
  await act(async () => held.resolve({ available: true }));
});

it("keeps the helper online when a duplicate open action is ignored", async () => {
  const command = deferred();
  actions.openManualActionBrowser.mockReturnValue(command.promise);
  render(<ManualActionRecoveryPanel {...props} />);
  await flush();
  const open = screen.getByRole("button", {
    name: "Open Verification Browser",
  });
  act(() => {
    open.click();
    open.click();
  });
  await flush();
  expect(actions.openManualActionBrowser).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Host helper is offline")).not.toBeInTheDocument();
  await act(async () => command.resolve({}));
});

it("surfaces a current check error when an explicit check joins a background read", async () => {
  const read = deferred();
  actions.getManualActionReuseStatus.mockReturnValue(read.promise);
  render(<ManualActionRecoveryPanel {...props} />);
  await flush();
  fireEvent.click(screen.getByText("Advanced troubleshooting"));
  fireEvent.click(
    screen.getByRole("button", { name: "Check Browser Connection" }),
  );
  expect(actions.getManualActionReuseStatus).toHaveBeenCalledTimes(1);
  await act(async () => read.reject(new Error("Current joined check failed")));
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Current joined check failed",
  );
});

it("aborts and resets a connected context when the helper endpoint changes", async () => {
  actions.getManualActionReuseStatus.mockResolvedValueOnce({ available: true });
  const view = render(<ManualActionRecoveryPanel {...props} />);
  await flush();
  expect(
    screen.getByRole("button", { name: "Resume Task with Open Browser" }),
  ).toBeInTheDocument();
  const read = deferred();
  actions.getManualActionHelperHealth.mockReturnValue(read.promise);
  view.rerender(
    <ManualActionRecoveryPanel
      {...props}
      capability={{ helper_url: "http://127.0.0.1:47653" }}
    />,
  );
  await flush();
  expect(
    screen.queryByRole("button", { name: "Resume Task with Open Browser" }),
  ).not.toBeInTheDocument();
  expect(screen.getByText("Checking the host helper...")).toBeInTheDocument();
  expect(
    actions.getManualActionHelperHealth.mock.calls.at(-1)[0].healthUrl,
  ).toBe("http://127.0.0.1:47653/health");
  await act(async () => read.resolve({ available: false }));
});

it("keeps a same-Task polling update connected without restarting helper checks", async () => {
  actions.getManualActionReuseStatus.mockResolvedValue({ available: true });
  const view = render(<ManualActionRecoveryPanel {...props} />);
  await flush();
  view.rerender(
    <ManualActionRecoveryPanel
      {...props}
      task={{ ...task, updated_at: "later" }}
    />,
  );
  await flush();
  expect(
    screen.getByRole("button", { name: "Resume Task with Open Browser" }),
  ).toBeEnabled();
  expect(actions.getManualActionHelperHealth).toHaveBeenCalledTimes(1);
  expect(actions.getManualActionReuseStatus).toHaveBeenCalledTimes(1);
});

it("ignores StrictMode cleanup health success while its replacement is pending", async () => {
  const old = deferred(),
    current = deferred();
  actions.getManualActionHelperHealth
    .mockReturnValueOnce(old.promise)
    .mockReturnValueOnce(current.promise);
  render(
    <StrictMode>
      <ManualActionRecoveryPanel {...props} />
    </StrictMode>,
  );
  await flush();
  expect(actions.getManualActionHelperHealth).toHaveBeenCalledTimes(2);
  expect(
    actions.getManualActionHelperHealth.mock.calls[0][0].signal.aborted,
  ).toBe(true);
  await act(async () => old.resolve({ available: true }));
  expect(screen.getByText("Checking the host helper...")).toBeInTheDocument();
  expect(actions.getManualActionReuseStatus).not.toHaveBeenCalled();
  await act(async () => current.resolve({ available: false }));
  expect(screen.getByText("Host helper is offline")).toBeInTheDocument();
});

it.each(["success", "error"])(
  "ignores old Task command %s after navigation",
  async (outcome) => {
    const command = deferred();
    actions.resumeCrawlJob.mockReturnValue(command.promise);
    const view = render(<ManualActionRecoveryPanel {...props} />);
    await flush();
    fireEvent.click(fresh());
    view.rerender(
      <ManualActionRecoveryPanel
        {...props}
        task={{ ...task, crawl_job_id: "task-b" }}
      />,
    );
    await flush();
    await act(async () =>
      outcome === "success"
        ? command.resolve({})
        : command.reject(new Error("Old command rejected")),
    );
    expect(props.onTaskChanged).not.toHaveBeenCalled();
    expect(screen.queryByText("Old command rejected")).not.toBeInTheDocument();
    expect(fresh()).toBeEnabled();
  },
);

it("guards clipboard duplication and ignores old copy feedback", async () => {
  const copy = deferred(),
    writeText = vi.fn().mockReturnValue(copy.promise);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  actions.getManualActionHelperHealth.mockResolvedValue({ available: false });
  const view = render(<ManualActionRecoveryPanel {...props} />);
  await flush();
  const button = screen.getByTestId("crawl-task-copy-helper-command");
  act(() => {
    button.click();
    button.click();
  });
  expect(writeText).toHaveBeenCalledTimes(1);
  expect(writeText).toHaveBeenCalledWith('cd "backend"; python3 helper');
  view.rerender(
    <ManualActionRecoveryPanel
      {...props}
      task={{ ...task, crawl_job_id: "task-b" }}
    />,
  );
  await flush();
  await act(async () => copy.resolve());
  expect(screen.queryByText(/Helper command copied/)).not.toBeInTheDocument();
  expect(screen.getByTestId("crawl-task-copy-helper-command")).toBeEnabled();
  vi.unstubAllGlobals();
});

it("keeps reset confirmation and command single-flight until its refresh settles", async () => {
  const refresh = deferred();
  props.onTaskChanged.mockReturnValue(refresh.promise);
  actions.resetBrowserProfile.mockResolvedValue({});
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  const view = render(<ManualActionRecoveryPanel {...props} />);
  await flush();
  const reset = screen.getByRole("button", { name: "Reset Browser Profile" });
  act(() => {
    reset.click();
    reset.click();
  });
  await flush();
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(confirm).toHaveBeenCalledWith(
    expect.stringContaining("crawl job task-a"),
  );
  expect(actions.resetBrowserProfile).toHaveBeenCalledTimes(1);
  expect(actions.resetBrowserProfile).toHaveBeenCalledWith("task-a");
  expect(props.onTaskChanged).toHaveBeenCalledWith("reset_profile");
  expect(reset).toBeDisabled();
  view.rerender(
    <ManualActionRecoveryPanel
      {...props}
      task={{ ...task, crawl_job_id: "task-b" }}
    />,
  );
  await flush();
  await act(async () => refresh.resolve());
  expect(
    screen.queryByText("Reset browser profile requested."),
  ).not.toBeInTheDocument();
  expect(fresh()).toBeEnabled();
});
