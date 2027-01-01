import { expect, test, type Page } from '@playwright/test';

/** The Numbers page of the logic lab (D-161). */

const as = (page: Page, base: 2 | 8 | 10 | 16) => page.getByTestId(`numbers-as-${base}`);

test('a number shows in every base, with how, whichever way it is written', async ({ page }) => {
  await page.goto('/logic?tab=numbers');
  const input = page.getByTestId('numbers-input');
  await input.fill('২০২');
  await expect(as(page, 2)).toHaveText('1100 1010');
  await expect(as(page, 8)).toHaveText('312');
  await expect(as(page, 16)).toHaveText('CA');
  await expect(page.getByTestId('numbers-halvings').locator('tr')).toHaveCount(8);

  // The same number, written in hex; then a bit pressed.
  await page.getByTestId('numbers-base-16').click();
  await expect(input).toHaveValue('CA');
  await expect(page.getByTestId('numbers-groups-16')).toContainText('1100');
  await page.getByTestId('numbers-bit-1').click();
  await expect(input).toHaveValue('CB');
  await expect(as(page, 10)).toHaveText('203');

  // What cannot be is said, and nothing changes.
  await input.fill('1G');
  await expect(page.getByTestId('numbers-problem')).toBeVisible();
  await expect(as(page, 10)).toHaveText('203');
  await input.fill('1F');
  await expect(page.getByTestId('numbers-problem')).toBeHidden();
  await expect(as(page, 10)).toHaveText('31');

  // Fewer bits: the biggest that fits.
  await page.getByTestId('numbers-width-4').click();
  await expect(input).toHaveValue('F');
  await expect(page.getByTestId('numbers-bits').getByRole('button')).toHaveCount(4);
});

test('adding, subtracting and negative numbers are worked out bit by bit', async ({ page }) => {
  await page.goto('/logic?tab=numbers');
  const result = page.getByTestId('numbers-result');
  await page.getByTestId('numbers-a').fill('200');
  await page.getByTestId('numbers-b').fill('100');
  await expect(result).toContainText('= 300');
  await expect(result.locator('td')).toHaveText(['1', '0', '0', '1', '0', '1', '1', '0', '0']);
  await expect(page.getByTestId('numbers-note')).toBeVisible();
  await page.getByTestId('numbers-op--').click();
  await expect(result).toContainText('= 100');
  await page.getByTestId('numbers-a').fill('3');
  await page.getByTestId('numbers-b').fill('5');
  await expect(result).toContainText('= −2');
  await expect(page.getByTestId('numbers-note')).toContainText('1111 1110');
  await page.getByTestId('numbers-b').fill('');
  await expect(page.getByTestId('numbers-sum-problem')).toBeVisible();
  await expect(result).toHaveCount(0);

  await page.getByTestId('numbers-minus').fill('128');
  await expect(page.getByTestId('numbers-negative-result').locator('td')).toHaveText([
    ...'10000000',
  ]);
});

test('a number and a sum open as circuits that show the same', async ({ page }) => {
  await page.goto('/logic?tab=numbers&n=202');
  await page.getByTestId('numbers-open-number').click();
  await expect(page.getByTestId('logic-sheet-tab')).toBeVisible();
  await expect(page.locator('[data-element^="HEX"] [data-value]')).toHaveCount(2);
  await expect(page.locator('[data-kind="PROBE"] [data-value]')).toHaveAttribute(
    'data-value',
    '202',
  );

  await page.goto('/logic?tab=numbers&bits=4&a=9&b=8');
  await page.getByTestId('numbers-open-sum').click();
  await expect(page.locator('[data-kind="ADD4"]')).toBeVisible();
  await expect(page.locator('[data-kind="input"]')).toHaveCount(8);
});

test('the page fits every width, at every number of bits', async ({ page }) => {
  await page.goto('/logic?tab=numbers');
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const bits of [4, 8, 16]) {
      await page.getByTestId(`numbers-width-${bits}`).click();
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(wide, `${bits} bits at ${width}`).toBeLessThanOrEqual(width);
    }
  }
});
