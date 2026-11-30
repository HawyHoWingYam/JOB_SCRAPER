import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Sidebar from "./Sidebar";

let observers;
beforeEach(() => {
  observers = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback) {
        this.callback = callback;
        this.observe = vi.fn();
        this.disconnect = vi.fn();
        observers.push(this);
      }
    },
  );
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function () {
      if (this.tagName === "NAV")
        return { left: 0, right: 100, top: 0, bottom: 80 };
      const scroll = this.closest("nav")?.scrollLeft || 0;
      return { left: 200 - scroll, right: 260 - scroll, top: 0, bottom: 44 };
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete HTMLElement.prototype.scrollIntoView;
});

it("includes all nine named destinations and current Settings within Main navigation", () => {
  const navigate = vi.fn();
  render(<Sidebar activeView="settings" setActiveView={navigate} />);
  const nav = screen.getByRole("navigation", { name: "Main navigation" });
  expect(within(nav).getAllByRole("button")).toHaveLength(9);
  const settings = within(nav).getByRole("button", {
    name: "Settings",
    exact: true,
  });
  expect(settings).toHaveAttribute("aria-current", "page");
  expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  expect(settings).toHaveTextContent("Settings");
  expect(settings).toHaveAttribute("type", "button");
  expect(navigate).not.toHaveBeenCalled();
  fireEvent.click(settings);
  expect(navigate).toHaveBeenCalledOnce();
  expect(navigate).toHaveBeenCalledWith("settings");
});

it("reveals current page on mount/reflow without navigation or focus and releases obsolete observers", () => {
  const navigate = vi.fn();
  const view = render(<Sidebar activeView="ai" setActiveView={navigate} />);
  const ai = screen.getByRole("button", { name: "AI Enrichment", exact: true });
  const nav = screen.getByRole("navigation", { name: "Main navigation" });
  expect(nav.scrollLeft).toBeGreaterThan(0);
  expect(ai.scrollIntoView).not.toHaveBeenCalled();
  expect(navigate).not.toHaveBeenCalled();
  expect(ai).not.toHaveFocus();
  const first = observers[0];
  expect(first).toBeDefined();
  nav.scrollLeft = 0;
  act(() => first.callback());
  expect(nav.scrollLeft).toBeGreaterThan(0);
  view.rerender(<Sidebar activeView="companies" setActiveView={navigate} />);
  expect(first.disconnect).toHaveBeenCalledOnce();
  nav.scrollLeft = 0;
  act(() => first.callback());
  expect(nav.scrollLeft).toBe(0);
  view.unmount();
  const last = observers.at(-1);
  expect(last.disconnect).toHaveBeenCalledOnce();
  act(() => last.callback());
  expect(nav.scrollLeft).toBe(0);
  expect(ai.scrollIntoView).not.toHaveBeenCalled();
  expect(navigate).not.toHaveBeenCalled();
});
