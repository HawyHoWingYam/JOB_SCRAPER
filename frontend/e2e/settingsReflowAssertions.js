import { expect } from "@playwright/test";
import { expectWholeWords } from "./textGeometryAssertions";

export async function expectSettingsBounds(page) {
  const widths = await page.locator(".app-main").evaluate((main) => {
    const selectors =
      ".settings-page-shell, .ai-settings-hero, .ai-settings-panel, .ai-settings-summary-grid, .ai-settings-summary-card, .ai-settings-provider-group, .ai-settings-profile-readiness, .scraper-pacing-grid, .scraper-pacing-card";
    return [main, ...main.querySelectorAll(selectors)]
      .filter((element) => element.getBoundingClientRect().width > 0)
      .map((element) => ({
        name: element.className,
        client: element.clientWidth,
        scroll: element.scrollWidth,
      }));
  });
  for (const width of widths)
    expect(width.scroll, width.name).toBeLessThanOrEqual(width.client + 1);
  await expectSettingsActionWords(page);
  await expectSettingsHeaderWords(page);
}
export async function expectSettingsActionWords(page) {
  await expectWholeWords(page.locator(".ai-settings-save-button"), 9);
}

export async function expectSettingsHeaderWords(page) {
  await expectWholeWords(page.locator(".ai-settings-hero h1, .ai-settings-hero .ai-settings-eyebrow, .ai-settings-hero .ai-settings-subtitle"), 3);
}

export async function expectSettingsDestination(page, id) {
  const destination = page.locator(`#settings-${id}`);
  await expect(destination).toBeFocused();
  const bounds = await destination.evaluate((element) => {
    const main = element.closest(".app-main").getBoundingClientRect();
    const panel = element.getBoundingClientRect();
    const heading = element.querySelector("h2").getBoundingClientRect();
    const topPoint = document.elementFromPoint(
      heading.x + heading.width / 2,
      heading.y + Math.min(heading.height / 2, 10),
    );
    const sectionHeading = element.querySelector(
      ".ai-settings-section-heading",
    );
    const action = sectionHeading?.querySelector("button");
    const copyEnd =
      sectionHeading?.firstElementChild?.lastElementChild?.getBoundingClientRect();
    return {
      actionGap:
        action && copyEnd
          ? action.getBoundingClientRect().top - copyEnd.bottom
          : null,
      maximumActionGap:
        parseFloat(getComputedStyle(document.documentElement).fontSize) * 2,
      panelTop: panel.top,
      mainTop: main.top,
      mainBottom: main.bottom,
      headingTop: heading.top,
      headingBottom: heading.bottom,
      headingHit: element.contains(topPoint),
      outline: getComputedStyle(element).outlineStyle,
    };
  });
  expect(bounds.panelTop).toBeGreaterThanOrEqual(bounds.mainTop + 2);
  expect(bounds.headingTop).toBeGreaterThanOrEqual(bounds.mainTop);
  expect(bounds.headingBottom).toBeLessThanOrEqual(bounds.mainBottom);
  expect(bounds.headingHit).toBe(true);
  expect(bounds.outline).not.toBe("none");
  if (bounds.actionGap !== null)
    expect(bounds.actionGap).toBeLessThanOrEqual(bounds.maximumActionGap);
}

export async function setSettingsTextSize(page, scale) {
  await page.addInitScript((scale) => {
    document.addEventListener("DOMContentLoaded", () => {
      document.documentElement.style.fontSize = `${16 * scale}px`;
    });
  }, scale);
}
