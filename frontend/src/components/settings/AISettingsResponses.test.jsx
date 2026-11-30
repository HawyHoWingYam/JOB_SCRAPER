import { Component, StrictMode } from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AISettingsPage from "./AISettingsPage";
import { aiSettingsPayload } from "../../../e2e/scheduler/settingsFixtures";

class ObserveRenderFailure extends Component {
  state = { crashed: false };
  static getDerivedStateFromError() {
    return { crashed: true };
  }
  render() {
    return this.state.crashed ? (
      <div>Settings render crashed</div>
    ) : (
      this.props.children
    );
  }
}

function setup() {
  window.history.replaceState(null, "", "/#settings?section=ai-runtime");
  const payload = structuredClone(aiSettingsPayload);
  for (const key of ["runtime_status", "company_runtime_status"]) {
    Object.assign(payload[key], {
      is_ready: true,
      requires_test: false,
      is_degraded: false,
      last_test_status: "passed",
      degradation_reason: null,
    });
  }
  const state = {
    payload,
    damage: null,
    saveDamage: false,
    reads: 0,
    saves: [],
    probes: [],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url, options = {}) => {
      let body = structuredClone(state.payload);
      if (options.method === "PUT") {
        const command = JSON.parse(options.body);
        state.saves.push(command);
        state.payload.persisted_config.gemini.model = command.gemini_model;
        state.payload.effective_config.gemini.model = command.gemini_model;
        body = structuredClone(state.payload);
        if (state.saveDamage) body.provider_catalog.providers[0].label = {};
      } else if (options.method === "POST") {
        state.probes.push(JSON.parse(options.body));
        body = { ok: true, scope: "jobs", latency_ms: 1 };
      } else {
        state.reads += 1;
        state.damage?.(body);
      }
      return { ok: true, status: 200, json: async () => body };
    }),
  );
  return state;
}
const mount = () =>
  render(
    <ObserveRenderFailure>
      <AISettingsPage />
    </ObserveRenderFailure>,
  );
const refresh = () =>
  screen.getByRole("button", { name: "Refresh saved status", exact: true });
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const damaged = [
  [
    "null provider",
    (value) => {
      value.provider_catalog.providers[0] = null;
    },
  ],
  [
    "object label",
    (value) => {
      value.provider_catalog.providers[0].label = {};
    },
  ],
  [
    "null field",
    (value) => {
      value.provider_catalog.providers[0].fields[0] = null;
    },
  ],
  [
    "null format option",
    (value) => {
      value.provider_catalog.custom_api_format_options[0] = null;
    },
  ],
  [
    "primitive runtime",
    (value) => {
      value.runtime_status = "ready";
    },
  ],
  [
    "object probe error",
    (value) => {
      value.runtime_status.last_test_error = {};
    },
  ],
  [
    "object selected provider",
    (value) => {
      value.persisted_config.llm_provider = {};
    },
  ],
  [
    "object concurrency",
    (value) => {
      value.persisted_config.ai_enrichment_run_concurrency = {};
    },
  ],
];

it.each(damaged)(
  "recovers initial nested %s damage through GET alone",
  async (_name, damage) => {
    const state = setup();
    state.damage = damage;
    mount();
    await waitFor(() =>
      expect(
        screen.queryByText("Loading runtime configuration..."),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Saved runtime response is incomplete.",
    );
    expect(
      screen.queryByText("Settings render crashed"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("[object Object]")).not.toBeInTheDocument();
    state.damage = null;
    fireEvent.click(
      screen.getByRole("button", {
        name: "Retry loading settings",
        exact: true,
      }),
    );
    await screen.findByLabelText("AI Enrichment Model");
    expect(state.reads).toBe(2);
    expect(state.saves).toEqual([]);
    expect(state.probes).toEqual([]);
  },
);

it("retains the accepted saved view and both profile drafts after a damaged refresh", async () => {
  const state = setup();
  mount();
  const model = await screen.findByLabelText("AI Enrichment Model");
  const company = screen.getByLabelText("Companies Model");
  const key = screen.getByLabelText("AI Enrichment API key", {
    selector: "input",
  });
  fireEvent.change(model, { target: { value: "later-job-draft" } });
  fireEvent.change(company, { target: { value: "later-company-draft" } });
  fireEvent.change(key, { target: { value: "draft-only-key" } });
  state.damage = (value) => {
    value.runtime_status.last_test_error = {};
  };
  fireEvent.click(refresh());
  await waitFor(() =>
    expect(refresh()).toHaveAttribute("aria-disabled", "false"),
  );
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Saved runtime response is incomplete.",
  );
  expect(screen.queryByText("Saved runtime ready")).not.toBeInTheDocument();
  expect(model).toHaveValue("later-job-draft");
  expect(company).toHaveValue("later-company-draft");
  expect(key).toHaveValue("draft-only-key");
  state.damage = null;
  model.focus();
  fireEvent.click(refresh());
  await screen.findByText("Saved runtime ready");
  expect(model).toHaveFocus();
  expect(model).toHaveValue("later-job-draft");
  expect(key).toHaveValue("draft-only-key");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(state.reads).toBe(3);
  expect(state.saves).toEqual([]);
  expect(state.probes).toEqual([]);
});

it("keeps a damaged save unconfirmed with drafts/test feedback and explicit GET recovery", async () => {
  const state = setup();
  mount();
  const model = await screen.findByLabelText("AI Enrichment Model");
  fireEvent.change(model, { target: { value: "submitted-job-model" } });
  fireEvent.click(
    screen.getByRole("button", {
      name: "Test AI Enrichment configuration",
      exact: true,
    }),
  );
  await screen.findByText("Configuration test passed");
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Save settings", exact: true }),
    ).toBeEnabled(),
  );
  state.saveDamage = true;
  fireEvent.click(
    screen.getByRole("button", { name: "Save settings", exact: true }),
  );
  await screen.findByText("Save not confirmed");
  expect(model).toHaveValue("submitted-job-model");
  expect(screen.getByText("Configuration test passed")).toBeInTheDocument();
  expect(state.saves).toHaveLength(1);
  expect(state.probes).toHaveLength(1);
  fireEvent.change(model, { target: { value: "later-job-draft" } });
  fireEvent.click(refresh());
  await screen.findByText("Saved runtime ready");
  expect(model).toHaveValue("later-job-draft");
  expect(state.payload.persisted_config.gemini.model).toBe(
    "submitted-job-model",
  );
  expect(state.saves).toHaveLength(1);
  expect(state.probes).toHaveLength(1);
  await act(async () => {});
});

it.each([
  [
    "keyed-only catalog",
    (value) => {
      delete value.provider_catalog.providers;
    },
  ],
  [
    "array overrides damaged shadowed metadata",
    (value) => {
      value.provider_catalog.providers_by_key.gemini = null;
    },
  ],
  [
    "requestKey field alias",
    (value) => {
      for (const provider of value.provider_catalog.providers)
        for (const field of provider.fields) {
          field.requestKey = field.request_key;
          delete field.request_key;
        }
    },
  ],
  [
    "missing/null runtime with additive metadata",
    (value) => {
      delete value.runtime_status;
      value.company_runtime_status = null;
      value.future_metadata = { nested: ["retained"] };
    },
  ],
])("keeps compatible %s usable", async (_name, variant) => {
  const state = setup();
  variant(state.payload);
  mount();
  const model = await screen.findByLabelText("AI Enrichment Model");
  expect(model).toHaveValue("gemini-2.5-flash");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  fireEvent.change(model, { target: { value: "compatible-provider-model" } });
  fireEvent.click(
    screen.getByRole("button", {
      name: "Test AI Enrichment configuration",
      exact: true,
    }),
  );
  await screen.findByText("Configuration test passed");
  expect(state.probes).toEqual([
    {
      scope: "jobs",
      profile: {
        llm_provider: "gemini",
        gemini_model: "compatible-provider-model",
        gemini_api_key: "",
      },
    },
  ]);
  expect(state.saves).toEqual([]);
});

it("ignores a damaged obsolete StrictMode response after accepting the replacement", async () => {
  const state = setup(),
    actualFetch = globalThis.fetch;
  let finish;
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      )
      .mockImplementation(actualFetch),
  );
  render(
    <StrictMode>
      <ObserveRenderFailure>
        <AISettingsPage />
      </ObserveRenderFailure>
    </StrictMode>,
  );
  await screen.findByLabelText("AI Enrichment Model");
  const damaged = structuredClone(state.payload);
  damaged.runtime_status = "obsolete";
  await act(async () =>
    finish({ ok: true, status: 200, json: async () => damaged }),
  );
  expect(screen.getByText("Saved runtime ready")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.queryByText("Settings render crashed")).not.toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
});
