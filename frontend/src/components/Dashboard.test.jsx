import { act, render, screen, waitFor, within } from "@testing-library/react";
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

  it("ends hung Manual telemetry without presenting a false empty queue", async () => {
    vi.useFakeTimers();
    let aiSignal;
    globalThis.fetch = vi.fn((input, init) => {
      if (String(input).includes("/ai/overview")) {
        aiSignal = init.signal;
        return new Promise((_resolve, reject) => init.signal.addEventListener("abort", () => reject(new DOMException("Cancelled", "AbortError"))));
      }
      return jsonResponse(String(input).includes("/stats/overview") ? stats : skills);
    });
    render(<Dashboard />);
    const readiness = screen.getByRole("region", { name: "Manual Job readiness" });
    const telemetry = screen.getByRole("region", { name: "AI run telemetry" });
    expect(within(telemetry).getByText("Loading AI run telemetry…")).toBeVisible();
    await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
    expect(aiSignal.aborted).toBe(true);
    expect(within(telemetry).getByRole("button", { name: "Retry AI telemetry" })).toBeEnabled();
    expect(within(readiness).getAllByText("Unavailable")).toHaveLength(2);
    expect(within(readiness).queryByText("No Manual Jobs need a description.")).not.toBeInTheDocument();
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

  it("does not present missing AI telemetry as zero activity or empty history", async () => {
    globalThis.fetch = vi.fn((input) => {
      if (String(input).includes("/stats/overview")) return jsonResponse(stats);
      if (String(input).includes("/ai/overview")) return Promise.reject(new Error("AI overview offline"));
      return jsonResponse(skills);
    });
    render(<Dashboard />);
    const telemetry = await screen.findByRole("region", { name: "AI run telemetry" });
    await waitFor(() => expect(within(telemetry).getByRole("alert")).toBeVisible());
    expect(within(telemetry).getByRole("article", { name: "Active AI runs" })).toHaveTextContent("Unavailable");
    expect(within(telemetry).getByRole("article", { name: "Last completed AI run" })).toHaveTextContent("Unavailable");
    expect(within(telemetry).getByRole("article", { name: "Failed AI Jobs" })).toHaveTextContent("Unavailable");
    expect(within(telemetry).queryByText("No completed run yet")).not.toBeInTheDocument();
    const status = screen.getByRole("list", { name: "Dashboard data status" });
    expect(within(status).getByText("AI run telemetry").parentElement).toHaveTextContent("Unavailable");
  });

  it("keeps AI telemetry readable when the operational overview fails", async () => {
    globalThis.fetch = vi.fn((input) => {
      const url = String(input);
      if (url.includes("/stats/overview")) return Promise.reject(new Error("Corpus offline"));
      if (url.includes("/ai/overview")) return jsonResponse({
        ...aiOverview,
        active_runs: 2,
        failed_jobs: 4,
        last_completed_run: { id: "run-42" },
        manual_pending_jobs: 3,
        needs_job_description: 1,
      });
      return jsonResponse(skills);
    });
    render(<Dashboard />);
    const telemetry = await screen.findByRole("region", { name: "AI run telemetry" });
    await waitFor(() => expect(within(telemetry).getByRole("article", { name: "Active AI runs" })).toHaveTextContent("2"));
    expect(within(telemetry).getByRole("article", { name: "Last completed AI run" })).toHaveTextContent("run-42");
    expect(within(telemetry).getByRole("article", { name: "Failed AI Jobs" })).toHaveTextContent("4");
    expect(screen.getByRole("button", { name: "Retry overview" })).toBeVisible();
    expect(screen.getByRole("region", { name: "Manual Job readiness" })).toHaveTextContent("3");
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
    expect(await screen.findByText(/latest section update at/i)).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "View 4 Jobs matched to Python" }),
    );
    expect(onNavigateToJobs).toHaveBeenLastCalledWith({ skillIds: ["python"] });
  });

  it("describes pending candidates without claiming a scheduled run", async () => {
    globalThis.fetch = vi.fn((input) => {
      if (String(input).includes("/stats/overview")) return jsonResponse(stats);
      if (String(input).includes("/ai/overview")) return jsonResponse(aiOverview);
      return jsonResponse(skills);
    });
    render(<Dashboard />);
    expect(await screen.findByRole("heading", { name: "Pending enrichment" })).toBeVisible();
    expect(screen.getByText("3 AI-eligible Jobs await enrichment. Preview candidates before starting a run.")).toBeVisible();
    expect(screen.getByText("2 retained Jobs are currently ineligible for AI enrichment.")).toBeVisible();
  });

  it("shows Manual readiness and its honest repair entry when the corpus overview is unavailable", async () => {
    const user = userEvent.setup();
    const onNavigateToJobs = vi.fn();
    globalThis.fetch = vi.fn((input) => {
      if (String(input).includes("/stats/overview")) return Promise.reject(new Error("Corpus offline"));
      if (String(input).includes("/ai/overview")) return jsonResponse({
        ...aiOverview, manual_pending_jobs: 2, needs_job_description: 1,
      });
      return jsonResponse(skills);
    });
    render(<Dashboard onNavigateToJobs={onNavigateToJobs} />);
    const readiness = await screen.findByRole("region", { name: "Manual Job readiness" });
    expect(within(readiness).getByRole("article", { name: "Manual Jobs awaiting AI" })).toHaveTextContent("2");
    expect(within(readiness).getByRole("article", { name: "Needs job description" })).toHaveTextContent("1");
    expect(within(readiness).getByText(/Opens all Manual Entry Jobs/)).toBeVisible();
    await user.click(within(readiness).getByRole("button", { name: "Review Manual Jobs" }));
    expect(onNavigateToJobs).toHaveBeenCalledWith({ sourceSite: "manual" });
    expect(globalThis.fetch).toHaveBeenCalledTimes(3);
    expect(screen.getByRole("button", { name: "Retry overview" })).toBeVisible();
  });

  it("retains stale Manual counts and retries only AI telemetry before showing genuine zero", async () => {
    const user = userEvent.setup();
    let aiRequests = 0;
    globalThis.fetch = vi.fn((input) => {
      if (String(input).includes("/stats/overview")) return jsonResponse(stats);
      if (String(input).includes("/ai/overview")) {
        aiRequests += 1;
        if (aiRequests === 2) return Promise.reject(new Error("AI offline"));
        return jsonResponse({ ...aiOverview, manual_pending_jobs: aiRequests === 1 ? 2 : 0, needs_job_description: aiRequests === 1 ? 1 : 0 });
      }
      return jsonResponse(skills);
    });
    render(<Dashboard />);
    const readiness = screen.getByRole("region", { name: "Manual Job readiness" });
    const pending = within(readiness).getByRole("article", { name: "Manual Jobs awaiting AI" });
    const needs = within(readiness).getByRole("article", { name: "Needs job description" });
    await waitFor(() => expect(pending).toHaveTextContent("2"));
    await user.click(screen.getByRole("button", { name: "Refresh", exact: true }));
    const telemetry = screen.getByRole("region", { name: "AI run telemetry" });
    expect(within(telemetry).getByRole("alert")).toHaveTextContent("AI run telemetry is stale.");
    expect(within(telemetry).getByRole("alert")).toHaveTextContent("Last successful update:");
    expect(pending).toHaveTextContent("2");
    expect(needs).toHaveTextContent("1");
    await user.click(within(telemetry).getByRole("button", { name: "Retry AI telemetry" }));
    expect(within(telemetry).queryByRole("alert")).not.toBeInTheDocument();
    expect(needs).toHaveTextContent("No Manual Jobs need a description.");
    expect(pending.querySelector("strong")).toHaveTextContent(/^0$/);
    expect(globalThis.fetch.mock.calls.slice(6).map(([input]) => String(input))).toEqual(["/api/ai/overview"]);
  });

  it("keeps missing Manual telemetry unavailable while guarding against late superseded AI responses", async () => {
    let release;
    let requests = 0;
    const old = new Promise(resolve => { release = resolve; });
    globalThis.fetch = vi.fn((input) => {
      if (String(input).includes("/stats/overview")) return jsonResponse(stats);
      if (String(input).includes("/ai/overview")) return ++requests === 1 ? old : jsonResponse(aiOverview);
      return jsonResponse(skills);
    });
    render(<StrictMode><Dashboard /></StrictMode>);
    const readiness = screen.getByRole("region", { name: "Manual Job readiness" });
    await waitFor(() => expect(within(readiness).getAllByText("Unavailable")).toHaveLength(2));
    await act(async () => { release(await jsonResponse({ ...aiOverview, manual_pending_jobs: 999, needs_job_description: 999 })); });
    expect(within(readiness).queryByText("999")).not.toBeInTheDocument();
    expect(within(readiness).queryByText("No Manual Jobs need a description.")).not.toBeInTheDocument();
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
