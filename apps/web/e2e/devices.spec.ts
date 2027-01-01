import { expect, test, type Page } from '@playwright/test';

/** The digital devices page of the logic lab (D-167). */

const lit = (page: Page) =>
  page
    .locator('[data-testid^="device-out-"][data-on="true"]')
    .evaluateAll((all) => all.map((e) => e.getAttribute('data-testid')!.slice(11)).join());

test('adders, an encoder and a decoder answer their switches, in the lamps and the table', async ({
  page,
}) => {
  await page.goto('/logic?tab=devices');
  const now = page.locator('[data-testid="device-table"] tr[data-now="true"] td');
  await expect(now).toHaveText(['1', '0', '0', '1']);
  await page.getByTestId('device-in-B').click();
  await expect(now).toHaveText(['1', '1', '1', '0']);
  await expect(page.getByTestId('device-says')).toContainText('1 + 1 = 2');

  await page.getByTestId('devices-device-full').click();
  for (const pin of ['B', 'Cin']) await page.getByTestId(`device-in-${pin}`).click();
  expect(await lit(page)).toBe('Cout,S');

  // One line of an encoder at a time.
  await page.getByTestId('devices-device-encoder').click();
  await page.getByTestId('devices-form-8').click();
  await page.getByTestId('device-in-D6').click();
  await expect(page.getByTestId('device-in-D0')).toHaveAttribute('aria-pressed', 'false');
  expect(await lit(page)).toBe('A,B');

  await page.getByTestId('devices-device-decoder').click();
  await page.getByTestId('device-in-B').click();
  expect(await lit(page)).toBe('D3');
  await expect(page.getByTestId('device-equations').locator('li')).toHaveCount(4);
});

test('a register keeps its bits until the clock, and a counter counts by itself', async ({
  page,
}) => {
  await page.goto('/logic?tab=devices&device=register');
  expect(await lit(page)).toBe('');
  await page.getByTestId('device-clock').click();
  expect(await lit(page)).toBe('Q3');
  await page.getByTestId('device-in-D0').click();
  expect(await lit(page)).toBe('Q3');
  await page.getByTestId('device-clock').click();
  expect(await lit(page)).toBe('Q3,Q0');
  await page.getByTestId('devices-form-shift').click();
  for (let i = 0; i < 2; i++) await page.getByTestId('device-clock').click();
  expect(await lit(page)).toBe('Q0,Q1');

  await page.getByTestId('devices-device-counter').click();
  await page.getByTestId('devices-form-2').click();
  const past = page.getByTestId('device-past').locator('tbody tr');
  for (let i = 0; i < 5; i++) await page.getByTestId('device-clock').click();
  await expect(past).toHaveCount(6);
  await expect(past.last().locator('td')).toHaveText(['৫', '0', '1', '১']);
  await page.getByTestId('device-clear').click();
  await expect(past).toHaveCount(1);
  await page.getByTestId('device-run').click();
  await expect(past).toHaveCount(3);
  await page.getByTestId('device-run').click();
});

test('a device runs on the logic sheet, and its questions are answered with the reason', async ({
  page,
}) => {
  await page.goto('/logic?tab=devices&device=counter');
  const asked = page.getByTestId('device-asked');
  for (let i = 0; i < 3; i++) {
    const before = await asked.textContent();
    await page
      .locator(`[data-testid="device-choice"][data-right="${i !== 1}"]`)
      .first()
      .click();
    await expect(page.getByTestId('device-verdict')).toHaveAttribute('data-right', String(i !== 1));
    await page.getByTestId('device-next').click();
    await expect(asked).not.toHaveText(before!);
    await expect(page.getByTestId('device-verdict')).toHaveCount(0);
  }
  await page.getByTestId('device-to-sheet').click();
  await expect(page.getByTestId('logic-sheet-tab')).toBeVisible();
  await expect(page.locator('[data-kind="TFF"]')).toHaveCount(4);
});

test('every device fits every width', async ({ page }) => {
  for (const at of ['full', 'encoder&form=8', 'decoder&form=8', 'register', 'counter']) {
    await page.goto(`/logic?tab=devices&device=${at}`);
    for (const width of [360, 768, 1024, 1366]) {
      await page.setViewportSize({ width, height: 768 });
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(wide, `${at} at ${width}`).toBeLessThanOrEqual(width);
    }
  }
});
