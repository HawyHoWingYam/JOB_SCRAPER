import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

  it.each([null, [], {}, { skills: {} }, { skills: 'invalid' }, { skills: [null] },
    { ...skills, skills: [{ ...skills.skills[0], code: '' }] },
    { ...skills, skills: [{ ...skills.skills[0], dashboard_bucket: undefined }] },
  ])('rejects malformed Skills response %j independently and retries its GET only', async payload => {
    let recovered = false;
    globalThis.fetch = vi.fn(input => String(input).includes('/stats/overview') ? jsonResponse(stats)
      : String(input).includes('/ai/overview') ? jsonResponse(aiOverview)
      : jsonResponse(recovered ? skills : payload));
    render(<Dashboard />);
    const retry = await screen.findByRole('button', { name: 'Retry skills' });
    expect(screen.getByRole('alert')).toHaveTextContent('Skills data is unavailable.');
    expect(screen.getByRole('article', { name: 'Retained Jobs', exact: true })).toHaveTextContent('12');
    expect(screen.getByRole('article', { name: 'Active AI runs' })).toHaveTextContent('0');
    expect(screen.queryByText('No matched canonical Skills yet.')).not.toBeInTheDocument();
    recovered = true; retry.focus(); fireEvent.click(retry);
    await screen.findByText('Python');
    expect(globalThis.fetch).toHaveBeenCalledTimes(4);
    expect(String(globalThis.fetch.mock.lastCall[0])).toContain('/stats/skills?limit=30');
    expect(screen.getByRole('heading', { name: 'Top Matched Canonical Skills' })).toHaveFocus();
  });

  it.each([{ ...skills, skills: {} }, { ...skills, skills: [{ ...skills.skills[0], name: null }] }])('retains successful Skill rows and timestamp when refresh shape %j is malformed', async malformed => {
    let phase = 'actual';
    globalThis.fetch = vi.fn(input => String(input).includes('/stats/overview') ? jsonResponse(stats)
      : String(input).includes('/ai/overview') ? jsonResponse(aiOverview)
      : jsonResponse(phase === 'malformed' ? malformed : skills));
    render(<Dashboard />); await screen.findByText('Python');
    const item = within(screen.getByRole('list', { name: 'Dashboard data status' })).getAllByRole('listitem').find(item => within(item).queryByText('Skills', { exact: true }));
    const timestamp = item.querySelector('small').textContent.match(/Updated at (.+)\./)[1];
    expect(timestamp).toContain('HKT');
    phase = 'malformed'; fireEvent.click(screen.getByRole('button', { name: 'Refresh', exact: true }));
    const retry = await screen.findByRole('button', { name: 'Retry skills' });
    expect(screen.getByRole('alert')).toHaveTextContent(`Last successful update: ${timestamp}`);
    expect(screen.getByRole('alert')).toHaveTextContent('HKT');
    expect(screen.getByRole('alert')).toHaveTextContent('Skills data is stale.');
    expect(screen.getByRole('button', { name: 'Browse retained Jobs matched to Python' })).toBeVisible();
    expect(item).toHaveTextContent('Stale');
    phase = 'actual'; retry.focus(); fireEvent.click(retry);
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    await waitFor(() => expect(item).toHaveTextContent('Current'));
    expect(screen.getByRole('heading', { name: 'Top Matched Canonical Skills' })).toHaveFocus();
    expect(globalThis.fetch).toHaveBeenCalledTimes(7);
  });

  it('keeps global Refresh focused and prevents duplicate triples until every section settles', async () => {
    let held = false; const pending = new Map();
    globalThis.fetch = vi.fn((input, init) => {
      const url = String(input), payload = url.includes('/stats/overview') ? stats : url.includes('/ai/overview') ? aiOverview : skills;
      return held ? new Promise(resolve => pending.set(url, { resolve: () => resolve(jsonResponse(payload)), signal: init.signal })) : jsonResponse(payload);
    });
    render(<Dashboard />); await screen.findByText('Python');
    const refresh = screen.getByRole('button', { name: 'Refresh', exact: true });
    held = true; refresh.focus(); fireEvent.click(refresh);
    expect(refresh).not.toBeDisabled(); expect(refresh).toHaveAttribute('aria-busy', 'true');
    expect(refresh).toHaveFocus();
    fireEvent.click(refresh); fireEvent.click(refresh);
    expect(globalThis.fetch).toHaveBeenCalledTimes(6);
    for (const path of ['/api/stats/overview', '/api/ai/overview']) {
      await act(async () => pending.get(path).resolve());
      expect(refresh).toHaveAttribute('aria-disabled', 'true'); expect(refresh).toHaveFocus();
      fireEvent.click(refresh); expect(globalThis.fetch).toHaveBeenCalledTimes(6);
    }
    expect([...pending.values()].every(read => !read.signal.aborted)).toBe(true);
    await act(async () => pending.get('/api/stats/skills?limit=30').resolve());
    expect(refresh).toHaveAttribute('aria-busy', 'false'); expect(refresh).toHaveFocus();
  });

  it.each([
    ['Retry overview', '/stats/overview', 'Dashboard', false],
    ['Retry overview', '/stats/overview', 'Dashboard', true],
    ['Retry AI telemetry', '/ai/overview', 'AI run telemetry', false],
    ['Retry AI telemetry', '/ai/overview', 'AI run telemetry', true],
    ['Retry skills', '/stats/skills', 'Top Matched Canonical Skills', false],
    ['Retry skills', '/stats/skills', 'Top Matched Canonical Skills', true],
  ])('keeps %s mounted through failures and hands successful focus back only if still owned (move=%s)', async (name, path, heading, move) => {
    let phase = 'failure', settle;
    globalThis.fetch = vi.fn((input, init) => {
      const url = String(input), payload = url.includes('/stats/overview') ? stats : url.includes('/ai/overview') ? aiOverview : skills;
      if (!url.includes(path)) return jsonResponse(payload);
      if (phase === 'failure') return Promise.reject(new Error('Read offline'));
      return new Promise((resolve, reject) => { settle = { resolve: () => resolve(jsonResponse(payload)), reject, signal: init.signal }; });
    });
    render(<Dashboard />); const retry = await screen.findByRole('button', { name, exact: true });
    phase = 'held'; retry.focus(); fireEvent.click(retry);
    expect(screen.getByRole('button', { name, exact: true })).toBe(retry);
    expect(retry).toHaveFocus(); expect(retry).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(retry); fireEvent.click(retry);
    expect(globalThis.fetch).toHaveBeenCalledTimes(4); expect(settle.signal.aborted).toBe(false);
    await act(async () => settle.reject(new Error('Still offline')));
    expect(retry).toHaveFocus(); expect(retry).toHaveAttribute('aria-busy', 'false');
    fireEvent.click(retry);
    const deliberate = screen.getByRole('button', { name: 'Refresh', exact: true });
    if (move) deliberate.focus();
    await act(async () => settle.resolve());
    expect(screen.queryByRole('button', { name, exact: true })).not.toBeInTheDocument();
    expect(move ? deliberate : screen.getByRole('heading', { name: heading, exact: true })).toHaveFocus();
    expect(globalThis.fetch).toHaveBeenCalledTimes(5);
  });

  it('allows an idle section retry independently and guards global Refresh while another section waits', async () => {
    let held = false; const pending = new Map();
    globalThis.fetch = vi.fn((input, init) => held
      ? new Promise(resolve => pending.set(String(input), { signal: init.signal, resolve }))
      : Promise.reject(new Error('Initial read offline')));
    render(<Dashboard />);
    const overview = await screen.findByRole('button', { name: 'Retry overview' });
    const ai = await screen.findByRole('button', { name: 'Retry AI telemetry' });
    held = true; fireEvent.click(overview); fireEvent.click(ai);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh', exact: true }));
    expect(globalThis.fetch).toHaveBeenCalledTimes(5);
    expect([...pending.values()].every(read => !read.signal.aborted)).toBe(true);
    await act(async () => {
      pending.get('/api/stats/overview').resolve(jsonResponse(stats));
      pending.get('/api/ai/overview').resolve(jsonResponse(aiOverview));
    });
    expect(screen.getByRole('button', { name: 'Retry skills' })).toBeVisible();
  });

  it('does not move destination focus when a departed retry transport completes late', async () => {
    let held = false, settle, signal;
    globalThis.fetch = vi.fn((input, init) => {
      if (String(input).includes('/ai/overview')) {
        if (!held) return Promise.reject(new Error('AI telemetry offline'));
        signal = init.signal;
        return new Promise(resolve => { settle = () => resolve(jsonResponse(aiOverview)); });
      }
      return jsonResponse(String(input).includes('/stats/overview') ? stats : skills);
    });
    const view = render(<Dashboard />);
    const retry = await screen.findByRole('button', { name: 'Retry AI telemetry' });
    held = true; retry.focus(); fireEvent.click(retry);
    view.rerender(<button>Destination control</button>);
    const destination = screen.getByRole('button', { name: 'Destination control' }); destination.focus();
    expect(signal.aborted).toBe(true);
    await act(async () => settle());
    expect(destination).toHaveFocus();
    expect(screen.queryByRole('heading', { name: 'AI run telemetry' })).not.toBeInTheDocument();
  });

  it.each([false, true])("offers supported empty-corpus next steps independently of AI availability (AI failure=%s)", async aiFailure => {
    const user = userEvent.setup(), onNavigateToAddJob = vi.fn(), onNavigateToTaskControl = vi.fn();
    globalThis.fetch = vi.fn(input => String(input).includes('/stats/overview')
      ? jsonResponse(Object.fromEntries(Object.keys(stats).map(key => [key, 0])))
      : String(input).includes('/ai/overview')
        ? aiFailure ? Promise.reject(new Error('Optional AI unavailable')) : jsonResponse(aiOverview)
        : jsonResponse({ ...skills, processed_total: 0, matched_job_total: 0, skills: [] }));
    render(<Dashboard onNavigateToAddJob={onNavigateToAddJob} onNavigateToTaskControl={onNavigateToTaskControl} />);
    const start = await screen.findByRole('region', { name: 'Start a Job collection' });
    expect(start).toHaveTextContent('No retained Jobs in this overview.');
    expect(start).toHaveTextContent('You can configure AI Enrichment later.');
    await user.click(within(start).getByRole('button', { name: 'Add a Manual Job' }));
    await user.click(within(start).getByRole('button', { name: 'Open Scheduler' }));
    expect(onNavigateToAddJob).toHaveBeenCalledOnce();
    expect(onNavigateToTaskControl).toHaveBeenCalledOnce();
    expect(globalThis.fetch).toHaveBeenCalledTimes(3);
    expect(globalThis.fetch.mock.calls.every(([, init]) => !init.method || init.method === 'GET')).toBe(true);
  });

  it.each([undefined, null, '', ' ', false, [], -1, 1.5, Infinity, 'Infinity'])('keeps invalid metric %s unavailable instead of inferring an empty corpus', async value => {
    globalThis.fetch = vi.fn(input => String(input).includes('/stats/overview')
      ? jsonResponse({ total_jobs: value, pending_enrichment: value, ai_eligible_jobs: value, eligible_enriched_jobs: value })
      : String(input).includes('/ai/overview')
        ? jsonResponse({ active_runs: value, failed_jobs: value, manual_pending_jobs: value, needs_job_description: value })
        : jsonResponse(skills));
    render(<Dashboard />);
    const corpus = await screen.findByRole('region', { name: 'Operations snapshot' });
    for (const label of ['Retained Jobs', 'AI-eligible Jobs', 'Recorded enrichment'])
      expect(within(corpus).getByRole('article', { name: label }).querySelector('strong')).toHaveTextContent(/^Unavailable$/);
    expect(corpus.querySelector('.dashboard-pending-action strong')).toHaveTextContent(/^Unavailable$/);
    for (const label of ['Active AI runs', 'Failed AI Jobs', 'Manual Jobs awaiting AI', 'Needs job description'])
      expect(screen.getByRole('article', { name: label }).querySelector('strong')).toHaveTextContent(/^Unavailable$/);
    expect(screen.queryByRole('region', { name: 'Start a Job collection' })).not.toBeInTheDocument();
    expect(screen.queryByText('No failed Jobs.')).not.toBeInTheDocument();
    expect(screen.queryByText('No active AI runs.')).not.toBeInTheDocument();
  });

  it('does not offer fresh-empty guidance while its zero snapshot is pending or stale', async () => {
    const user = userEvent.setup(); let held = false, rejectOverview;
    globalThis.fetch = vi.fn(input => String(input).includes('/stats/overview')
      ? held ? new Promise((_, reject) => { rejectOverview = reject; }) : jsonResponse({ ...stats, total_jobs: 0 })
      : jsonResponse(String(input).includes('/ai/overview') ? aiOverview : skills));
    render(<Dashboard />);
    await screen.findByRole('region', { name: 'Start a Job collection' });
    held = true; await user.click(screen.getByRole('button', { name: 'Refresh', exact: true }));
    expect(screen.queryByRole('region', { name: 'Start a Job collection' })).not.toBeInTheDocument();
    await act(async () => rejectOverview(new Error('Overview refresh failed')));
    expect(screen.getByRole('article', { name: 'Retained Jobs' }).querySelector('strong')).toHaveTextContent(/^0$/);
    expect(screen.getByRole('alert')).toHaveTextContent('Operational overview is stale.');
    expect(screen.queryByRole('region', { name: 'Start a Job collection' })).not.toBeInTheDocument();
  });

  it('accepts explicit numeric strings without confusing historical failed attempts with current Jobs', async () => {
    globalThis.fetch = vi.fn(input => String(input).includes('/stats/overview')
      ? jsonResponse(Object.fromEntries(Object.keys(stats).map(key => [key, '0'])))
      : String(input).includes('/ai/overview')
        ? jsonResponse({ running_runs: '0', failed_items: '9', manual_pending_jobs: '0', needs_job_description: '0', last_completed_run: null })
        : jsonResponse({ ...skills, processed_total: 0, matched_job_total: 0, skills: [] }));
    render(<Dashboard />);
    await screen.findByRole('region', { name: 'Start a Job collection' });
    expect(screen.getByRole('article', { name: 'Retained Jobs' }).querySelector('strong')).toHaveTextContent(/^0$/);
    expect(screen.getByRole('article', { name: 'Active AI runs' })).toHaveTextContent('No active AI runs.');
    expect(screen.getByRole('article', { name: 'Failed AI attempts' }).querySelector('strong')).toHaveTextContent(/^9$/);
    expect(screen.queryByRole('article', { name: 'Failed AI Jobs' })).not.toBeInTheDocument();
  });

  it.each([null, [], 'invalid', 17])('retains the previous overview and GET recovery on structurally invalid payload %s', async payload => {
    const user = userEvent.setup(); let malformed = false;
    globalThis.fetch = vi.fn(input => String(input).includes('/stats/overview')
      ? jsonResponse(malformed ? payload : stats) : jsonResponse(String(input).includes('/ai/overview') ? aiOverview : skills));
    render(<Dashboard />);
    await screen.findByRole('region', { name: 'Operations snapshot' });
    malformed = true; await user.click(screen.getByRole('button', { name: 'Refresh', exact: true }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Operational overview response is unavailable.');
    expect(screen.getByRole('article', { name: 'Retained Jobs' }).querySelector('strong')).toHaveTextContent(/^12$/);
    expect(screen.getByRole('button', { name: 'Retry overview' })).toBeEnabled();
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
    expect(await screen.findByText("Retained Jobs")).toBeVisible();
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

  it("shows a readable recorded completion time while retaining run identity", async () => {
    const completedAt = "2026-07-18T12:05:00Z";
    globalThis.fetch = vi.fn((input) => {
      const url = String(input);
      if (url.includes("/stats/overview")) return jsonResponse(stats);
      if (url.includes("/ai/overview")) return jsonResponse({
        ...aiOverview,
        last_completed_run: { id: "run-readable", completed_at: completedAt },
      });
      return jsonResponse(skills);
    });

    render(<Dashboard />);
    const card = await screen.findByRole("article", { name: "Last completed AI run" });
    await waitFor(() => expect(card.querySelector("strong")).toHaveTextContent("18 Jul 2026"));
    expect(card).toHaveTextContent("Run run-readable. Recorded completion time from AI telemetry.");
  });

  it("keeps a run ID fallback and explains an invalid completion timestamp", async () => {
    globalThis.fetch = vi.fn((input) => {
      const url = String(input);
      if (url.includes("/stats/overview")) return jsonResponse(stats);
      if (url.includes("/ai/overview")) return jsonResponse({
        ...aiOverview,
        last_completed_run: { id: "run-invalid-time", completed_at: "not-a-date" },
      });
      return jsonResponse(skills);
    });

    render(<Dashboard />);
    const card = await screen.findByRole("article", { name: "Last completed AI run" });
    expect(card.querySelector("strong")).toHaveTextContent("run-invalid-time");
    expect(card).toHaveTextContent("Completion time is unavailable.");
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

    expect(await screen.findByText("Retained Jobs")).toBeInTheDocument();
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
      screen.getByRole("button", { name: "Browse retained Jobs matched to Python" }),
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
    expect(screen.getByText("Excludes Jobs already reserved for a run. Preview candidates in AI Enrichment before starting a run.")).toBeVisible();
    expect(screen.getByText(/2 retained Jobs are currently ineligible for AI enrichment\./)).toBeVisible();
  });

  it("explains overlapping recorded output and pending refreshes without inferring ready Jobs", async () => {
    const user = userEvent.setup();
    const onNavigateToAI = vi.fn();
    globalThis.fetch = vi.fn((input) => {
      if (String(input).includes("/stats/overview")) return jsonResponse({ ...stats, total_jobs: 20, ai_eligible_jobs: 20, eligible_enriched_jobs: 18, pending_enrichment: 20, ineligible_jobs: 0 });
      if (String(input).includes("/ai/overview")) return jsonResponse({ ...aiOverview, failed_jobs: 2 });
      return jsonResponse(skills);
    });
    render(<Dashboard onNavigateToAI={onNavigateToAI} />);
    const corpus = await screen.findByRole("region", { name: "Operations snapshot" });
    await waitFor(() => expect(within(corpus).getByRole("article", { name: "Recorded enrichment" })).toHaveTextContent("18 / 20"));
    expect(within(corpus).getByText(/Recorded enrichment and pending Jobs can overlap/)).toBeVisible();
    expect(within(corpus).getByText(/AI-eligible Jobs need initial enrichment or a refresh/)).toHaveTextContent("20");
    expect(screen.queryByText("AI coverage")).not.toBeInTheDocument();
    expect(screen.queryByText("Pending share")).not.toBeInTheDocument();
    const failed = screen.getByRole("article", { name: "Failed AI Jobs" });
    expect(failed).toHaveTextContent("Retained Jobs without recorded enrichment whose latest run attempt failed.");
    expect(failed).toHaveTextContent("Choose a run in the console to inspect its failed Jobs.");
    await user.click(screen.getByRole("button", { name: "Preview pending Jobs" }));
    await user.click(within(failed).getByRole("button", { name: "Open AI Enrichment" }));
    expect(onNavigateToAI).toHaveBeenCalledTimes(2);
    expect(globalThis.fetch).toHaveBeenCalledTimes(3);
  });

  it("honors an explicit empty eligible population despite historical enrichment", async () => {
    globalThis.fetch = vi.fn((input) => {
      if (String(input).includes("/stats/overview")) return jsonResponse({ ...stats, ai_eligible_jobs: 0, eligible_enriched_jobs: 0, enriched_jobs: 7, pending_enrichment: 0, ineligible_jobs: 12 });
      if (String(input).includes("/ai/overview")) return jsonResponse(aiOverview);
      return jsonResponse(skills);
    });
    render(<Dashboard />);
    expect(await screen.findByText("No AI-eligible Jobs are in the current corpus.")).toBeVisible();
    expect(screen.getByRole("article", { name: "AI-eligible Jobs" }).querySelector("strong")).toHaveTextContent(/^0$/);
    expect(screen.queryByRole("button", { name: "Preview pending Jobs" })).not.toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Recorded enrichment" })).toHaveTextContent("N/A");
  });

  it("does not invent an eligible denominator by adding overlapping legacy counts", async () => {
    globalThis.fetch = vi.fn((input) => {
      if (String(input).includes("/stats/overview")) return jsonResponse({ total_jobs: 20, enriched_jobs: 18, pending_enrichment: 20 });
      if (String(input).includes("/ai/overview")) return jsonResponse(aiOverview);
      return jsonResponse(skills);
    });
    render(<Dashboard />);
    const recorded = await screen.findByRole("article", { name: "Recorded enrichment" });
    expect(recorded).toHaveTextContent("Unavailable");
    expect(screen.getByRole("article", { name: "AI-eligible Jobs" })).toHaveTextContent("Unavailable");
    expect(screen.queryByText("18 / 38")).not.toBeInTheDocument();
    expect(screen.queryByText("No AI-eligible Jobs are in the current corpus.")).not.toBeInTheDocument();
  });

  it("labels legacy failed attempts separately from distinct current failed Jobs", async () => {
    globalThis.fetch = vi.fn((input) => {
      if (String(input).includes("/stats/overview")) return jsonResponse(stats);
      if (String(input).includes("/ai/overview")) return jsonResponse({ failed_items: 9, running_runs: 0, last_completed_run: null });
      return jsonResponse(skills);
    });
    render(<Dashboard />);
    const attempts = await screen.findByRole("article", { name: "Failed AI attempts" });
    expect(attempts).toHaveTextContent("9");
    expect(attempts).toHaveTextContent("Recorded failed run attempts; a Job may appear more than once.");
    expect(screen.queryByRole("article", { name: "Failed AI Jobs" })).not.toBeInTheDocument();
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
    await waitFor(() => {
      expect(within(readiness).getByRole("article", { name: "Manual Jobs awaiting AI" })).toHaveTextContent("2");
      expect(within(readiness).getByRole("article", { name: "Needs job description" })).toHaveTextContent("1");
    });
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
        screen.getByText("Refresh completed. Stale: Skills."),
      ).toBeInTheDocument();
    });
    expect(globalThis.fetch).toHaveBeenCalledTimes(6);
  });
});
