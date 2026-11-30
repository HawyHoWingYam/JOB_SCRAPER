import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OfferTodayKeywordPacksPage from "./OfferTodayKeywordPacksPage";
import * as api from "../../api/offertodayKeywordPacks";

vi.mock("../../api/offertodayKeywordPacks", () => ({
  fetchOfferTodayKeywordPacks: vi.fn(),
  previewOfferTodayKeywordPacksCsv: vi.fn(),
  confirmOfferTodayKeywordPacksCsv: vi.fn(),
  downloadOfferTodayKeywordPacksCsv: vi.fn(),
}));

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
const base = {
  items: [
    {
      id: "python",
      classification_id: "offertoday:118000",
      classification_label: "Information Technology",
      keyword: "Python",
      enabled: true,
      notes: "Original notes",
    },
  ],
};
const current = {
  items: [
    ...base.items,
    { ...base.items[0], id: "go", keyword: "Go", notes: "New authored note" },
  ],
};
const review = {
  valid: true,
  confirmation_token: "reviewed-token",
  csv_hash: "reviewed-hash",
  resulting_enabled_counts: { "offertoday:118000": 2 },
  diff: [
    {
      row: 2,
      action: "add",
      classification_id: "offertoday:118000",
      keyword: "Go",
      normalized_keyword: "go",
      enabled: true,
      notes: "New authored note",
    },
  ],
};

async function upload(text = Promise.resolve("file-text")) {
  const file = new File(["file-text"], "keywords.csv", { type: "text/csv" });
  Object.defineProperty(file, "text", { value: () => text });
  fireEvent.change(screen.getByLabelText("Upload CSV to preview"), {
    target: { files: [file] },
  });
  await waitFor(() =>
    expect(api.previewOfferTodayKeywordPacksCsv).toHaveBeenCalled(),
  );
  await screen.findByRole("button", { name: "Confirm and apply" });
}

beforeEach(() => {
  vi.resetAllMocks();
  window.history.replaceState(null, "", "#offertoday-keywords");
  api.fetchOfferTodayKeywordPacks.mockResolvedValue(base);
  api.previewOfferTodayKeywordPacksCsv.mockResolvedValue(review);
  api.confirmOfferTodayKeywordPacksCsv.mockResolvedValue({
    added: 1,
    updated: 0,
    disabled: 0,
    csv_hash: "reviewed-hash",
    resulting_enabled_counts: { "offertoday:118000": 2 },
  });
  vi.stubGlobal("URL", {
    createObjectURL: vi.fn(() => "blob:keyword"),
    revokeObjectURL: vi.fn(),
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("keyword request ownership and independent recovery", () => {
  it.each(["initial", "refresh"])("diagnostics: copies the %s catalog ID and clears it on its own retry", async phase => {
    const user = userEvent.setup(), copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    const error = Object.assign(new Error("Catalog diagnostic failure"), { requestId: "catalog-" + phase });
    if (phase === "initial") api.fetchOfferTodayKeywordPacks.mockRejectedValueOnce(error);
    else api.fetchOfferTodayKeywordPacks.mockResolvedValueOnce(base).mockRejectedValueOnce(error);
    render(<OfferTodayKeywordPacksPage />);
    if (phase === "refresh") {
      await screen.findByRole("cell", { name: "Python", exact: true });
      await user.click(screen.getByRole("button", { name: "Refresh catalog" }));
    }
    await screen.findByText(error.requestId);
    const region = screen.getByRole("region", { name: "Catalog read state" });
    expect(within(region).getByRole("alert", { name: "Keyword catalog read" })).toHaveTextContent(error.message);
    const before = api.fetchOfferTodayKeywordPacks.mock.calls.length;
    await user.click(within(region).getByRole("button", { name: "Copy diagnostic ID" }));
    expect(copy).toHaveBeenCalledWith(error.requestId);
    expect(api.fetchOfferTodayKeywordPacks).toHaveBeenCalledTimes(before);
    await user.click(screen.getByRole("button", { name: phase === "initial" ? "Retry loading" : "Retry catalog read" }));
    await screen.findByRole("cell", { name: "Python", exact: true });
    expect(screen.queryByText(error.requestId)).not.toBeInTheDocument();
    expect(within(region).queryByText("Copied")).not.toBeInTheDocument();
    expect(api.previewOfferTodayKeywordPacksCsv).not.toHaveBeenCalled();
    expect(api.confirmOfferTodayKeywordPacksCsv).not.toHaveBeenCalled();
  });

  it.each(["catalog", "download"])("diagnostics: %s recovery preserves the other owner's ID and copy state", async first => {
    const user = userEvent.setup(), copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    api.fetchOfferTodayKeywordPacks.mockResolvedValueOnce(base).mockRejectedValueOnce(
      Object.assign(new Error("Catalog failed"), { requestId: "catalog-coexisting" })).mockResolvedValueOnce(base);
    api.downloadOfferTodayKeywordPacksCsv.mockRejectedValueOnce(
      Object.assign(new Error("CSV failed"), { requestId: "csv-coexisting" })).mockResolvedValueOnce(new Blob(["current"]));
    render(<OfferTodayKeywordPacksPage />);
    await screen.findByRole("cell", { name: "Python", exact: true });
    await user.type(screen.getByRole("textbox", { name: "Filter keywords" }), "Python");
    await user.click(screen.getByRole("button", { name: "Refresh catalog" }));
    await screen.findByText("catalog-coexisting");
    await user.click(screen.getByRole("button", { name: "Download CSV", exact: true }));
    await screen.findByText("csv-coexisting");
    const catalog = screen.getByRole("region", { name: "Catalog read state" });
    const csv = screen.getByRole("region", { name: "CSV download" });
    const readCalls = api.fetchOfferTodayKeywordPacks.mock.calls.length, csvCalls = api.downloadOfferTodayKeywordPacksCsv.mock.calls.length;
    await user.click(within(catalog).getByRole("button", { name: "Copy diagnostic ID" }));
    await user.click(within(csv).getByRole("button", { name: "Copy diagnostic ID" }));
    expect(copy.mock.calls.map(([id]) => id)).toEqual(["catalog-coexisting", "csv-coexisting"]);
    expect(api.fetchOfferTodayKeywordPacks).toHaveBeenCalledTimes(readCalls);
    expect(api.downloadOfferTodayKeywordPacksCsv).toHaveBeenCalledTimes(csvCalls);
    await user.click(screen.getByRole("button", { name: first === "catalog" ? "Retry catalog read" : "Retry CSV download" }));
    await waitFor(() => expect(screen.queryByText(first === "catalog" ? "catalog-coexisting" : "csv-coexisting")).not.toBeInTheDocument());
    const other = first === "catalog" ? csv : catalog;
    expect(within(other).getByText(first === "catalog" ? "csv-coexisting" : "catalog-coexisting")).toBeInTheDocument();
    expect(within(other).getByText("Copied")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: first === "catalog" ? "Retry CSV download" : "Retry catalog read" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Copy diagnostic ID" })).not.toBeInTheDocument());
    expect(screen.getByRole("textbox", { name: "Filter keywords" })).toHaveValue("Python");
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(api.previewOfferTodayKeywordPacksCsv).not.toHaveBeenCalled();
    expect(api.confirmOfferTodayKeywordPacksCsv).not.toHaveBeenCalled();
  });

  it("diagnostics: replacing an ID clears its prior copy feedback", async () => {
    const user = userEvent.setup(), copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    api.fetchOfferTodayKeywordPacks.mockRejectedValueOnce(
      Object.assign(new Error("First read failed"), { requestId: "catalog-first" })).mockRejectedValueOnce(
      Object.assign(new Error("Second read failed"), { requestId: "catalog-second" }));
    render(<OfferTodayKeywordPacksPage />);
    await screen.findByText("catalog-first");
    await user.click(screen.getByRole("button", { name: "Copy diagnostic ID" }));
    await screen.findByText("Copied");
    await user.click(screen.getByRole("button", { name: "Retry loading" }));
    await screen.findByText("catalog-second");
    expect(screen.queryByText("catalog-first")).not.toBeInTheDocument();
    expect(screen.queryByText("Copied")).not.toBeInTheDocument();
    const button = screen.getByRole("button", { name: "Copy diagnostic ID" });
    button.focus(); await user.keyboard("{Enter}");
    expect(copy.mock.calls.map(([id]) => id)).toEqual(["catalog-first", "catalog-second"]);
  });

  it("diagnostics: timeout retains its CSV wording and supplied request ID", async () => {
    const user = userEvent.setup(), copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    api.downloadOfferTodayKeywordPacksCsv.mockRejectedValueOnce(
      Object.assign(new Error("Internal timeout"), { code: "REQUEST_TIMEOUT", requestId: "csv-timeout" }));
    render(<OfferTodayKeywordPacksPage />);
    await user.click(screen.getByRole("button", { name: "Download CSV", exact: true }));
    await screen.findByText("csv-timeout");
    expect(screen.getByRole("alert", { name: "Keyword CSV download" })).toHaveTextContent("CSV download timed out after 60 seconds. Retry the download.");
    await user.click(screen.getByRole("button", { name: "Copy diagnostic ID" }));
    expect(copy).toHaveBeenCalledWith("csv-timeout");
    expect(api.downloadOfferTodayKeywordPacksCsv).toHaveBeenCalledTimes(1);
  });

  it.each(["preview", "stale", "unknown", "known"])("diagnostics: copies %s command errors without replaying the command", async phase => {
    const user = userEvent.setup(), copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    const error = Object.assign(new Error("Command diagnostic failure"), { requestId: "command-" + phase,
      status: phase === "unknown" ? 503 : phase === "stale" ? 409 : 422,
      code: phase === "stale" ? "KEYWORD_CSV_REVIEW_STALE" : null });
    if (phase === "preview") api.previewOfferTodayKeywordPacksCsv.mockRejectedValueOnce(error);
    else api.confirmOfferTodayKeywordPacksCsv.mockRejectedValueOnce(error);
    render(<OfferTodayKeywordPacksPage />);
    await screen.findByRole("cell", { name: "Python", exact: true });
    if (phase === "preview") {
      const file = new File(["csv"], "keywords.csv", { type: "text/csv" });
      Object.defineProperty(file, "text", { value: async () => "csv" });
      fireEvent.change(screen.getByLabelText("Upload CSV to preview"), { target: { files: [file] } });
    } else {
      await upload();
      await user.click(screen.getByRole("button", { name: "Confirm and apply" }));
    }
    await screen.findByText(error.requestId);
    const alert = screen.getByRole("alert", { name: "CSV review and confirmation" });
    if (phase === "unknown") expect(alert).toHaveTextContent("Changes may have been applied.");
    else if (phase === "stale") expect(alert).toHaveTextContent("This CSV review is no longer current.");
    else expect(alert).toHaveTextContent(error.message);
    const previews = api.previewOfferTodayKeywordPacksCsv.mock.calls.length, confirms = api.confirmOfferTodayKeywordPacksCsv.mock.calls.length;
    await user.click(within(alert).getByRole("button", { name: "Copy diagnostic ID" }));
    expect(copy).toHaveBeenCalledWith(error.requestId);
    expect(api.previewOfferTodayKeywordPacksCsv).toHaveBeenCalledTimes(previews);
    expect(api.confirmOfferTodayKeywordPacksCsv).toHaveBeenCalledTimes(confirms);
    if (phase === "unknown" || phase === "stale")
      expect(screen.getByRole("button", { name: "Confirm and apply" })).toBeDisabled();
    if (phase === "unknown") {
      await user.click(screen.getByRole("button", { name: "Check current catalog" }));
      await waitFor(() => expect(api.fetchOfferTodayKeywordPacks).toHaveBeenCalledTimes(2));
      expect(screen.getByText(error.requestId)).toBeInTheDocument();
      expect(api.confirmOfferTodayKeywordPacksCsv).toHaveBeenCalledTimes(confirms);
    }
  });

  it("diagnostics: plain errors have no invented ID or copy action", async () => {
    const user = userEvent.setup();
    api.fetchOfferTodayKeywordPacks.mockRejectedValueOnce(new Error("Plain catalog failure"));
    api.downloadOfferTodayKeywordPacksCsv.mockRejectedValueOnce(new Error("Plain CSV failure"));
    render(<OfferTodayKeywordPacksPage />);
    await screen.findByText("Plain catalog failure");
    await user.click(screen.getByRole("button", { name: "Download CSV", exact: true }));
    await screen.findByText("Plain CSV failure");
    expect(screen.queryByText(/Diagnostic ID:/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copy diagnostic ID" })).not.toBeInTheDocument();
  });

  it.each(["#add-job", "#offertoday-keywords?view=changed"].flatMap(hash =>
    ["success", "failure"].map(outcome => [hash, outcome])))(
    "download navigation: ignores late %s %s before hash notification",
    async (nextHash, outcome) => {
      const pending = deferred();
      api.downloadOfferTodayKeywordPacksCsv.mockReturnValueOnce(pending.promise);
      render(<OfferTodayKeywordPacksPage />);
      await screen.findByRole("cell", { name: "Python", exact: true });
      const add = vi.spyOn(window, "addEventListener"), remove = vi.spyOn(window, "removeEventListener");
      fireEvent.click(screen.getByRole("button", { name: "Download CSV", exact: true }));
      const signal = api.downloadOfferTodayKeywordPacksCsv.mock.calls[0][0].signal;
      const listener = add.mock.calls.find(([event]) => event === "hashchange")?.[1];
      window.history.replaceState(null, "", nextHash);
      await act(async () => outcome === "success"
        ? pending.resolve(new Blob(["obsolete CSV"]))
        : pending.reject(new Error("Obsolete CSV failure")));
      expect(URL.createObjectURL).not.toHaveBeenCalled();
      expect(screen.queryByText("CSV prepared; browser download requested.")).not.toBeInTheDocument();
      expect(screen.queryByText("Obsolete CSV failure")).not.toBeInTheDocument();
      expect(screen.queryByText("CSV download cancelled.")).not.toBeInTheDocument();
      expect(signal.aborted).toBe(true);
      expect(listener).toEqual(expect.any(Function));
      expect(remove).toHaveBeenCalledWith("hashchange", listener);
      expect(window.location.hash).toBe(nextHash);
    },
  );

  it.each(["success", "failure"])(
    "download navigation: return cannot revive old %s or settle a newer download",
    async outcome => {
      const first = deferred(), second = deferred();
      api.downloadOfferTodayKeywordPacksCsv.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
      render(<OfferTodayKeywordPacksPage />);
      await screen.findByRole("cell", { name: "Python", exact: true });
      const filter = screen.getByRole("textbox", { name: "Filter keywords" });
      fireEvent.change(filter, { target: { value: "Python" } });
      const add = vi.spyOn(window, "addEventListener"), remove = vi.spyOn(window, "removeEventListener");
      try {
        fireEvent.click(screen.getByRole("button", { name: "Download CSV", exact: true }));
        const signal = api.downloadOfferTodayKeywordPacksCsv.mock.calls[0][0].signal;
        const listener = add.mock.calls.find(([event]) => event === "hashchange")?.[1];
        window.history.replaceState(null, "", "#add-job");
        act(() => fireEvent(window, new HashChangeEvent("hashchange")));
        expect(signal.aborted).toBe(true);
        expect(remove).toHaveBeenCalledWith("hashchange", listener);
        expect(screen.queryByText("CSV download cancelled.")).not.toBeInTheDocument();
        window.history.replaceState(null, "", "#offertoday-keywords");
        fireEvent.click(screen.getByRole("button", { name: "Download CSV", exact: true }));
        expect(api.downloadOfferTodayKeywordPacksCsv).toHaveBeenCalledTimes(2);
        await act(async () => outcome === "success"
          ? first.resolve(new Blob(["obsolete CSV"]))
          : first.reject(new Error("Obsolete CSV failure")));
        expect(URL.createObjectURL).not.toHaveBeenCalled();
        expect(screen.getByRole("button", { name: "Preparing CSV…", exact: true })).toBeDisabled();
        expect(filter).toHaveValue("Python");
        expect(api.fetchOfferTodayKeywordPacks).toHaveBeenCalledTimes(1);
        await act(async () => second.resolve(new Blob(["current CSV"])));
        expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
        expect(screen.getByText("CSV prepared; browser download requested.")).toBeInTheDocument();
        for (const [, owned] of add.mock.calls.filter(([event]) => event === "hashchange"))
          expect(remove).toHaveBeenCalledWith("hashchange", owned);
      } finally {
        await act(async () => {
          first.resolve(new Blob(["cleanup"]));
          second.resolve(new Blob(["cleanup"]));
        });
      }
    },
  );

  it("shows true empty only after a successful read and preserves it as stale during failed refresh", async () => {
    api.fetchOfferTodayKeywordPacks
      .mockResolvedValueOnce({ items: [] })
      .mockRejectedValueOnce(new Error("Refresh offline"));
    render(<OfferTodayKeywordPacksPage />);
    await screen.findByText("No matching keywords. Try a different filter.");
    fireEvent.click(screen.getByRole("button", { name: "Refresh catalog" }));
    await screen.findByText("Refresh offline");
    expect(
      screen.getByText(
        "No matching keywords in the last successfully loaded catalog.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("No matching keywords. Try a different filter."),
    ).not.toBeInTheDocument();
  });

  it.each(["preview", "confirm"])(
    "aborts a pending %s POST on exit and ignores its late receipt",
    async (phase) => {
      const pending = deferred();
      if (phase === "preview")
        api.previewOfferTodayKeywordPacksCsv.mockReturnValueOnce(
          pending.promise,
        );
      else
        api.confirmOfferTodayKeywordPacksCsv.mockReturnValueOnce(
          pending.promise,
        );
      const view = render(<OfferTodayKeywordPacksPage />);
      await screen.findByRole("cell", { name: "Python", exact: true });
      if (phase === "preview") {
        const file = new File(["csv"], "keywords.csv", { type: "text/csv" });
        Object.defineProperty(file, "text", { value: async () => "csv" });
        fireEvent.change(screen.getByLabelText("Upload CSV to preview"), {
          target: { files: [file] },
        });
        await waitFor(() =>
          expect(api.previewOfferTodayKeywordPacksCsv).toHaveBeenCalledTimes(1),
        );
      } else {
        await upload();
        fireEvent.click(
          screen.getByRole("button", { name: "Confirm and apply" }),
        );
        await waitFor(() =>
          expect(api.confirmOfferTodayKeywordPacksCsv).toHaveBeenCalledTimes(1),
        );
      }
      const command =
        phase === "preview"
          ? api.previewOfferTodayKeywordPacksCsv
          : api.confirmOfferTodayKeywordPacksCsv;
      view.unmount();
      expect(command.mock.calls[0][1].signal.aborted).toBe(true);
      await act(async () => pending.resolve(review));
      expect(api.fetchOfferTodayKeywordPacks).toHaveBeenCalledTimes(1);
      expect(URL.createObjectURL).not.toHaveBeenCalled();
    },
  );
  it("invalidates a pre-command read when confirmation is unknown, so it cannot claim a current catalog", async () => {
    const oldRead = deferred();
    api.fetchOfferTodayKeywordPacks
      .mockReturnValueOnce(oldRead.promise)
      .mockResolvedValueOnce(current);
    api.confirmOfferTodayKeywordPacksCsv.mockRejectedValueOnce(
      Object.assign(new Error("Lost receipt"), { status: 503 }),
    );
    render(<OfferTodayKeywordPacksPage />);
    await upload();
    fireEvent.click(screen.getByRole("button", { name: "Confirm and apply" }));
    await screen.findByText(/Changes may have been applied/);
    expect(
      api.fetchOfferTodayKeywordPacks.mock.calls[0][0].signal.aborted,
    ).toBe(true);
    await act(async () => oldRead.resolve(base));
    expect(
      screen.queryByRole("cell", { name: "Python", exact: true }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("No matching keywords. Try a different filter."),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Check current catalog" }),
    );
    await screen.findByRole("cell", { name: "Go", exact: true });
    expect(api.confirmOfferTodayKeywordPacksCsv).toHaveBeenCalledTimes(1);
  });
  it("keeps accepted confirmation and retained rows through read failure, then recovers by GET alone", async () => {
    api.fetchOfferTodayKeywordPacks
      .mockResolvedValueOnce(base)
      .mockRejectedValueOnce(new Error("Catalog read offline"))
      .mockResolvedValueOnce(current);
    render(<OfferTodayKeywordPacksPage />);
    await screen.findByRole("cell", { name: "Python", exact: true });
    await upload();
    fireEvent.click(screen.getByRole("button", { name: "Confirm and apply" }));
    await screen.findByText("Keyword changes applied successfully.");
    const retry = await screen.findByRole("button", {
      name: "Retry catalog read",
    });
    expect(
      screen.getByRole("cell", { name: "Python", exact: true }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "Catalog read state" }),
    ).toHaveTextContent("last successfully loaded catalog");
    fireEvent.click(retry);
    await screen.findByRole("cell", { name: "Go", exact: true });
    expect(api.confirmOfferTodayKeywordPacksCsv).toHaveBeenCalledTimes(1);
    expect(api.previewOfferTodayKeywordPacksCsv).toHaveBeenCalledTimes(1);
    expect(api.fetchOfferTodayKeywordPacks).toHaveBeenCalledTimes(3);
  });

  it("retains an initial unknown read failure while a CSV download is pending", async () => {
    api.fetchOfferTodayKeywordPacks.mockRejectedValueOnce(
      new Error("Catalog unavailable"),
    );
    const pending = deferred();
    api.downloadOfferTodayKeywordPacksCsv.mockReturnValueOnce(pending.promise);
    render(<OfferTodayKeywordPacksPage />);
    await screen.findByText("Catalog unavailable");
    fireEvent.click(
      screen.getByRole("button", { name: "Download CSV", exact: true }),
    );
    expect(screen.getByText("Catalog unavailable")).toBeInTheDocument();
    expect(
      screen.queryByText("No matching keywords. Try a different filter."),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Preparing CSV…", exact: true }),
    ).toBeDisabled();
    await act(async () => pending.resolve(new Blob(["actual-csv"])));
    expect(screen.getByText("Catalog unavailable")).toBeInTheDocument();
  });

  it("keeps rejected-command feedback and proposed notes through an independent download failure", async () => {
    api.confirmOfferTodayKeywordPacksCsv.mockRejectedValueOnce(
      Object.assign(new Error("Classification unavailable"), { status: 422 }),
    );
    api.downloadOfferTodayKeywordPacksCsv.mockRejectedValueOnce(
      new Error("CSV body unavailable"),
    );
    render(<OfferTodayKeywordPacksPage />);
    await screen.findByRole("cell", { name: "Python", exact: true });
    await upload();
    fireEvent.click(screen.getByRole("button", { name: "Confirm and apply" }));
    await screen.findByText("Classification unavailable");
    fireEvent.click(
      screen.getByRole("button", { name: "Download CSV", exact: true }),
    );
    await screen.findByText("CSV body unavailable");
    expect(screen.getByText("Classification unavailable")).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "CSV preview" }),
    ).toHaveTextContent("New authored note");
  });

  it.each(["success", "failure"])(
    "ignores an obsolete initial catalog %s after accepted-command replacement read",
    async (outcome) => {
      const first = deferred();
      api.fetchOfferTodayKeywordPacks
        .mockReturnValueOnce(first.promise)
        .mockResolvedValueOnce(current);
      render(<OfferTodayKeywordPacksPage />);
      await upload();
      fireEvent.click(
        screen.getByRole("button", { name: "Confirm and apply" }),
      );
      await screen.findByRole("cell", { name: "Go", exact: true });
      expect(
        api.fetchOfferTodayKeywordPacks.mock.calls[0][0]?.signal?.aborted,
      ).toBe(true);
      await act(async () =>
        outcome === "success"
          ? first.resolve(base)
          : first.reject(new Error("Obsolete catalog failure")),
      );
      expect(
        screen.getByRole("cell", { name: "Go", exact: true }),
      ).toBeInTheDocument();
      expect(
        screen.queryByText("Obsolete catalog failure"),
      ).not.toBeInTheDocument();
    },
  );

  it("does not let an obsolete read finally clear newer loading", async () => {
    const first = deferred(),
      second = deferred();
    api.fetchOfferTodayKeywordPacks
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    render(<OfferTodayKeywordPacksPage />);
    await upload();
    fireEvent.click(screen.getByRole("button", { name: "Confirm and apply" }));
    await waitFor(() =>
      expect(api.fetchOfferTodayKeywordPacks).toHaveBeenCalledTimes(2),
    );
    await act(async () => first.reject(new Error("Old read failed")));
    expect(screen.getByText("Loading keyword packs…")).toBeInTheDocument();
    expect(screen.queryByText("Old read failed")).not.toBeInTheDocument();
    await act(async () => second.resolve(current));
  });

  it.each(["success", "failure"])(
    "cancels then retries a download without an obsolete %s clearing or saving the new request",
    async (outcome) => {
      const first = deferred(),
        second = deferred();
      api.downloadOfferTodayKeywordPacksCsv
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise);
      render(<OfferTodayKeywordPacksPage />);
      await screen.findByRole("cell", { name: "Python", exact: true });
      fireEvent.click(
        screen.getByRole("button", { name: "Download CSV", exact: true }),
      );
      fireEvent.click(
        screen.getByRole("button", { name: "Cancel download", exact: true }),
      );
      expect(
        api.downloadOfferTodayKeywordPacksCsv.mock.calls[0][0]?.signal?.aborted,
      ).toBe(true);
      fireEvent.click(
        screen.getByRole("button", { name: "Download CSV", exact: true }),
      );
      await act(async () =>
        outcome === "success"
          ? first.resolve(new Blob(["old"]))
          : first.reject(new Error("Old download failed")),
      );
      expect(
        screen.getByRole("button", { name: "Preparing CSV…", exact: true }),
      ).toBeDisabled();
      expect(URL.createObjectURL).not.toHaveBeenCalled();
      await act(async () => second.resolve(new Blob(["current"])));
      expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
      expect(
        screen.getByText("CSV prepared; browser download requested."),
      ).toBeInTheDocument();
    },
  );

  it("aborts reads and downloads on exit and suppresses a file-text continuation before preview is sent", async () => {
    const catalog = deferred(),
      download = deferred(),
      text = deferred();
    api.fetchOfferTodayKeywordPacks.mockReturnValueOnce(catalog.promise);
    api.downloadOfferTodayKeywordPacksCsv.mockReturnValueOnce(download.promise);
    const view = render(<OfferTodayKeywordPacksPage />);
    fireEvent.click(
      screen.getByRole("button", { name: "Download CSV", exact: true }),
    );
    const file = new File(["local text"], "local.csv", { type: "text/csv" });
    Object.defineProperty(file, "text", { value: () => text.promise });
    fireEvent.change(screen.getByLabelText("Upload CSV to preview"), {
      target: { files: [file] },
    });
    view.unmount();
    expect(
      api.fetchOfferTodayKeywordPacks.mock.calls[0][0]?.signal?.aborted,
    ).toBe(true);
    expect(
      api.downloadOfferTodayKeywordPacksCsv.mock.calls[0][0]?.signal?.aborted,
    ).toBe(true);
    await act(async () => {
      text.resolve("late text");
      download.resolve(new Blob(["late"]));
      catalog.resolve(base);
    });
    expect(api.previewOfferTodayKeywordPacksCsv).not.toHaveBeenCalled();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("invalidates a pending old CSV when confirmation accepts catalog changes", async () => {
    const pending = deferred();
    api.downloadOfferTodayKeywordPacksCsv.mockReturnValueOnce(pending.promise);
    api.fetchOfferTodayKeywordPacks
      .mockResolvedValueOnce(base)
      .mockResolvedValueOnce(current);
    render(<OfferTodayKeywordPacksPage />);
    await screen.findByRole("cell", { name: "Python", exact: true });
    fireEvent.click(
      screen.getByRole("button", { name: "Download CSV", exact: true }),
    );
    await upload();
    fireEvent.click(screen.getByRole("button", { name: "Confirm and apply" }));
    await screen.findByRole("cell", { name: "Go", exact: true });
    expect(
      api.downloadOfferTodayKeywordPacksCsv.mock.calls[0][0]?.signal?.aborted,
    ).toBe(true);
    await act(async () => pending.resolve(new Blob(["old catalog"])));
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it.each([
    { code: "REQUEST_TIMEOUT" },
    { status: 503 },
    { code: "KEYWORD_CONFIRMATION_UNVERIFIED" },
  ])(
    "retains an unknown confirmation outcome %j and checks by GET before a new upload",
    async (details) => {
      api.confirmOfferTodayKeywordPacksCsv.mockRejectedValueOnce(
        Object.assign(new Error("Receipt unavailable"), details),
      );
      api.fetchOfferTodayKeywordPacks
        .mockResolvedValueOnce(base)
        .mockResolvedValueOnce(current);
      render(<OfferTodayKeywordPacksPage />);
      await screen.findByRole("cell", { name: "Python", exact: true });
      await upload();
      fireEvent.click(
        screen.getByRole("button", { name: "Confirm and apply" }),
      );
      await screen.findByText(/Changes may have been applied/);
      expect(
        screen.getByRole("region", { name: "CSV preview" }),
      ).toHaveTextContent("New authored note");
      expect(
        screen.getByRole("button", { name: "Confirm and apply" }),
      ).toBeDisabled();
      expect(
        screen.queryByText("Keyword changes applied successfully."),
      ).not.toBeInTheDocument();
      expect(api.fetchOfferTodayKeywordPacks).toHaveBeenCalledTimes(1);
      fireEvent.click(
        screen.getByRole("button", { name: "Check current catalog" }),
      );
      await screen.findByRole("cell", { name: "Go", exact: true });
      expect(api.confirmOfferTodayKeywordPacksCsv).toHaveBeenCalledTimes(1);
      api.previewOfferTodayKeywordPacksCsv.mockResolvedValueOnce({
        ...review,
        diff: [{ ...review.diff[0], action: "unchanged" }],
      });
      await upload();
      await screen.findByText(/No catalog changes/);
      expect(api.confirmOfferTodayKeywordPacksCsv).toHaveBeenCalledTimes(1);
    },
  );
});
