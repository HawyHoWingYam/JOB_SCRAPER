import { expect } from "@playwright/test";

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
}

export async function expectSettingsActionWords(page) {
  const splitWords = await page
    .locator(".ai-settings-save-button")
    .evaluateAll((buttons) => {
      const result = [];
      for (const button of buttons) {
        if (button.getBoundingClientRect().width === 0) continue;
        const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode;
          for (const match of node.textContent.matchAll(/[A-Za-z]{9,}/g)) {
            const range = document.createRange();
            range.setStart(node, match.index);
            range.setEnd(node, match.index + match[0].length);
            if (
              [...range.getClientRects()].filter(
                (rect) => rect.width && rect.height,
              ).length > 1
            )
              result.push(match[0]);
          }
        }
      }
      return result;
    });
  expect(splitWords).toEqual([]);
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
