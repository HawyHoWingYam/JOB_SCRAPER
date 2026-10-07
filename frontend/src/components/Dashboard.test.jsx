import { act, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import Dashboard from "./Dashboard";

const stats = {
  total_jobs: 12,
  enriched_jobs: 7,
  eligible_enriched_jobs: 7,
  pending_enrichment: 3,
  ai_eligible_jobs: 10,
  ineligible_jobs: 2,
};

const aiOverview = {
  active_runs: 0,
  failed_jobs: 0,
  last_completed_run: null,
};

const skills = {
  processed_total: 7,
  matched_job_total: 5,
  match_coverage: 71,
  skills: [
    {
      code: "python",
      name: "Python",
      category: "Backend",
      count: 4,
      prevalence: 57,
      dashboard_bucket: "Backend",
    },
  ],
};

function jsonResponse(payload) {
  return Promise.resolve({
    ok: true,
    status: 200,
    statusText: "OK",
    json: async () => payload,
  });
}

describe("Dashboard", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("ends a hung section with a retry action and aborts the request", async () => {
    vi.useFakeTimers();
    let overviewSignal;
    globalThis.fetch = vi.fn((input, init) => {
      if (String(input).includes("/stats/overview")) {
        overviewSignal = init.signal;
        return new Promise((_resolve, reject) => {
          init.signal.addEventListener("abort", () => {
            reject(new DOMException("Cancelled", "AbortError"));
          });
        });
      }
      return jsonResponse(String(input).includes("/ai/overview") ? aiOverview : skills);
    });
    render(<Dashboard />);
    await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
    expect(overviewSignal.aborted).toBe(true);
    expect(screen.getByRole("button", { name: "Retry overview" })).toBeVisible();
    expect(screen.queryByText("Loading operational overview…")).not.toBeInTheDocument();
    expect(screen.getByText("Python")).toBeVisible();
  });

  it("ignores a superseded response even when its transport finishes after abort", async () => {
    let release;
    let overviewRequests = 0;
    const oldResponse = new Promise((resolve) => { release = resolve; });
    globalThis.fetch = vi.fn((input) => {
      if (String(input).includes("/stats/overview")) {
        overviewRequests += 1;
        return overviewRequests === 1 ? oldResponse : jsonResponse(stats);
      }
      return jsonResponse(String(input).includes("/ai/overview") ? aiOverview : skills);
    });
    render(<StrictMode><Dashboard /></StrictMode>);
    expect(await screen.findByText("Total Jobs Acquired")).toBeVisible();
    await act(async () => { release(await jsonResponse({ ...stats, total_jobs: 999 })); });
    expect(screen.queryByText("999")).not.toBeInTheDocument();
  });

  it("distinguishes initial loading and failure from a successfully loaded empty corpus", async () => {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    globalThis.fetch = vi.fn(() => gate.then(() => { throw new Error("Overview offline"); }));
    const user = userEvent.setup();
    render(<Dashboard />);
    expect(screen.getByText("Loading operational overview…")).toBeVisible();
    expect(screen.queryByText("No AI-eligible Jobs are in the current corpus.")).not.toBeInTheDocument();
    release();
    expect(await screen.findByRole("button", { name: "Retry overview" })).toBeVisible();
    expect(screen.queryByText("No AI-eligible Jobs are in the current corpus.")).not.toBeInTheDocument();
    globalThis.fetch.mockImplementation((input) => {
      if (String(input).includes("/stats/overview")) return jsonResponse(Object.fromEntries(Object.keys(stats).map((key) => [key, 0])));
      if (String(input).includes("/ai/overview")) return jsonResponse(aiOverview);
      return jsonResponse({ ...skills, processed_total: 0, matched_job_total: 0, skills: [] });
    });
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("No AI-eligible Jobs are in the current corpus.")).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("renders real chart contracts and all three independently fetched sections", async () => {
    const user = userEvent.setup();
    const onNavigateToJobs = vi.fn();
    globalThis.fetch = vi.fn((input) => {
      const url = String(input);
      if (url.includes("/stats/overview")) return jsonResponse(stats);
      if (url.includes("/ai/overview")) return jsonResponse(aiOverview);
      if (url.includes("/stats/skills")) return jsonResponse(skills);
      return Promise.reject(new Error(`Unhandled request: ${url}`));
    });

    render(
      <Dashboard
        onNavigateToAI={vi.fn()}
        onNavigateToJobs={onNavigateToJobs}
      />,
    );

    expect(await screen.findByText("Total Jobs Acquired")).toBeInTheDocument();
    expect(
      screen.getByText("Top Matched Canonical Skills"),
    ).toBeInTheDocument();
    expect(screen.getByText("Python")).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Job Intelligence Governance" }),
    ).not.toBeInTheDocument();
    expect(globalThis.fetch).toHaveBeenCalledTimes(3);
    expect(await screen.findByText(/last refreshed at/i)).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "View 4 Jobs matched to Python" }),
    );
    expect(onNavigateToJobs).toHaveBeenLastCalledWith({ skillIds: ["python"] });
  });

  it("refreshes all sections while retaining and marking a failed section stale", async () => {
    const user = userEvent.setup();
    let skillRequests = 0;
    globalThis.fetch = vi.fn((input) => {
      const url = String(input);
      if (url.includes("/stats/overview")) return jsonResponse(stats);
      if (url.includes("/ai/overview")) return jsonResponse(aiOverview);
      if (url.includes("/stats/skills")) {
        skillRequests += 1;
        return skillRequests === 1
          ? jsonResponse(skills)
          : Promise.reject(new Error("skills offline"));
      }
      return Promise.reject(new Error(`Unhandled request: ${url}`));
    });

    render(<Dashboard onNavigateToAI={vi.fn()} />);
    expect(await screen.findByText("Python")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Refresh" }));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Skills data is stale.",
    );
    expect(screen.getByText("Python")).toBeVisible();
    await waitFor(() => {
      expect(
        screen.getByText("Refresh completed with stale sections."),
      ).toBeInTheDocument();
    });
    expect(globalThis.fetch).toHaveBeenCalledTimes(6);
  });
});
