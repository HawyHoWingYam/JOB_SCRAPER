import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import SkillChart from "./SkillChart";

const skillData = {
  processed_total: 100,
  matched_job_total: 72,
  match_coverage: 72,
  skills: [
    {
      code: "python",
      name: "Python",
      category: "Backend",
      count: 40,
      prevalence: 40,
      dashboard_bucket: "Backend",
    },
    {
      code: "java",
      name: "Java",
      category: "Backend",
      count: 30,
      prevalence: 30,
      dashboard_bucket: "Backend",
    },
    {
      code: "node",
      name: "Node.js",
      category: "Backend",
      count: 20,
      prevalence: 20,
      dashboard_bucket: "Backend",
    },
    {
      code: "dotnet",
      name: ".NET",
      category: "Backend",
      count: 15,
      prevalence: 15,
      dashboard_bucket: "Backend",
    },
    {
      code: "go",
      name: "Go",
      category: "Backend",
      count: 10,
      prevalence: 10,
      dashboard_bucket: "Backend",
    },
    {
      code: "uat",
      name: "User Acceptance Testing",
      category: "Product & Delivery",
      count: 8,
      prevalence: 8,
      dashboard_bucket: "Product & Delivery",
    },
    {
      code: "hidden",
      name: "Hidden Legacy",
      category: "Other",
      count: 99,
      prevalence: 99,
      dashboard_bucket: null,
    },
  ],
};

describe("SkillChart", () => {
  it("shows canonical coverage, prevalence, truthful visible counts, and expansion", async () => {
    const user = userEvent.setup();
    const onSelectSkill = vi.fn();
    render(<SkillChart data={skillData} onSelectSkill={onSelectSkill} />);

    expect(
      screen.getByRole("heading", { name: "Top Matched Canonical Skills" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Canonical Skill Match Coverage"),
    ).toBeInTheDocument();
    expect(screen.getByText("72%")).toBeInTheDocument();
    expect(screen.getByText("5 of 6 visible")).toBeInTheDocument();
    expect(screen.queryByText("Go")).not.toBeInTheDocument();
    expect(screen.getByText("40 enriched Jobs · 40%")).toBeVisible();
    const browse = screen.getByRole("button", { name: "Browse retained Jobs matched to Python" });
    expect(browse).toHaveAccessibleDescription(/40 enriched Jobs · 40%.*all retained Jobs with that match.*result total may differ/);
    await user.click(browse);
    expect(onSelectSkill).toHaveBeenCalledWith(skillData.skills[0]);

    const expand = screen.getByRole("button", { name: "Show 1 more" });
    expect(expand).toHaveAttribute("aria-expanded", "false");
    await user.click(expand);

    expect(screen.getByText("Go")).toBeVisible();
    expect(screen.getByText("6 returned")).toBeInTheDocument();
    expect(screen.queryByText("Hidden Legacy")).not.toBeInTheDocument();
  });

  it("preserves dynamic backend-owned buckets after preferred buckets", () => {
    render(<SkillChart data={skillData} />);

    expect(
      screen
        .getAllByRole("heading", { level: 4 })
        .map((heading) => heading.textContent),
    ).toEqual(["Backend", "Product & Delivery"]);
  });

  it("preserves backend ranking order and exposes accessible values", () => {
    const rankedData = {
      ...skillData,
      skills: [
        {
          code: "z-first",
          name: "Backend First",
          category: "Backend",
          count: 10,
          prevalence: 10,
          dashboard_bucket: "Backend",
        },
        {
          code: "a-second",
          name: "Backend Second",
          category: "Backend",
          count: 10,
          prevalence: 10,
          dashboard_bucket: "Backend",
        },
      ],
    };

    render(<SkillChart data={rankedData} loading />);

    expect(
      screen.getByRole("button", {
        name: "Browse retained Jobs matched to Backend First",
      }),
    ).toBeInTheDocument();
    const skillButtons = screen.getAllByRole("button", {
      name: /Jobs matched to Backend/,
    });
    expect(skillButtons.map((button) => button.textContent)).toEqual([
      "Backend First10 enriched Jobs · 10%",
      "Backend Second10 enriched Jobs · 10%",
    ]);
    expect(
      screen.getByLabelText("2 returned Skills in Backend"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("status", {
        name: "",
      }),
    ).toHaveTextContent("Refreshing matched canonical Skills");
  });

  it("renders an accessible empty error state and retry", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(<SkillChart error="HTTP 500" onRetry={onRetry} />);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Skills data is unavailable.",
    );
    await user.click(screen.getByRole("button", { name: "Retry skills" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it.each([undefined, null, "", " ", false, [], -1, 1.5, Infinity, "Infinity"])("keeps invalid scalar %s unavailable while retaining canonical drilldown", async value => {
    const onSelectSkill = vi.fn();
    const row = { ...skillData.skills[0], count: value, prevalence: value };
    render(<SkillChart data={{ ...skillData, processed_total: value, matched_job_total: value, match_coverage: value, skills: [row] }} onSelectSkill={onSelectSkill} />);
    expect(document.querySelector('.skill-chart-summary-grid strong')).toHaveTextContent('Unavailable');
    expect(screen.getByText('The matched or successfully enriched Job count is unavailable.')).toBeVisible();
    expect(screen.getByText('Enriched Job count unavailable · Prevalence unavailable')).toBeVisible();
    const browse = screen.getByRole('button', { name: 'Browse retained Jobs matched to Python' });
    expect(browse).toHaveAccessibleDescription(/Enriched Job count unavailable.*all retained Jobs with that match/);
    await userEvent.setup().click(browse);
    expect(onSelectSkill).toHaveBeenCalledWith(row);
    expect(screen.queryByText('0%')).not.toBeInTheDocument();
  });

  it.each([101, -1, 1.5, null, false])('does not invent coverage or prevalence for invalid percent %s', value => {
    render(<SkillChart data={{ ...skillData, match_coverage: value, skills: [{ ...skillData.skills[0], prevalence: value }] }} />);
    expect(document.querySelector('.skill-chart-summary-grid strong')).toHaveTextContent('Unavailable');
    expect(screen.getByText('40 enriched Jobs · Prevalence unavailable')).toBeVisible();
    expect(screen.getByText('72 of 100 successfully enriched Jobs have at least one match.')).toBeVisible();
  });

  it('preserves supplied numeric-string zero without deriving percentages from counts', () => {
    render(<SkillChart data={{ processed_total: '100', matched_job_total: '0', match_coverage: '0', skills: [{ ...skillData.skills[0], count: '0', prevalence: '0' }] }} />);
    expect(document.querySelector('.skill-chart-summary-grid strong')).toHaveTextContent(/^0%$/);
    expect(screen.getByText('0 enriched Jobs · 0%')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Browse retained Jobs matched to Python' })).toHaveAccessibleDescription(/0 enriched Jobs · 0%.*result total may differ/);
  });

  it('shows no enriched denominator as N/A and an explicit empty returned view', () => {
    render(<SkillChart data={{ processed_total: 0, matched_job_total: 0, match_coverage: 0, skills: [] }} />);
    expect(screen.getByText('N/A')).toBeVisible();
    expect(screen.getByText('No successfully enriched Jobs are in this corpus.')).toBeVisible();
    expect(screen.getByText('No ranked canonical Skills returned for this view.')).toBeVisible();
    expect(screen.queryByText('0%')).not.toBeInTheDocument();
  });

  it('does not describe an empty returned view as zero global matches', () => {
    render(<SkillChart data={{ ...skillData, skills: [] }} />);
    expect(screen.getByText('72%')).toBeVisible();
    expect(screen.getByText('No ranked canonical Skills returned for this view.')).toBeVisible();
    expect(screen.queryByText('No matched canonical Skills yet.')).not.toBeInTheDocument();
  });

  it('distinguishes intentionally omitted null buckets from an empty list', () => {
    render(<SkillChart data={{ ...skillData, skills: [skillData.skills.at(-1)] }} />);
    expect(screen.getByText('No dashboard Skill groups in this response.')).toBeVisible();
    expect(screen.queryByText('No ranked canonical Skills returned for this view.')).not.toBeInTheDocument();
    expect(screen.queryByText('Hidden Legacy')).not.toBeInTheDocument();
  });

  it.each([[], {}, { skills: {} }, { skills: 'invalid' }, { skills: [null] },
    { skills: [{ ...skillData.skills[0], code: ' ' }] },
    { skills: [{ ...skillData.skills[0], name: '' }] },
    { skills: [{ ...skillData.skills[0], dashboard_bucket: undefined }] },
  ])('renders malformed snapshot %j as an unavailable read without crashing or claiming empty', data => {
    render(<SkillChart data={data} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Skills data is unavailable.');
    expect(screen.getByRole('button', { name: 'Retry skills' })).toBeVisible();
    expect(screen.queryByText(/No (ranked|matched) canonical Skills/)).not.toBeInTheDocument();
    expect(document.querySelector('.skill-chart-summary-grid')).not.toBeInTheDocument();
  });

});
