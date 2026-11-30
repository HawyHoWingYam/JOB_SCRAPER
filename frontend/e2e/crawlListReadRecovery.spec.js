import { expect, test } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { expectWholeWords } from './textGeometryAssertions';

const target = process.env.CRAWL_READ_API;
const evidenceDir = process.env.CRAWL_LIST_READ_EVIDENCE_DIR;
test.use({ trace: 'off' });
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'wait' }));
const totalText = total => `${total.toLocaleString()} ${total === 1 ? 'task' : 'tasks'}`;
const identity = payload => payload.items.map(item => ({ id: item.crawl_job_id, status: item.status, source: item.source_site }));

const layouts = [1366, 760, 320].flatMap(width => [1, 2].map(scale => ({ width, scale, forcedColors: false })));
layouts.push({ width: 320, scale: 2, forcedColors: true });
for (const { width, scale, forcedColors } of layouts) {
  const suffix = `${width}-${scale}${forcedColors ? "-forced" : ""}`;
  test(`Crawl list snapshot, actual GET recovery and native focus at ${width}/${scale * 100}%${forcedColors ? " forced colors" : ""}`, async ({ page }) => {
    test.skip(!target, 'Explicit populated readonly Crawl API required.');
    expect(new URL(target).origin).toBe('http://127.0.0.1:8000');
    const direct = await page.request.get(`${target}/api/crawl-jobs/tasks?page=1&page_size=10&time_range=all`);
    expect(direct.status()).toBe(200);
    const baseline = await direct.json();
    expect(baseline.items.length).toBeGreaterThan(0);
    const id = baseline.items[0].crawl_job_id;
    const zeroRead = await page.request.get(`${target}/api/crawl-jobs/tasks?page=1&page_size=10&time_range=all&status=queued`);
    expect(zeroRead.status()).toBe(200);
    expect((await zeroRead.json()).total).toBe(0);
    const reads = [], commands = [], errors = [], states = [], releases = [];
    let phase = 'initial-failure', releaseList, releaseDetail;
    let listGate = new Promise(resolve => { releaseList = resolve; releases.push(resolve); });
    let detailGate = Promise.resolve();
    function holdList(next) {
      phase = next;
      listGate = new Promise(resolve => { releaseList = resolve; releases.push(resolve); });
    }
    page.on('pageerror', error => errors.push(error.message));
    await page.route(url => url.pathname.startsWith('/api/'), async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET') { commands.push({ path: url.pathname, method: request.method() }); await route.abort(); return; }
      const delivery = phase;
      reads.push({ path: url.pathname, query: url.search, method: 'GET', delivery });
      if (url.pathname === '/api/crawl-jobs/tasks') {
        if (delivery !== 'ready') await listGate;
        if (delivery.includes('failure')) await route.fulfill({ status: 503, json: { detail: 'Controlled task list read unavailable.' } });
        else if (delivery === 'changed-filter-malformed') await route.fulfill({ status: 200, json: {} });
        else await route.continue();
      } else if (url.pathname === `/api/crawl-jobs/tasks/${id}` && delivery === 'manual-success') {
        await detailGate; await route.continue();
      } else await route.continue();
    });
    await page.setViewportSize({ width, height: 900 });
    if (forcedColors) await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${16 * scale}px`;
    }, { once: true }), scale);
    const refresh = page.locator('.crawl-tasks-refresh');
    const status = page.getByRole('status', { name: 'Task list status' });
    const total = page.locator('.crawl-tasks-total');
    const listCalls = () => reads.filter(read => read.path === '/api/crawl-jobs/tasks').length;
    const detailCalls = () => reads.filter(read => read.path === `/api/crawl-jobs/tasks/${id}`).length;
    async function record(state) {
      const geometry = await page.locator('.crawl-tasks-page').evaluate(root => {
        const main = root.closest('main');
        const boxes = [main, root, ...root.querySelectorAll('.crawl-tasks-results, .crawl-tasks-list-read-state, .crawl-tasks-filters')];
        return { rootText: getComputedStyle(document.documentElement).fontSize, hash: location.hash,
          total: root.querySelector('.crawl-tasks-total').textContent,
          status: root.querySelector('.crawl-tasks-list-read-state')?.textContent,
          boxes: boxes.map(element => ({ name: element.className, client: element.clientWidth, scroll: element.scrollWidth })) };
      });
      expect(geometry.rootText).toBe(`${16 * scale}px`);
      for (const box of geometry.boxes) expect(box.scroll, box.name).toBeLessThanOrEqual(box.client + 1);
      await expectWholeWords(page.locator('.crawl-tasks-header h1, .crawl-tasks-total, .crawl-tasks-list-read-state, .crawl-tasks-refresh, .crawl-tasks-empty'), 3);
      states.push({ state, ...geometry });
      if (evidenceDir) {
        await mkdir(evidenceDir, { recursive: true });
        await page.locator('.crawl-tasks-results-header').scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${evidenceDir}/${state}-${suffix}.png` });
      }
    }
    try {
      await page.goto(`/#crawl-tasks?task=${id}`);
      await expect(page.getByText('Loading crawl tasks...', { exact: true })).toBeVisible();
      await expect(total).not.toHaveText('0 tasks');
      await expect(page.getByText('Page 1 of 1', { exact: true })).toHaveCount(0);
      await record('initial-loading');
      releaseList();
      await expect(page.getByRole('alert')).toContainText('Controlled task list read unavailable.');
      await expect(total).toHaveText('Tasks unavailable');
      await expect(page.getByText(/outside the.*list/)).toHaveCount(0);
      await record('initial-error');
      phase = 'ready';
      const firstSuccess = page.waitForResponse(response => new URL(response.url()).pathname === '/api/crawl-jobs/tasks' && response.status() === 200);
      await refresh.focus(); await page.keyboard.press('Enter');
      const firstPayload = await (await firstSuccess).json();
      expect(firstPayload.total).toBe(baseline.total); expect(identity(firstPayload)).toEqual(identity(baseline));
      await expect(total).toHaveText(totalText(baseline.total));
      await expect(refresh).toHaveAttribute('aria-disabled', 'false');
      await expect(refresh).toBeFocused();
      const row = page.getByTestId(`crawl-task-row-${id}`);
      await row.evaluate(element => { window.acceptedCrawlRow = element; });
      await record('actual-ready');

      holdList('changed-filter-malformed');
      await page.getByRole('combobox', { name: 'Status', exact: true }).selectOption('queued');
      await expect(refresh).toHaveAttribute('aria-disabled', 'true');
      await expect(status).toContainText('All statuses');
      await expect(total).toHaveText(totalText(baseline.total));
      expect(await row.evaluate(element => element === window.acceptedCrawlRow)).toBe(true);
      await record('changed-filter-pending');
      releaseList();
      await expect(page.getByRole('alert')).toContainText('could not be confirmed');
      await expect(status).toContainText('All statuses');
      expect(await row.evaluate(element => element === window.acceptedCrawlRow)).toBe(true);
      await expect(page).toHaveURL(/status=queued/);
      await record('retained-malformed');
      phase = 'ready';
      const emptySuccess = page.waitForResponse(response => new URL(response.url()).pathname === '/api/crawl-jobs/tasks'
        && response.url().includes('status=queued') && response.status() === 200);
      await refresh.focus(); await page.keyboard.press('Enter');
      expect((await (await emptySuccess).json()).total).toBe(0);
      await expect(total).toHaveText('0 tasks');
      await expect(page.getByText('No tasks match these filters.', { exact: true })).toBeVisible();
      await expect(refresh).toHaveAttribute('aria-disabled', 'false');
      await record('actual-zero');
      holdList('empty-refresh-failure');
      await refresh.focus(); await page.keyboard.press('Enter');
      releaseList();
      await expect(page.getByRole('alert')).toContainText('Controlled task list read unavailable.');
      await expect(total).toHaveText('0 tasks');
      await expect(page.getByText('The last successful snapshot contained no matching tasks.', { exact: true })).toBeVisible();
      await expect(refresh).toHaveAttribute('aria-disabled', 'false');
      await record('known-empty-error');

      phase = 'ready';
      await page.getByRole('combobox', { name: 'Status', exact: true }).selectOption('all');
      await expect(row).toBeVisible(); await expect(refresh).toHaveAttribute('aria-disabled', 'false');
      const acceptedHash = new URL(page.url()).hash;
      holdList('manual-failure');
      const beforeList = listCalls(), beforeDetail = detailCalls();
      await refresh.focus(); await page.keyboard.press('Enter');
      await expect(refresh).toHaveAttribute('aria-busy', 'true');
      await expect(refresh).toBeFocused();
      await expect.poll(listCalls).toBe(beforeList + 1);
      await expect.poll(detailCalls).toBe(beforeDetail + 1);
      const pointerGeometry = async () => refresh.evaluate(button => {
        const rect = button.getBoundingClientRect(), css = getComputedStyle(button);
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height,
          centerHitsButton: button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)),
          focused: document.activeElement === button, mainScroll: button.closest('main').scrollTop,
          font: css.fontSize, outline: css.outlineStyle, cursor: css.cursor, nativeDisabled: button.disabled };
      });
      const beforePointerScroll = await pointerGeometry();
      await refresh.scrollIntoViewIfNeeded();
      const pointer = await pointerGeometry();
      expect(pointer.centerHitsButton).toBe(true); expect(pointer.nativeDisabled).toBe(false);
      expect(pointer.height).toBeGreaterThanOrEqual(44);
      expect(pointer.outline).not.toBe('none');
      if (evidenceDir) await writeFile(`${evidenceDir}/pointer-${suffix}.json`, JSON.stringify({ beforePointerScroll, pointer }, null, 2) + '\n');
      await page.mouse.click(pointer.x + pointer.width / 2, pointer.y + pointer.height / 2);
      await page.keyboard.press('Enter'); await page.keyboard.press('Space');
      await refresh.evaluate(button => button.click());
      expect(listCalls()).toBe(beforeList + 1); expect(detailCalls()).toBe(beforeDetail + 1);
      await expect(refresh).toBeFocused();
      releaseList();
      await expect(page.getByRole('alert')).toContainText('Controlled task list read unavailable.');
      await expect(refresh).toHaveAttribute('aria-disabled', 'false');
      await expect(refresh).toBeFocused();
      await record('retained-read-error');

      holdList('manual-success');
      detailGate = new Promise(resolve => { releaseDetail = resolve; releases.push(resolve); });
      const pendingList = listCalls(), pendingDetail = detailCalls();
      const actualList = page.waitForResponse(response => new URL(response.url()).pathname === '/api/crawl-jobs/tasks' && response.status() === 200);
      await refresh.focus(); await page.keyboard.press('Enter');
      await expect(refresh).toBeFocused();
      releaseList(); expect((await (await actualList).json()).total).toBe(baseline.total);
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(refresh).toHaveAttribute('aria-disabled', 'true');
      await refresh.evaluate(button => button.click());
      expect(listCalls()).toBe(pendingList + 1); expect(detailCalls()).toBe(pendingDetail + 1);
      await page.keyboard.press('Tab');
      const statusControl = page.getByRole('combobox', { name: 'Status', exact: true });
      await expect(statusControl).toBeFocused();
      releaseDetail();
      await expect(refresh).toHaveAttribute('aria-disabled', 'false');
      await expect(refresh).toHaveAttribute('aria-busy', 'false');
      await expect(statusControl).toBeFocused();
      expect(new URL(page.url()).hash).toBe(acceptedHash);
      await record('actual-recovery');
      await page.getByRole('button', { name: 'Audit events', exact: true }).click();
      await expect(page).toHaveURL(/view=events/);
      await expect(page.getByRole('heading', { name: 'Audit events', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Back to task details', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Task Details', exact: true })).toBeVisible();
      await expect(page.locator('.crawl-tasks-detail').locator('.crawl-task-id')).toHaveText(id);
      await expect(total).toHaveText(totalText(baseline.total));
      expect(commands).toEqual([]); expect(errors).toEqual([]);
      if (evidenceDir) await writeFile(`${evidenceDir}/states-${suffix}.json`, JSON.stringify({ width, scale, forcedColors,
        states, actualBaseline: { total: baseline.total, identities: identity(baseline) }, reads, commands, errors }, null, 2) + '\n');
    } finally { for (const release of releases) release(); }
  });
}
