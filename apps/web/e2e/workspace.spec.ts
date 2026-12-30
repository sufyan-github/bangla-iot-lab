import { expect, test, type Page } from '@playwright/test';
import { nothingChosen } from './panels';
import { pick, showView } from './pick';

/**
 * How the lab's screen is shared out (D-106): the parts list and the work
 * panel are narrow rails, so the board has the room. The parts list starts
 * kept open beside it (D-119). These tests start from a browser that has
 * chosen nothing.
 */
test.use({ storageState: nothingChosen });

const widthOf = (page: Page, testid: string) =>
  page.getByTestId(testid).evaluate((element) => Math.round(element.getBoundingClientRect().width));

async function openLedExample(page: Page) {
  await page.goto('/');
  await page.getByTestId('open-example').click();
  await expect(page.getByTestId('canvas-frame')).toBeVisible();
}

test.describe('on a wide screen', () => {
  test.skip(({ isMobile }) => isMobile, 'the rails open under a mouse');

  test('the parts list starts beside the board; its button hides it and brings it back', async ({
    page,
  }) => {
    await openLedExample(page);
    const rail = page.getByTestId('parts-rail');
    const toggle = page.getByTestId('parts-keep');
    // Open beside the board (D-119): the board is narrower, nothing covers it.
    await expect(rail).toHaveAttribute('data-kept', 'true');
    await expect(rail).toHaveAttribute('data-open', 'true');
    await expect(page.getByTestId('parts-search')).toBeVisible();
    await expect(toggle).toHaveAccessibleName('যন্ত্রাংশের তালিকা লুকাও');
    const besideIt = await widthOf(page, 'canvas-frame');
    expect(besideIt).toBeLessThan(1200);

    // Picking a part leaves it open.
    await page.getByTestId('tool-led').click();
    await expect(page.getByTestId('tool-led')).toHaveAttribute('aria-pressed', 'true');
    await expect(rail).toHaveAttribute('data-open', 'true');

    // Its button hides it at once, though the pointer is on it, and the board has the room.
    await toggle.click();
    await expect(rail).toHaveAttribute('data-kept', 'false');
    await expect(rail).toHaveAttribute('data-open', 'false');
    await expect(page.getByTestId('parts-search')).toHaveCount(0);
    expect(await widthOf(page, 'canvas-frame')).toBeGreaterThan(1200);

    // Still hidden after a reload; the same button, folded, brings it back.
    await page.reload();
    await expect(page.getByTestId('parts-rail')).toHaveAttribute('data-kept', 'false');
    await page.mouse.move(700, 400);
    await expect(page.getByTestId('parts-rail')).toHaveAttribute('data-open', 'false');
    await expect(toggle).toHaveAccessibleName('যন্ত্রাংশের তালিকা খুলে রাখো');
    await toggle.click();
    await expect(page.getByTestId('parts-rail')).toHaveAttribute('data-kept', 'true');
    await expect(page.getByTestId('parts-search')).toBeVisible();
    await page.mouse.move(700, 400);
    await expect(page.getByTestId('parts-rail')).toHaveAttribute('data-open', 'true');
    expect(await widthOf(page, 'canvas-frame')).toBe(besideIt);
  });

  test('hidden, the parts leave the board the room and open under the pointer', async ({
    page,
  }) => {
    await openLedExample(page);
    const rail = page.getByTestId('parts-rail');
    await page.getByTestId('parts-keep').click();
    await page.mouse.move(700, 400);
    await expect(rail).toHaveAttribute('data-open', 'false');
    // Of 1366 px, the two rails take 140: the board has the rest.
    expect(await widthOf(page, 'canvas-frame')).toBeGreaterThan(1200);

    // Under the pointer the list widens to show names, and a part stays where it was.
    const led = page.getByTestId('tool-led');
    await led.scrollIntoViewIfNeeded();
    const before = await led.boundingBox();
    await rail.hover();
    await expect(rail).toHaveAttribute('data-open', 'true');
    await expect(page.getByTestId('parts-search')).toBeVisible();
    const after = await led.boundingBox();
    expect(after!.y).toBe(before!.y);
    expect(after!.x).toBe(before!.x);

    // Open, it is 200 px wide with its edge. It has no scrollbar: a fading edge says
    // there is more below, and a press on it goes there; then there is more above too.
    // (It widens over 150 ms: wait for it.)
    await expect.poll(() => widthOf(page, 'parts-drawer')).toBe(199);
    const list = page.getByTestId('parts-list');
    expect(await list.evaluate((el) => (el as HTMLElement).offsetWidth - el.clientWidth)).toBe(0);
    await expect(page.getByTestId('parts-more-up')).toHaveCount(0);
    await page.getByTestId('parts-more-down').click();
    await expect(page.getByTestId('parts-more-up')).toBeVisible();
    expect(await list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await list.evaluate((el) => el.scrollTo({ top: 0 }));

    // Picking a part folds the list at once, so the board is clear to place it.
    await led.click();
    await expect(led).toHaveAttribute('aria-pressed', 'true');
    await expect(rail).toHaveAttribute('data-open', 'false');
    await expect(page.getByTestId('parts-search')).toHaveCount(0);
  });

  test('the work panel opens over the board, and can be kept open', async ({ page }) => {
    await openLedExample(page);
    const panel = page.getByTestId('work-panel');
    const body = page.getByTestId('work-panel-body');
    await expect(panel).toHaveAttribute('data-open', 'false');
    await expect(body).toBeHidden();
    const board = await widthOf(page, 'canvas-frame');

    // Under the pointer it opens over the board, which keeps its size; Run stays in reach.
    await page.getByTestId('tab-circuit').hover();
    await expect(body).toBeVisible();
    expect(await widthOf(page, 'canvas-frame')).toBe(board);
    await expect(page.getByTestId('run')).toBeInViewport();
    await page.getByTestId('run').hover();
    await expect(body).toBeHidden();

    // Kept open, it stands beside the board, and is still there after a reload.
    await page.getByTestId('tab-circuit').hover();
    await page.getByTestId('panel-keep').click();
    await expect(panel).toHaveAttribute('data-kept', 'true');
    await page.getByTestId('run').hover();
    await expect(body).toBeVisible();
    expect(await widthOf(page, 'canvas-frame')).toBeLessThan(board);
    await page.reload();
    await expect(page.getByTestId('work-panel')).toHaveAttribute('data-kept', 'true');
    await expect(page.getByTestId('work-panel-body')).toBeVisible();
  });

  test('"the board alone" puts both rails away, and brings them back', async ({ page }) => {
    await openLedExample(page);
    const only = page.getByTestId('canvas-only');
    await only.click();
    await expect(only).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('parts-rail')).toHaveCount(0);
    await expect(page.getByTestId('work-panel')).toHaveCount(0);
    expect(await widthOf(page, 'canvas-frame')).toBe(1366);
    await only.click();
    await expect(page.getByTestId('parts-rail')).toBeVisible();
    await expect(page.getByTestId('work-panel')).toBeVisible();
  });

  test('a part is still picked and placed with the rails folded', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('new-project').click();
    await page.getByTestId('parts-keep').click();
    await pick(page, 'resistor');
    await page.locator('[data-endpoint="BB1.a5"]').click();
    await expect(page.locator('[data-part="R1"]')).toBeVisible();
  });
});

test.describe('on a phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'the bar under the board (D-164)');
  const scale = (page: Page) =>
    page.evaluate(
      () =>
        document.querySelector<SVGSVGElement>('[data-testid="canvas-frame"] svg')!.getScreenCTM()!
          .a,
    );

  test('opens on the whole circuit, with run in reach; a wire brings the board close', async ({
    page,
  }) => {
    await openLedExample(page);
    for (const part of ['BB1', 'BAT1'])
      await expect(page.locator(`[data-hit="${part}"]`)).toBeInViewport({ ratio: 0.99 });
    await expect(page.locator('[data-part="LED1"]')).toBeInViewport();
    await expect(page.getByTestId('run')).toBeInViewport({ ratio: 1 });
    const far = await scale(page);
    await page.getByTestId('tool-wire').click();
    await expect.poll(() => scale(page)).toBeGreaterThanOrEqual(1);
    await page.getByTestId('tool-select').click();
    await expect.poll(() => scale(page)).toBeCloseTo(far, 2);
  });

  test('a tapped part is looked at close, a tap beside it shows the whole again', async ({
    page,
  }) => {
    await openLedExample(page);
    const far = await scale(page);
    const box = (await page.locator('[data-hit="R1"]').boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(() => scale(page)).toBeGreaterThanOrEqual(1);
    const handle = page.locator('[data-handle^="R1"]').first();
    await expect(handle).toBeInViewport({ ratio: 1 });
    // On the bare mat above the breadboard: nothing is chosen.
    const mat = await page.evaluate(() => {
      const svg = document.querySelector<SVGSVGElement>('[data-testid="canvas-frame"] svg')!;
      const at = new DOMPoint(480, -20).matrixTransform(svg.getScreenCTM()!);
      return { x: at.x, y: at.y };
    });
    await page.touchscreen.tap(Math.min(300, Math.max(60, mat.x)), Math.max(140, mat.y));
    await expect.poll(() => scale(page)).toBeCloseTo(far, 2);
  });

  test('the parts are a sheet that opens from the bar and goes once one is picked', async ({
    page,
  }) => {
    await openLedExample(page);
    const sheet = page.getByTestId('parts-rail');
    await expect(sheet).toBeHidden();
    await page.getByTestId('parts-open').click();
    await expect(sheet).toBeVisible();
    // A tap on the board puts it away again.
    await page.touchscreen.tap(200, 110);
    await expect(sheet).toBeHidden();
    await page.getByTestId('parts-open').click();
    await page.getByTestId('tool-led').click();
    await expect(sheet).toBeHidden();
    await expect(page.getByTestId('canvas-hint')).toContainText('LED');
    await page.locator('[data-endpoint="BB1.a25"]').click();
    await expect(page.locator('[data-part="LED2"]')).toBeVisible();
  });

  test('a lesson says its step under the board, and goes on from there', async ({ page }) => {
    await page.goto('/lessons');
    await page.getByTestId('lesson-start').first().click();
    const step = page.getByTestId('phone-step');
    await expect(step).toContainText(/ধাপ ১/);
    await expect(step).toHaveAttribute('data-done', 'true');
    await page.getByTestId('phone-next-step').click();
    await expect(step).toContainText(/ধাপ ২/);
    await expect(step).toHaveAttribute('data-done', 'false');
    // With a tool in hand the line is about the tool.
    await page.getByTestId('tool-wire').click();
    await expect(step).toHaveCount(0);
    await expect(page.getByTestId('canvas-hint')).toBeVisible();
    await page.getByTestId('tool-select').click();
    await page.getByTestId('phone-read-step').click();
    await expect(page.getByTestId('lesson-panel')).toBeInViewport();
  });

  test('fits a small phone, and comes back from the diagram', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await openLedExample(page);
    await page.getByTestId('tool-wire').click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      360,
    );
    await expect(page.getByTestId('run')).toBeInViewport({ ratio: 1 });
    await showView(page, 'diagram');
    await page.getByTestId('back-to-board').click();
    await expect(page.locator('[data-part="LED1"]')).toBeVisible();
  });
});
