import { expect, test, type Page } from '@playwright/test';
import { pick } from './pick';

/** The kit lessons: the list, a lesson's steps checked by the lab, and progress kept on the device. */

const tap = (page: Page, endpoint: string) => page.locator(`[data-endpoint="${endpoint}"]`).click();
async function place(page: Page, tool: string, hole: string) {
  await pick(page, tool);
  await tap(page, hole);
}
async function wire(page: Page, pairs: [string, string][]) {
  await pick(page, 'wire');
  for (const [from, to] of pairs) {
    await tap(page, from);
    await tap(page, to);
  }
  await pick(page, 'select');
}
const checks = (page: Page) => page.getByTestId('lesson-check');
async function expectStepDone(page: Page) {
  await expect(checks(page).and(page.locator('[data-passed="false"]'))).toHaveCount(0, {
    timeout: 15_000,
  });
}

/** Marks lessons finished in this browser, as if each had been worked through. */
async function finish(page: Page, lessons: Record<string, number>) {
  await page.evaluate(async (all) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('banglalab');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const store = db.transaction('projects', 'readwrite').objectStore('projects');
    for (const [id, steps] of Object.entries(all))
      store.put({
        id: `done-${id}`,
        name: id,
        createdAt: 1,
        updatedAt: 1,
        circuit: { schemaVersion: 2, breadboards: [], components: [], wires: [] },
        programs: {},
        lesson: { id, step: 0, done: Array.from({ length: steps }, (_, i) => i), seen: [] },
      });
    await new Promise((resolve) => (store.transaction.oncomplete = resolve));
    db.close();
  }, lessons);
}

test('the lessons are a path: one stage at a time, nothing locked (D-168)', async ({ page }) => {
  await page.goto('/');
  // On a phone the page links are behind the menu.
  if (await page.getByTestId('menu').isVisible()) await page.getByTestId('menu').click();
  await page.getByTestId('nav-lessons').click();
  await expect(page).toHaveURL(/\/lessons$/);
  const cards = page.getByTestId('lesson-card');
  const stage = page.getByTestId('stage');
  await expect(stage).toHaveAttribute('data-stage', 'display');
  await expect(cards).toHaveCount(6);
  await expect(cards.first()).toHaveAttribute('data-lesson', 'esp32-blink');
  await expect(cards.first()).toHaveAttribute('data-next', 'true');
  await expect(page.getByTestId('path-next')).toHaveAttribute('data-goes-to', 'esp32-blink');

  // Every lesson is on one of the stages, and each can be started.
  let all = 0;
  for (const id of ['display', 'sensors', 'motors', 'comms', 'projects', 'logic']) {
    await page.getByTestId(`path-stop-${id}`).click();
    await expect(stage).toHaveAttribute('data-stage', id);
    const more = page.getByTestId('stage-more');
    if ((await more.count()) > 0) await more.click();
    all += await cards.count();
    await expect(page.getByTestId('lesson-start').and(page.locator(':disabled'))).toHaveCount(0);
  }
  expect(all).toBe(53);
  await page.goBack();
  await expect(stage).toHaveAttribute('data-stage', 'projects');
  // A project names the lessons worth taking first, and they are a press away.
  await cards.first().getByTestId('lesson-after').getByRole('link').first().click();
  await expect(stage).toHaveAttribute('data-stage', 'sensors');
  // A link to one of a stage's further lessons opens them.
  await page.goto('/lessons#dust-sensor');
  await expect(page.locator('[data-lesson="dust-sensor"]')).toBeInViewport();
  for (const width of [360, 768, 1024, 1366]) {
    await page.setViewportSize({ width, height: 768 });
    const wide = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(wide, String(width)).toBeLessThanOrEqual(width);
  }
});

test('the path goes on from what is finished, and says which projects one is ready for', async ({
  page,
}) => {
  await page.goto('/lessons');
  await expect(page.getByTestId('path-ready')).toBeVisible();
  await expect(page.getByTestId('path-ready').getByRole('link')).toHaveCount(0);
  await finish(page, {
    'esp32-blink': 4,
    'led-resistor': 5,
    'push-button': 4,
    'rgb-led': 3,
    buzzer: 3,
    'oled-display': 3,
    'ldr-module': 5,
    'pir-motion': 5,
  });
  await page.reload();
  // The first stage is done, so it opens on the second, at what comes next there.
  await expect(page.getByTestId('stage')).toHaveAttribute('data-stage', 'sensors');
  await expect(page.getByTestId('path-next')).toHaveAttribute('data-goes-to', 'dht11');
  await expect(page.getByTestId('path-progress')).toContainText('৮');
  const ready = page.getByTestId('path-ready').getByRole('link');
  await expect(ready).toHaveCount(2);
  await ready.first().click();
  await expect(page.getByTestId('stage')).toHaveAttribute('data-stage', 'projects');
  const light = page.locator('[data-lesson="street-light"]');
  await expect(light).toBeInViewport();
  await expect(light.getByTestId('lesson-after').getByRole('link')).toHaveCount(0);
  await page.getByTestId('path-go').click();
  await expect(page.getByTestId('lesson-panel')).toHaveAttribute('data-lesson', 'dht11');
  await expect(page.getByTestId('lesson-panel')).toContainText('সেন্সর');
});

test('Run in a lesson says what the lesson asked for is still missing, and points at it', async ({
  page,
}) => {
  await page.goto('/lessons');
  await page.locator('[data-lesson="esp32-blink"]').getByTestId('lesson-start').click();
  await expect(page.getByTestId('lesson-panel')).toHaveAttribute('data-lesson', 'esp32-blink');
  await page.getByTestId('lesson-next').click();

  // Step 2 asks for the LED and its resistor wired to D2 and GND. The GND wire is left out.
  await page.getByTestId('tab-circuit').click();
  await place(page, 'resistor', 'BB1.c20');
  await place(page, 'led', 'BB1.e24');
  await wire(page, [['ESP1.d2', 'BB1.a20']]);

  // Run anyway: the circuit runs, and the lab says what is missing, from which step.
  await page.getByTestId('run').click();
  await expect(page.getByTestId('run')).toHaveAttribute('aria-pressed', 'true');
  const card = page.getByTestId('run-check');
  await expect(card).toBeVisible();
  await expect(card.getByTestId('run-check-item')).toHaveCount(1);
  await expect(card).toContainText(/GND/);
  await expect(card).toContainText(/ধাপ ২|step 2/);
  // It points at both ends of the missing connection: the LED's short leg, and the
  // board's two ground sockets, as either will do.
  const rings = page.getByTestId('run-check-ring');
  await expect(rings).toHaveCount(3);
  for (const place of ['BB1.e25', 'ESP1.gnd1', 'ESP1.gnd2']) {
    await expect(page.locator(`[data-ring="${place}"]`)).toHaveCount(1);
  }
  await card.getByTestId('run-check-show').click();
  await expect(rings).toHaveCount(0);
  await card.getByTestId('run-check-show').click();
  await expect(rings).toHaveCount(3);

  // Fixed while it runs, the item goes, and the card with it.
  await page.getByTestId('run').click();
  await wire(page, [['ESP1.gnd2', 'BB1.a25']]);
  await expect(card).toHaveCount(0);
  await expect(rings).toHaveCount(0);

  // Built as asked, Run says nothing.
  await page.getByTestId('run').click();
  await expect(page.getByTestId('run')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(300);
  await expect(card).toHaveCount(0);
});

test('in a lesson, a pin name is drawn as a wire end, striped by what the pin is for', async ({
  page,
}) => {
  await page.goto('/lessons');
  await page.locator('[data-lesson="led-resistor"]').getByTestId('lesson-start').click();
  const panel = page.getByTestId('lesson-panel');
  await panel.getByTestId('lesson-step').nth(1).click();
  // 3V3 is a power pin: the red stripe. Other bold words, like a part's name, stay plain.
  const pin = panel.locator('.pin', { hasText: '3V3' }).first();
  await expect(pin).toHaveAttribute('data-pin', 'power');
  await expect(panel.locator('.pin', { hasText: 'LED' })).toHaveCount(0);
});

test('a lesson in hand is offered on the home page, with its steps as LEDs', async ({ page }) => {
  await page.goto('/lessons');
  await page.locator('[data-lesson="led-resistor"]').getByTestId('lesson-start').click();
  await expect(page).toHaveURL(/\/lab\//);
  const lab = page.url();

  await page.goto('/');
  const resume = page.getByTestId('lesson-resume');
  await expect(resume).toContainText(/LED আর তার রেজিস্টর|An LED and its resistor/);
  // Five steps, and exactly one of them in hand. (The lab may already have
  // ticked the first step, which asks for nothing to be built.)
  const leds = resume.getByTestId('led-row').locator('.led');
  await expect(leds).toHaveCount(5);
  await expect(leds.and(page.locator('[data-led="now"]'))).toHaveCount(1);
  await resume.getByTestId('lesson-resume-open').click();
  await expect(page).toHaveURL(lab);

  // On the path, that lesson is the one that stands out.
  await page.goto('/lessons');
  await expect(page.locator('[data-lesson="led-resistor"]')).toHaveAttribute(
    'data-state',
    'started',
  );
});

test('a project opens with its own numbering and its battery in place', async ({ page }) => {
  await page.goto('/lessons?stage=projects');
  const robot = page.locator('[data-lesson="obstacle-robot"]');
  await robot.getByTestId('lesson-start').click();
  const panel = page.getByTestId('lesson-panel');
  await expect(panel).toHaveAttribute('data-lesson', 'obstacle-robot');
  await expect(panel).toContainText(/প্রজেক্ট.*৮|Projects.*8/);
  await expect(page.locator('[data-part="BAT1"]')).toBeVisible();
  await expect(page.locator('[data-part="ESP1"]')).toBeVisible();
});

test('the first lesson is checked step by step, and its progress is kept', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/lessons');
  await page.getByTestId('lesson-start').first().click();
  await expect(page).toHaveURL(/\/lab\//);
  const panel = page.getByTestId('lesson-panel');
  await expect(panel).toHaveAttribute('data-lesson', 'esp32-blink');
  await expect(page.locator('[data-part="ESP1"]')).toBeVisible();

  // Step 1 is read and passed.
  await page.getByTestId('lesson-next').click();

  // Step 2: the LED and its resistor, wired to D2. Nothing is done until it is all there.
  await expect(checks(page)).toHaveCount(4);
  await expect(checks(page).first()).toHaveAttribute('data-passed', 'false');
  await page.getByTestId('tab-circuit').click();
  await place(page, 'resistor', 'BB1.c20'); // c20 – c24
  await place(page, 'led', 'BB1.e24'); // e24 – e25
  await wire(page, [
    ['ESP1.d2', 'BB1.a20'],
    ['ESP1.gnd2', 'BB1.a25'],
  ]);
  await page.getByTestId('tab-lesson').click();
  await expectStepDone(page);
  await expect(page.getByTestId('lesson-step').nth(1)).toHaveAttribute('data-done', 'true');
  await page.getByTestId('lesson-next').click();

  // Step 3: the lesson's program goes on the board.
  await expect(checks(page).first()).toHaveAttribute('data-passed', 'false');
  await page.getByTestId('lesson-program').click();
  await expectStepDone(page);
  await page.getByTestId('lesson-next').click();

  // Step 4: run it, and see the LED both lit and dark.
  await page.getByTestId('run').click();
  await expect(page.getByTestId('lesson-finished')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('lesson-open-next')).toBeVisible();
  await page.getByTestId('run').click();

  // Kept on this device: after a reload the lesson is still finished.
  await page.reload();
  await expect(page.getByTestId('lesson-finished')).toBeVisible();
  await page.goto('/lessons');
  await expect(page.getByTestId('lesson-card').first()).toHaveAttribute('data-state', 'done');
  await expect(page.getByTestId('lesson-card').nth(1)).toHaveAttribute('data-state', 'new');
});

test('a step that is not done says what is still missing', async ({ page }) => {
  await page.goto('/lessons');
  await page.getByTestId('lesson-start').nth(1).click(); // the LED and its resistor
  await expect(page.getByTestId('lesson-panel')).toHaveAttribute('data-lesson', 'led-resistor');
  await page.getByTestId('lesson-next').click();
  // The LED straight on 3V3, without its resistor: joined, but not as the step asks.
  await page.getByTestId('tab-circuit').click();
  await place(page, 'led', 'BB1.e24');
  await wire(page, [
    ['ESP1.3v3', 'BB1.a24'],
    ['ESP1.gnd2', 'BB1.a25'],
  ]);
  await page.getByTestId('tab-lesson').click();
  await expect(checks(page).nth(0)).toHaveAttribute('data-passed', 'true'); // an LED is there
  await expect(checks(page).nth(1)).toHaveAttribute('data-passed', 'false'); // no resistor
  await expect(checks(page).nth(2)).toHaveAttribute('data-passed', 'true'); // its − to GND
  await expect(page.getByTestId('lesson-step').nth(1)).toHaveAttribute('data-done', 'false');
});

test('the private handbook text is not in an ordinary build', async ({ page }) => {
  await page.goto('/lessons');
  await page.getByTestId('lesson-start').first().click();
  await expect(page.getByTestId('lesson-panel')).toBeVisible();
  await expect(page.getByTestId('lesson-handbook')).toHaveCount(0);
});

test('a lesson on the logic sheet opens there, and checks what is built on it', async ({
  page,
}) => {
  await page.goto('/lessons?stage=logic');
  await page.locator('[data-lesson="half-adder"]').getByTestId('lesson-start').click();
  await expect(page.getByTestId('lesson-panel')).toHaveAttribute('data-lesson', 'half-adder');
  // The lab opens on the sheet, not the breadboard.
  await expect(page.getByTestId('sheet-canvas')).toBeVisible();
  const svg = page.getByTestId('sheet-canvas');
  const tap = async (gx: number, gy: number) => {
    const box = (await svg.boundingBox())!;
    await svg.click({ position: { x: (gx / 40) * box.width, y: (gy / 24) * box.height } });
  };
  await page.getByTestId('sheet-tool-input').click();
  await tap(3, 3);
  await tap(3, 9);
  await expect(checks(page).and(page.locator('[data-passed="false"]'))).toHaveCount(0);
});
