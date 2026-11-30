import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import FilterPanel from "./FilterPanel";

const EMPTY_FILTERS = {
  source_site: "",
  employment_type: "",
  employment_type_codes: [],
  subcategory_ids: [],
  industry: "",
  source_classification_ids: [],
  posted_date_from: "",
  posted_date_to: "",
  experience_years_from: "",
  experience_years_to: "",
};

function FilterPanelHarness({
  filterOptions = {},
  onFilterChange,
  onDatePresetChange = vi.fn(),
  initialFilters = EMPTY_FILTERS,
  datePreset = "any_time",
  isFacetsLoading = false,
}) {
  const [filters, setFilters] = useState(initialFilters);

  const handleFilterChange = (nextFilters) => {
    setFilters(nextFilters);
    onFilterChange(nextFilters);
  };

  return (
    <FilterPanel
      filters={filters}
      onFilterChange={handleFilterChange}
      onReset={vi.fn()}
      onDatePresetChange={onDatePresetChange}
      filterOptions={filterOptions}
      isLoading={false}
      isFacetsLoading={isFacetsLoading}
      datePreset={datePreset}
      validationError={null}
      pendingChangeCount={0}
    />
  );
}

describe("FilterPanel", () => {
  it("sets an open-ended five-year experience draft without applying it", async () => {
    const user = userEvent.setup();
    const onFilterChange = vi.fn();
    const initialFilters = { ...EMPTY_FILTERS, source_site: "manual" };

    render(<FilterPanelHarness initialFilters={initialFilters} onFilterChange={onFilterChange} />);

    const preset = screen.getByRole("button", { name: "At least 5 years", exact: true });
    expect(preset).toHaveAttribute("aria-pressed", "false");
    await user.click(preset);

    expect(onFilterChange).toHaveBeenLastCalledWith({
      ...initialFilters,
      experience_years_from: "5",
      experience_years_to: "",
    });
    expect(screen.getByLabelText("Job experience from")).toHaveValue(5);
    expect(screen.getByLabelText("Job experience to")).toHaveValue(null);
    expect(preset).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/changes unapplied draft filters/i)).toBeVisible();

    await user.clear(screen.getByLabelText("Job experience from"));
    await user.type(screen.getByLabelText("Job experience from"), "7");
    expect(screen.getByLabelText("Job experience from")).toHaveValue(7);
    expect(preset).toHaveAttribute("aria-pressed", "false");
  });

  it("makes custom date editing focus Date From without changing the selected preset or dates", async () => {
    const user = userEvent.setup();
    const onDatePresetChange = vi.fn();
    const dates = { ...EMPTY_FILTERS, posted_date_from: "2026-10-01", posted_date_to: "2026-10-08" };
    render(<FilterPanelHarness initialFilters={dates} datePreset="last_7_days" onDatePresetChange={onDatePresetChange} />);

    await user.click(screen.getByRole("button", { name: "Edit dates", exact: true }));

    expect(screen.getByLabelText("Date From")).toHaveFocus();
    expect(screen.getByLabelText("Date From")).toHaveValue("2026-10-01");
    expect(screen.getByLabelText("Date To")).toHaveValue("2026-10-08");
    expect(screen.getByRole("button", { name: "Last 7 days", exact: true })).toHaveAttribute("aria-pressed", "true");
    expect(onDatePresetChange).not.toHaveBeenCalled();
    expect(screen.getByText(/include both endpoints/i)).toBeVisible();
    expect(screen.getByText(/change unapplied draft filters/i)).toBeVisible();
    expect(screen.getByRole("button", { name: "Edit dates", exact: true })).not.toHaveAttribute("aria-pressed");
  });

  it("submits governed Employment Type codes as a multi-value filter", async () => {
    const user = userEvent.setup();
    const onFilterChange = vi.fn();

    render(
      <FilterPanelHarness
        onFilterChange={onFilterChange}
        filterOptions={{
          employment_types: [
            { id: "full_time", code: "full_time", label: "Full-time", count: 3, order: 10 },
            { id: "permanent", code: "permanent", label: "Permanent", count: 2, order: 20 },
          ],
          source_classifications: [],
          job_subcategories: [],
          industries: [],
        }}
      />,
    );

    const employmentType = screen.getByRole("button", {
      name: "Employment Type, 0 selected",
    });
    expect(employmentType).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Job Type")).not.toBeInTheDocument();
    expect(screen.queryByText("All Job Types")).not.toBeInTheDocument();

    await user.click(employmentType);
    await user.click(screen.getByRole("checkbox", { name: "Full-time (3 jobs)" }));
    await user.click(screen.getByRole("checkbox", { name: "Permanent (2 jobs)" }));

    expect(onFilterChange).toHaveBeenCalledWith({
      ...EMPTY_FILTERS,
      employment_type_codes: ["full_time", "permanent"],
    });
  });

  it("submits source-qualified Source Classification identities", async () => {
    const user = userEvent.setup();
    const onFilterChange = vi.fn();

    render(
      <FilterPanelHarness
        onFilterChange={onFilterChange}
        filterOptions={{
          employment_types: [],
          source_classifications: [
            {
              id: "jobsdb:6281",
              source: "jobsdb",
              label: "Information Technology",
              path: "Information Technology",
              parent_id: null,
              count: 8,
            },
            {
              id: "jobsdb:6287",
              source: "jobsdb",
              label: "Developers and Programmers",
              path: "Information Technology / Developers and Programmers",
              parent_id: "jobsdb:6281",
              count: 5,
            },
          ],
          job_subcategories: [],
          industries: [],
        }}
      />,
    );

    await user.click(screen.getByRole("button", {
      name: "Source Classification Paths, 0 selected",
    }));
    await user.type(
      screen.getByRole("searchbox", { name: "Search Source Classification Paths" }),
      "programmers",
    );
    await user.click(screen.getByRole("checkbox", {
      name: "JobsDB · Information Technology / Developers and Programmers (5 jobs)",
    }));

    expect(onFilterChange).toHaveBeenLastCalledWith({
      ...EMPTY_FILTERS,
      source_classification_ids: ["jobsdb:6287"],
    });
  });

  it.each([
    ["Source Classification Paths", "JobsDB · Information Technology", "jobsdb:6281"],
    ["Employment Type", "Full-time", "full_time"],
  ])("recovers a no-match %s search without changing selected draft criteria", async (title, label) => {
    const user = userEvent.setup();
    const onFilterChange = vi.fn();
    render(<FilterPanelHarness onFilterChange={onFilterChange} filterOptions={{
      employment_types: [{ id: "full_time", code: "full_time", label: "Full-time", count: 3 }],
      source_classifications: [{ id: "jobsdb:6281", source: "jobsdb", label: "Information Technology", parent_id: null, count: 8 }],
    }} />);
    await user.click(screen.getByRole("button", { name: `${title}, 0 selected` }));
    await user.click(screen.getByRole("checkbox", { name: `${label} (${title === "Employment Type" ? 3 : 8} jobs)` }));
    const selection = onFilterChange.mock.lastCall[0];
    onFilterChange.mockClear();
    const search = screen.getByRole("searchbox", { name: `Search ${title}` });
    await user.type(search, "no such option");
    expect(screen.getByRole("status", { name: `${title} search results` })).toHaveTextContent('No matching options for “no such option”. Clear or change this search.');
    expect(screen.getByRole("button", { name: `${title}, 1 selected` })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: `Remove ${label} from ${title}` })).toBeEnabled();
    await user.clear(search);
    expect(screen.queryByRole("status", { name: `${title} search results` })).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: `${label} (${title === "Employment Type" ? 3 : 8} jobs)` })).toBeChecked();
    expect(onFilterChange).not.toHaveBeenCalled();
    expect(selection).toMatchObject(title === "Employment Type" ? { employment_type_codes: ["full_time"] } : { source_classification_ids: ["jobsdb:6281"] });
  });

  it("does not present a stale disabled selector as a successful no-match search", async () => {
    const user = userEvent.setup();
    const props = { onFilterChange: vi.fn(), filterOptions: { employment_types: [{ id: "full_time", code: "full_time", label: "Full-time", count: 3 }] } };
    const { rerender } = render(<FilterPanelHarness {...props} />);
    await user.click(screen.getByRole("button", { name: "Employment Type, 0 selected" }));
    await user.type(screen.getByRole("searchbox", { name: "Search Employment Type" }), "no match");
    expect(screen.getByRole("status", { name: "Employment Type search results" })).toBeVisible();
    rerender(<FilterPanelHarness {...props} isFacetsLoading />);
    expect(screen.queryByRole("status", { name: "Employment Type search results" })).not.toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Search Employment Type" })).toBeDisabled();
    expect(screen.getByRole("status", { name: "Refreshing filter counts" })).toBeVisible();
  });

  it("uses actual facet IDs as governed Employment codes and retains selected zero-count removal", async () => {
    const user = userEvent.setup();
    const onFilterChange = vi.fn();
    const options = [
      { id: "full_time", label: "Full-time", count: 3, order: 1 },
      { id: "permanent", label: "Permanent", count: 0, order: 3 },
    ];
    const { rerender } = render(<FilterPanelHarness onFilterChange={onFilterChange} filterOptions={{ employment_types: options }} />);
    await user.click(screen.getByRole("button", { name: "Employment Type, 0 selected" }));
    await user.click(screen.getByRole("checkbox", { name: "Full-time (3 jobs)" }));
    expect(onFilterChange).toHaveBeenLastCalledWith({ ...EMPTY_FILTERS, employment_type_codes: ["full_time"] });
    expect(screen.getByRole("checkbox", { name: "Permanent (0 jobs)" })).toBeDisabled();
    rerender(<FilterPanelHarness onFilterChange={onFilterChange} filterOptions={{ employment_types: options.map(option => ({ ...option, count: 0 })) }} />);
    expect(screen.getByRole("checkbox", { name: "Full-time (0 jobs)" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Full-time (0 jobs)" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Remove Full-time from Employment Type" }));
    expect(onFilterChange).toHaveBeenLastCalledWith({ ...EMPTY_FILTERS, employment_type_codes: [] });
  });

});
