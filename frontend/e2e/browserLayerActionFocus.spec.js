import { expect } from '@playwright/test';
import { test } from './routeLifecycle';
import { harness, initialScope } from './literalJobBrowserHarness';

for (const mode of ['lexical', 'semantic', 'hybrid']) for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Layer focus ${mode} ${width}px ${scale * 100}%`, async ({ page, routes }, info) => {
    const h = await harness(page, routes, info, { width, scale, mode });
    try {
      await h.input.fill('Later unapplied Rust'); const original = await h.stored();
      for (const action of ['remove', 'clear']) for (const failure of [true, false]) {
        const button = action === 'remove' ? h.remove(1) : h.clear, plan = h.arm(failure);
        const calls = h.searches().length; await button.focus(); await page.keyboard.press(action === 'remove' ? 'Space' : 'Enter');
        await h.pending(button, plan, `${action}-${failure ? 'failure' : 'success'}-pending`);
        await page.keyboard.press('Enter'); await page.keyboard.press('Space'); await button.click({ force: true });
        await h.applied.getByRole('button', { name: 'Edit layer', exact: true }).first().click({ force: true });
        await h.clear.click({ force: true });
        expect(h.searches()).toHaveLength(calls + 1); await expect(h.input).toHaveValue('Later unapplied Rust');
        await button.focus(); plan.release();
        await h.ready(failure ? action === 'remove' ? 1 : 12 : action === 'remove' ? 12 : 13, failure);
        expect(h.searches()).toHaveLength(calls + 1);
        await h.record(`${action}-${failure ? 'failure' : 'success'}-settled`);
        await expect(failure ? button : h.input).toBeFocused();
        if (failure) {
          await expect(h.input).toHaveValue('Later unapplied Rust');
          if (action === 'remove') expect(await h.stored()).toBe(original);
        } else if (action === 'remove') {
          expect(h.searches().at(-1).body.scope.layers.map(layer => layer.client_id)).toEqual(['meaning-refine']);
          await expect(h.input).toHaveValue('Later unapplied Rust'); await h.exportRows(12);
          const opener = page.getByRole('button', { name: 'View Percent literal at Literal Search Company 中文', exact: true });
          await opener.click(); await expect(page.getByRole('dialog')).toContainText('100% uptime');
          await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0); await expect(opener).toBeFocused();
        } else {
          expect(h.searches().at(-1).body.scope.layers).toEqual([]); await expect(h.input).toHaveValue('');
          expect(await h.stored()).toBeNull(); await h.exportRows(13);
        }
      }
      await page.reload(); await h.ready(13); expect(h.searches().at(-1).body.retrieval_mode).toBe('lexical');
      expect(await h.stored()).toBeNull(); await h.finish();
    } finally { h.release(); }
  });
}

for (const action of ['remove', 'clear']) for (const move of ['adjacent', 'filters']) for (const failure of [false, true]) {
  test(`Layer focus ${action} ${move} ${failure ? 'failure' : 'success'}`, async ({ page, routes }, info) => {
    const h = await harness(page, routes, info);
    try {
      const button = action === 'remove' ? h.remove(1) : h.clear, plan = h.arm(failure);
      await button.focus(); await page.keyboard.press('Space'); await h.pending(button, plan, 'pending');
      const target = move === 'filters' ? page.getByRole('button', { name: 'Filters', exact: true }) : h.layer(1).getByRole('button', { name: 'Edit layer', exact: true });
      if (move === 'filters') await target.focus(); else await page.keyboard.press(action === 'remove' ? 'Shift+Tab' : 'Tab');
      await expect(target).toBeFocused(); plan.release(); await h.ready(failure ? 1 : action === 'remove' ? 12 : 13, failure);
      await h.record('settled'); await expect(move === 'adjacent' && !failure ? h.input : target).toBeFocused(); await h.finish();
    } finally { h.release(); }
  });
}

for (const failure of [false, true]) test(`Layer focus surviving adjacent ${failure ? 'failure' : 'success'}`, async ({ page, routes }, info) => {
  const h = await harness(page, routes, info);
  try {
    const plan = h.arm(failure), button = h.remove(1);
    await button.focus(); await page.keyboard.press('Space'); await h.pending(button, plan, 'pending');
    await page.keyboard.press('Tab'); const target = h.layer(2).getByRole('button', { name: 'Edit layer', exact: true });
    await expect(target).toBeFocused(); const element = await target.elementHandle();
    plan.release(); await h.ready(failure ? 1 : 12, failure); await h.record('settled');
    expect(await element.evaluate(element => element === document.activeElement)).toBe(true); await h.finish();
  } finally { h.release(); }
});

for (const action of ['remove', 'clear']) test(`Layer focus ${action} late departure`, async ({ page, routes }, info) => {
  const h = await harness(page, routes, info);
  try {
    const plan = h.arm(), button = action === 'remove' ? h.remove(1) : h.clear, original = await h.stored();
    await button.focus(); await page.keyboard.press('Space'); await h.pending(button, plan, 'pending');
    const destination = page.getByRole('navigation', { name: 'Main navigation', exact: true }).getByRole('button', { name: 'Companies', exact: true });
    await destination.click(); await expect(page).toHaveURL(/#companies$/);
    await expect(page.getByRole('heading', { name: 'Companies', exact: true })).toBeVisible();
    plan.release(); await routes.remove(); await h.record('departed'); await expect(destination).toBeFocused();
    await expect(page).toHaveURL(/#companies$/); expect(await h.stored()).toBe(original); await h.finish();
  } finally { h.release(); }
});

test('Layer focus last layer removal', async ({ page, routes }, info) => {
  const h = await harness(page, routes, info, { scope: { layers: [initialScope.layers[1]] } });
  try {
    const plan = h.arm(), button = h.remove(1); await button.focus(); await page.keyboard.press('Space');
    await h.pending(button, plan, 'pending'); plan.release(); await h.ready(13); await h.record('settled');
    await expect(h.input).toBeFocused(); expect(await h.stored()).toBeNull(); await h.exportRows(13); await h.finish();
  } finally { h.release(); }
});

test('Layer focus accepted Source hash', async ({ page, routes }, info) => {
  const scope = { layers: [{ client_id: 'source-root', text_expression: '', structured_filters: { source_site: 'jobsdb' } }, initialScope.layers[1]] };
  const h = await harness(page, routes, info, { scope });
  try {
    const plan = h.arm(), button = h.remove(2); await button.focus(); await page.keyboard.press('Space');
    await h.pending(button, plan, 'pending'); plan.release(); await h.ready(13); await h.record('settled');
    await expect(h.input).toBeFocused(); await expect(page).toHaveURL(/#jobs\?source_site=jobsdb$/);
    expect(h.searches().at(-1).body.scope.layers[0].client_id).toBe('source-root'); await h.exportRows(13); await h.finish();
  } finally { h.release(); }
});

async function retryPending(page, h, plan, label) {
  await expect.poll(() => Boolean(plan.item)).toBe(true);
  await expect(h.input).toHaveAttribute('readonly', '');
  const state = await h.record(label);
  await expect(h.input).toBeFocused();
  expect(state.tag).toBe('INPUT'); expect(state.name).toBe('Search Job Description');
  expect(state.outline).toBe('solid'); expect(state.outlineWidth).toBeGreaterThanOrEqual(2);
  expect(state.height).toBeGreaterThanOrEqual(44);
  await expect(page.getByRole('button', { name: 'Retry job results', exact: true })).toHaveCount(0);
}

for (const mode of ['lexical', 'semantic', 'hybrid']) for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Result retry ${mode} ${width}px ${scale * 100}%`, async ({ page, routes }, info) => {
    const h = await harness(page, routes, info, { width, scale, mode });
    try {
      const selector = page.getByLabel('Search mode'), alternate = mode === 'lexical' ? 'semantic' : 'lexical';
      for (const action of ['remove', 'clear']) {
        await selector.selectOption(mode);
        const failed = h.arm(true), button = action === 'remove' ? h.remove(1) : h.clear;
        await button.focus(); await page.keyboard.press('Space'); await expect.poll(() => Boolean(failed.item)).toBe(true);
        failed.release(); await h.ready(action === 'remove' ? 1 : 12, true);
        const stored = await h.stored(), draft = `Later Rust after ${action}`;
        await h.input.fill(draft); await selector.selectOption(alternate);
        for (const failure of [true, false]) {
          const plan = h.arm(failure), calls = h.searches().length;
          const retry = page.getByRole('button', { name: 'Retry job results', exact: true });
          await retry.focus(); await page.keyboard.press('Space'); await retryPending(page, h, plan, `${action}-${failure ? 'failure' : 'success'}-retry-pending`);
          expect(plan.item.body).toEqual(failed.item.body);
          await page.keyboard.type('blocked'); await page.keyboard.press('Enter');
          await expect(h.input).toHaveValue(draft); expect(h.searches()).toHaveLength(calls + 1);
          plan.release(); await h.ready(failure ? action === 'remove' ? 1 : 12 : action === 'remove' ? 12 : 13, failure);
          await h.record(`${action}-${failure ? 'failure' : 'success'}-retry-settled`); await expect(h.input).toBeFocused();
          expect(h.searches()).toHaveLength(calls + 1); await expect(h.input).toHaveValue(draft); await expect(selector).toHaveValue(alternate);
          if (failure) expect(await h.stored()).toBe(stored);
        }
        const result = h.searches().at(-1);
        expect(result.body.scope.layers.map(layer => layer.client_id)).toEqual(action === 'remove' ? ['meaning-refine'] : []);
        expect(result.body.retrieval_mode).toBe(mode); await h.exportRows(action === 'remove' ? 12 : 13);
        if (action === 'remove') {
          const opener = page.getByRole('button', { name: 'View Percent literal at Literal Search Company 中文', exact: true });
          await opener.click(); await expect(page.getByRole('dialog')).toContainText('100% uptime');
          await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0); await expect(opener).toBeFocused();
          await expect(h.input).toHaveValue(draft);
        } else expect(await h.stored()).toBeNull();
      }
      await page.reload(); await h.ready(13); expect(h.searches().at(-1).body.retrieval_mode).toBe('lexical');
      expect(await h.stored()).toBeNull(); await h.finish();
    } finally { h.release(); }
  });
}

for (const kind of ['initial', 'replacement']) test(`Result retry ${kind} recovery`, async ({ page, routes }, info) => {
  const h = await harness(page, routes, info, { initialFailure: kind === 'initial' });
  try {
    if (kind === 'replacement') {
      await h.input.fill('100%'); const failed = h.arm(true);
      await page.getByRole('button', { name: 'New search', exact: true }).click();
      await expect.poll(() => Boolean(failed.item)).toBe(true); failed.release(); await h.ready(1, true);
    }
    const original = h.searches().at(-1).body;
    await h.input.fill('Later Rust after recovery'); await page.getByLabel('Search mode').selectOption('semantic');
    const plan = h.arm(); await page.getByRole('button', { name: 'Retry job results', exact: true }).focus();
    await page.keyboard.press('Enter'); await retryPending(page, h, plan, 'retry-pending');
    expect(plan.item.body).toEqual(original); plan.release(); await h.ready(kind === 'initial' ? 1 : 2);
    await h.record('retry-settled'); await expect(h.input).toBeFocused(); await expect(h.input).toHaveValue('Later Rust after recovery');
    await expect(page.getByLabel('Search mode')).toHaveValue('semantic');
    await h.exportRows(kind === 'initial' ? 1 : 2); await h.finish();
  } finally { h.release(); }
});

for (const move of ['filters', 'departure']) for (const failure of [false, true]) {
  test(`Result retry ${move} ${failure ? 'failure' : 'success'}`, async ({ page, routes }, info) => {
    const h = await harness(page, routes, info);
    try {
      const failed = h.arm(true); await h.remove(1).focus(); await page.keyboard.press('Space');
      await expect.poll(() => Boolean(failed.item)).toBe(true); failed.release(); await h.ready(1, true);
      const stored = await h.stored(); await h.input.fill('Later deliberate draft');
      const plan = h.arm(failure); await page.getByRole('button', { name: 'Retry job results', exact: true }).focus();
      await page.keyboard.press('Enter'); await retryPending(page, h, plan, 'retry-pending');
      const target = move === 'filters' ? page.getByRole('button', { name: 'Filters', exact: true })
        : page.getByRole('navigation', { name: 'Main navigation', exact: true }).getByRole('button', { name: 'Companies', exact: true });
      if (move === 'filters') {
        for (let i = 0; i < 12 && !(await target.evaluate(element => element === document.activeElement)); i++) await page.keyboard.press('Tab');
        await expect(target).toBeFocused(); plan.release(); await h.ready(failure ? 1 : 12, failure);
      } else {
        await target.click(); await expect(page).toHaveURL(/#companies$/); await expect(page.getByRole('heading', { name: 'Companies', exact: true })).toBeVisible();
        plan.release(); await routes.remove(); expect(await h.stored()).toBe(stored);
      }
      await h.record('retry-settled'); await expect(target).toBeFocused(); await h.finish();
    } finally { h.release(); }
  });
}

for (const failure of [false, true]) test(`Result retry unfocused trigger ${failure ? 'failure' : 'success'}`, async ({ page, routes }, info) => {
  const h = await harness(page, routes, info);
  try {
    const failed = h.arm(true); await h.clear.click(); await expect.poll(() => Boolean(failed.item)).toBe(true);
    failed.release(); await h.ready(1, true); await h.input.fill('Later programmatic draft');
    const target = page.getByRole('button', { name: 'Filters', exact: true }); await target.focus();
    const plan = h.arm(failure); await page.getByRole('button', { name: 'Retry job results', exact: true }).dispatchEvent('click');
    await expect.poll(() => Boolean(plan.item)).toBe(true); await h.record('unfocused-retry-pending'); await expect(target).toBeFocused();
    plan.release(); await h.ready(failure ? 1 : 13, failure); await h.record('unfocused-retry-settled');
    await expect(target).toBeFocused(); await expect(h.input).toHaveValue('Later programmatic draft'); await h.finish();
  } finally { h.release(); }
});

const independentOwners = [
  { kind: 'facets', path: '/api/jobs/search/facets', retry: 'Retry filter counts', status: 'Refreshing filter counts' },
  { kind: 'availability', path: '/api/capabilities', retry: 'Retry search availability', status: 'Search availability' },
];

async function independentPending(page, h, owner, plan, label) {
  await expect.poll(() => Boolean(plan.item)).toBe(true);
  await h.record(label); await expect(h.input).toBeFocused();
  await expect(h.input).not.toHaveAttribute('readonly', '');
  await expect(page.getByRole('status', { name: owner.status, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: owner.retry, exact: true })).toHaveCount(0);
}

for (const owner of independentOwners) for (const mode of ['lexical', 'semantic', 'hybrid']) for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Independent retry ${owner.kind} ${mode} ${width}px ${scale * 100}%`, async ({ page, routes }, info) => {
    const h = await harness(page, routes, info, { width, scale, mode, initialReadFailures: [owner.path] });
    try {
      const selector = page.getByLabel('Search mode'), draftMode = owner.kind === 'availability' ? 'lexical' : mode === 'lexical' ? 'semantic' : 'lexical';
      await selector.selectOption(draftMode); await h.input.fill('Later independent draft');
      const filters = page.getByRole('button', { name: 'Filters', exact: true });
      if (scale === 2) await filters.click();
      const expanded = await filters.getAttribute('aria-expanded'), stored = await h.stored(), hash = await page.evaluate(() => location.hash);
      const jobs = h.searches().length, unrelated = h.reads.filter(read => read.path !== owner.path).length;
      const original = h.reads.filter(read => read.path === owner.path).at(-1).body;
      let draft = 'Later independent draft';
      for (const failure of [true, false]) {
        const count = h.reads.filter(read => read.path === owner.path).length, plan = h.arm(failure, owner.path);
        await page.getByRole('button', { name: owner.retry, exact: true }).focus(); await page.keyboard.press('Space');
        await independentPending(page, h, owner, plan, `independent-${failure ? 'failure' : 'success'}-pending`);
        expect(plan.item.body).toEqual(original); expect(h.searches()).toHaveLength(jobs);
        expect(h.reads.filter(read => read.path !== owner.path)).toHaveLength(unrelated);
        await page.keyboard.type(' edited'); draft += ' edited'; await expect(h.input).toHaveValue(draft);
        expect(await h.stored()).toBe(stored); expect(await page.evaluate(() => location.hash)).toBe(hash);
        plan.release(); await h.ready(1);
        if (failure) await expect(page.getByRole('button', { name: owner.retry, exact: true })).toBeVisible();
        else await expect(page.getByRole('button', { name: owner.retry, exact: true })).toHaveCount(0);
        await h.record(`independent-${failure ? 'failure' : 'success'}-settled`); await expect(h.input).toBeFocused();
        expect(h.reads.filter(read => read.path === owner.path)).toHaveLength(count + 1);
        await expect(h.input).toHaveValue(draft); await expect(selector).toHaveValue(draftMode);
        await expect(filters).toHaveAttribute('aria-expanded', expanded);
      }
      expect(h.searches()).toHaveLength(jobs); expect(await h.stored()).toBe(stored);
      if (owner.kind === 'availability') await expect(selector.locator('option[value="semantic"]')).toBeEnabled();
      const opener = page.getByRole('button', { name: 'View Underscore literal at Literal Search Company 中文', exact: true });
      await opener.click(); await expect(page.getByRole('dialog')).toContainText('snake_case'); await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0); await expect(opener).toBeFocused(); await expect(h.input).toHaveValue(draft);
      await h.exportRows(1); await page.reload(); await h.ready(1);
      expect(h.searches().at(-1).body.retrieval_mode).toBe(mode); expect(await h.stored()).toBe(stored); await h.finish();
    } finally { h.release(); }
  });
}

for (const owner of independentOwners) for (const move of ['filters', 'departure']) for (const failure of [false, true]) {
  test(`Independent retry ${owner.kind} ${move} ${failure ? 'failure' : 'success'}`, async ({ page, routes }, info) => {
    const h = await harness(page, routes, info, { initialReadFailures: [owner.path] });
    try {
      const stored = await h.stored(), plan = h.arm(failure, owner.path); await h.input.fill('Later deliberate independent draft');
      await page.getByRole('button', { name: owner.retry, exact: true }).focus(); await page.keyboard.press('Enter');
      await independentPending(page, h, owner, plan, 'independent-pending');
      const target = move === 'filters' ? page.getByRole('button', { name: 'Filters', exact: true })
        : page.getByRole('navigation', { name: 'Main navigation', exact: true }).getByRole('button', { name: 'Companies', exact: true });
      if (move === 'filters') {
        for (let i = 0; i < 12 && !(await target.evaluate(element => element === document.activeElement)); i++) await page.keyboard.press('Tab');
        await expect(target).toBeFocused(); plan.release(); await h.ready(1);
        if (failure) await expect(page.getByRole('button', { name: owner.retry, exact: true })).toBeVisible();
        else await expect(page.getByRole('button', { name: owner.retry, exact: true })).toHaveCount(0);
      } else {
        await target.click(); await expect(page).toHaveURL(/#companies$/); await expect(page.getByRole('heading', { name: 'Companies', exact: true })).toBeVisible();
        plan.release(); await routes.remove(); expect(await h.stored()).toBe(stored);
      }
      await h.record('independent-settled'); await expect(target).toBeFocused(); await h.finish();
    } finally { h.release(); }
  });
}

for (const owner of independentOwners) for (const failure of [false, true]) {
  test(`Independent retry ${owner.kind} unfocused ${failure ? 'failure' : 'success'}`, async ({ page, routes }, info) => {
    const h = await harness(page, routes, info, { initialReadFailures: [owner.path] });
    try {
      const target = page.getByRole('button', { name: 'Filters', exact: true }); await target.focus(); const plan = h.arm(failure, owner.path);
      await page.getByRole('button', { name: owner.retry, exact: true }).dispatchEvent('click');
      await expect.poll(() => Boolean(plan.item)).toBe(true); await h.record('independent-unfocused-pending'); await expect(target).toBeFocused();
      plan.release(); await h.ready(1);
      if (failure) await expect(page.getByRole('button', { name: owner.retry, exact: true })).toBeVisible();
      else await expect(page.getByRole('button', { name: owner.retry, exact: true })).toHaveCount(0);
      await h.record('independent-unfocused-settled'); await expect(target).toBeFocused(); await h.finish();
    } finally { h.release(); }
  });
}
