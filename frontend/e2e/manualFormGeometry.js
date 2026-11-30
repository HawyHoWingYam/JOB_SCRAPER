import { expect } from '@playwright/test';

export async function expectTitleClearsClose(dialog) {
  const content = dialog.locator('.modal-content');
  await expect(content.locator('.modal-header h2')).toBeVisible();
  await content.evaluate(element => { element.scrollTop = 0; });
  const overlaps = await content.evaluate(element => {
    const close = element.querySelector('.modal-close').getBoundingClientRect();
    const title = element.querySelector('.modal-header h2');
    const walker = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
    const intersections = [];
    while (walker.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(walker.currentNode);
      for (const line of range.getClientRects()) {
        if (line.width && line.height && line.x < close.right && line.right > close.x &&
          line.y < close.bottom && line.bottom > close.y) intersections.push(walker.currentNode.textContent);
      }
    }
    return intersections;
  });
  expect(overlaps).toEqual([]);
}

export async function expectFormFits(page, form, owner) {
  await expect(form).toBeVisible();
  const controls = form.locator('input, textarea, select, button, summary');
  for (const control of await controls.all()) {
    if (!await control.isVisible()) continue;
    // Center vertically so native edge alignment cannot leave a fractional border
    // outside the viewport. Bounds and hit-testing below still verify visibility.
    await control.evaluate(element => element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }));
    const measurement = await control.evaluate(element => {
      const rect = element.getBoundingClientRect();
      const formRect = element.closest('form').getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return { x: rect.x, right: rect.right, y: rect.y, bottom: rect.bottom,
        formX: formRect.x, formRight: formRect.right,
        hit: hit === element || element.contains(hit) };
    });
    expect(measurement.x).toBeGreaterThanOrEqual(Math.max(0, measurement.formX));
    expect(measurement.right).toBeLessThanOrEqual(Math.min(page.viewportSize().width, measurement.formRight) + 1);
    expect(measurement.y).toBeGreaterThanOrEqual(-1);
    expect(measurement.bottom).toBeLessThanOrEqual(page.viewportSize().height + 1);
    expect(measurement.hit).toBe(true);
  }
  const geometry = await form.evaluate(element => {
    const rect = element.getBoundingClientRect();
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const clippedText = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.textContent.trim() || node.parentElement.closest('option')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const line of range.getClientRects()) {
        if (!line.width || !line.height) continue;
        if (line.x < rect.x - 1 || line.right > rect.right + 1) clippedText.push(node.textContent.trim());
      }
    }
    return { clientWidth: element.clientWidth, scrollWidth: element.scrollWidth, clippedText };
  });
  expect(geometry.clippedText).toEqual([]);
  expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth + 1);
  expect(await owner.evaluate(element => element.scrollWidth <= element.clientWidth + 1 && element.scrollLeft === 0)).toBe(true);
}
