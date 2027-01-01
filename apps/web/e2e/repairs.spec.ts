import { expect, test, type Page } from '@playwright/test';
import { pick } from './pick';

/** Broken circuits to mend (D-169). */

const strip = (page: Page) => page.getByTestId('repair');
async function wire(page: Page, from: string, to: string) {
  await pick(page, 'wire');
  for (const at of [from, to]) await page.locator(`[data-endpoint="${at}"]`).click();
  await pick(page, 'select');
}

test('a turned LED is found and turned back, and the next circuit follows', async ({ page }) => {
  await page.goto('/lessons');
  await page.getByTestId('path-stop-repair').click();
  await expect(page.getByTestId('repair-list').getByRole('button')).toHaveCount(10);
  await page.getByTestId('repair-open-1').click();
  await expect(page).toHaveURL('/fix/1');
  await page.getByTestId('run').click();
  await expect(page.locator('[data-part="LED1"]')).toHaveAttribute('data-led-state', 'reversed');
  // The lab does not say what is wrong, in its messages or by its hints.
  await expect(page.getByTestId('repair-quiet')).toBeAttached();
  await expect(page.getByTestId('messages')).toHaveCount(0);
  await expect(page.getByTestId('tab-messages')).toHaveCount(0);
  await expect(page.getByTestId('tutor')).toHaveCount(0);
  await page.getByTestId('repair-help').click();
  await expect(page.getByTestId('repair-helps')).toBeVisible();

  await page.locator('[data-hit="LED1"]').click();
  await page.getByTestId('flip').first().click();
  await expect(strip(page)).toHaveAttribute('data-mended', 'true');
  await expect(strip(page).locator('[data-stars]')).toHaveAttribute('data-stars', '2');
  await expect(page.getByTestId('repair-was')).toBeInViewport();
  await page.getByTestId('repair-next').click();
  await expect(page).toHaveURL('/fix/2');
  await expect(strip(page)).toHaveAttribute('data-mended', 'false');
  await page.goto('/lessons?stage=repair');
  await expect(page.getByTestId('repair-open-1')).toHaveAttribute('data-mended', 'true');
  await expect(page.getByTestId('repair-open-2')).toHaveAttribute('data-mended', 'false');
});

test('any way of mending counts, and starting again breaks it again', async ({ page }) => {
  await page.goto('/fix/2');
  await page.getByTestId('run').click();
  // The meter tells the two columns apart, and nothing lies over what it says.
  await pick(page, 'probe');
  await page.locator('[data-endpoint="BB1.b11"]').click();
  const reading = page.getByTestId('probe-reading');
  await expect(reading).toHaveAttribute('data-volts', /^-?0\.0/);
  await page.locator('[data-endpoint="BB1.b10"]').click();
  await expect(reading).not.toHaveAttribute('data-volts', /^-?0\.0/);
  const clear = await reading.evaluate((e) => {
    const box = e.getBoundingClientRect();
    const top = document.elementFromPoint(box.left + 8, box.top + box.height / 2);
    return top !== null && e.parentElement!.contains(top);
  });
  expect(clear).toBe(true);
  await page.getByTestId('probe-clear').click();
  await pick(page, 'select');
  const led = page.locator('[data-part="LED1"]');
  await expect(led).toHaveAttribute('data-led-state', 'off');
  // The wire stays where it is: another joins the two columns.
  await page.getByTestId('run').click();
  await wire(page, 'BB1.b11', 'BB1.b10');
  await page.getByTestId('repair-again').click();
  await expect(page.locator('[data-wire]')).toHaveCount(4);
  await wire(page, 'BB1.b11', 'BB1.b10');
  await page.getByTestId('run').click();
  await expect(strip(page)).toHaveAttribute('data-mended', 'true');
  await expect(strip(page).locator('[data-stars]')).toHaveAttribute('data-stars', '3');
});

test('a button circuit is mended only once the button has been tried', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'the wire is carried with a mouse');
  await page.goto('/fix/5');
  await page.locator('[data-hit="W5"]').click({ force: true });
  await page.keyboard.press('Delete');
  await expect(page.locator('[data-wire]')).toHaveCount(5);
  await wire(page, 'BB1.b16', 'BB1.b21');
  await page.getByTestId('run').click();
  await expect(page.locator('[data-goal="released-dark"]')).toHaveAttribute('data-seen', 'true');
  await expect(strip(page)).toHaveAttribute('data-mended', 'false');
  await page.locator('[data-press="SW1"]').hover();
  await page.mouse.down();
  await expect(strip(page)).toHaveAttribute('data-mended', 'true');
  await page.mouse.up();
});

test('a motor and a sensor on the UNO are mended with a wire', async ({ page }) => {
  for (const [n, from, to] of [
    [7, 'UNO1.gnd', 'BB1.tn2'],
    [9, 'BB1.tp11', 'BB1.a12'],
  ] as const) {
    await page.goto(`/fix/${n}`);
    await wire(page, from, to);
    await page.getByTestId('run').click();
    await expect(strip(page)).toHaveAttribute('data-mended', 'true', { timeout: 20_000 });
  }
});

test('the strip and the list fit every width, and a wrong number leads to the list', async ({
  page,
}) => {
  await page.goto('/fix/99');
  await expect(page).toHaveURL('/lessons?stage=repair');
  for (const at of ['/lessons?stage=repair', '/fix/7'])
    for (const width of [360, 768, 1024, 1366]) {
      await page.setViewportSize({ width, height: 768 });
      await page.goto(at);
      await expect(page.getByTestId(at.includes('fix') ? 'repair' : 'repair-list')).toBeVisible();
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(wide, `${at} at ${width}`).toBeLessThanOrEqual(width);
    }
});
