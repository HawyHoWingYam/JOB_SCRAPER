import { expect } from "@playwright/test";

export async function expectWholeWords(locator, minimumLength) {
  const splitWords = await locator.evaluateAll((elements, minimumLength) => {
    const result = [];
    for (const element of elements) {
      if (element.getBoundingClientRect().width === 0) continue;
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        for (const match of node.textContent.matchAll(/[A-Za-z]+/g)) {
          if (match[0].length < minimumLength) continue;
          const range = document.createRange();
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
          const lines = new Set(
            [...range.getClientRects()]
              .filter((rect) => rect.width && rect.height)
              .map((rect) => Math.round(rect.top)),
          );
          if (lines.size > 1) result.push(match[0]);
        }
      }
    }
    return result;
  }, minimumLength);
  expect(splitWords).toEqual([]);
}
