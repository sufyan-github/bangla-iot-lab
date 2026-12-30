import { expect, test } from '@playwright/test';

/** The Gates page of the logic lab (D-162). */

test('a gate answers its switches, in the picture, the table and beside the others', async ({
  page,
}) => {
  await page.goto('/logic');
  await page.getByTestId('logic-tab-gates').click();
  const now = page.locator('[data-testid="gates-table"] tr[data-now="true"] td');
  await expect(now).toHaveText(['1', '0', '0']); // AND, with A on
  await page.getByTestId('gates-switch-B').click();
  await expect(now).toHaveText(['1', '1', '1']);
  await expect(page.getByTestId('gates-all-XOR')).toHaveAttribute('data-value', '0');
  await expect(page.getByTestId('gates-all-NAND')).toHaveAttribute('data-value', '0');

  await page.getByTestId('gates-gate-XOR').click();
  await expect(now).toHaveText(['1', '1', '0']);
  await expect(page.getByTestId('gates-chip')).toContainText('74HC86');
  await page.getByTestId('gates-inputs-3').click();
  await page.getByTestId('gates-switch-C').click();
  await expect(now).toHaveText(['1', '1', '1', '1']);
  await expect(page.getByTestId('gates-equation')).toHaveText('Y = A ⊕ B ⊕ C');

  // One input, whatever was chosen for the gate before.
  await page.getByTestId('gates-gate-NOT').click();
  await expect(now).toHaveText(['1', '0']);
  await expect(page.getByTestId('gates-inputs')).toHaveCount(0);
  // The others still need B: its switch is beside them.
  await expect(page.getByTestId('gates-switch-B')).toHaveCount(0);
  await expect(page.getByTestId('gates-all-AND')).toHaveAttribute('data-value', '1');
  await page.getByTestId('gates-all-switch-B').click();
  await expect(page.getByTestId('gates-all-AND')).toHaveAttribute('data-value', '0');
  await page.getByTestId('gates-all-AND').click();
  await expect(page.getByTestId('gates-rule')).toBeVisible();
  await expect(page.getByTestId('gates-gate-AND')).toHaveAttribute('aria-pressed', 'true');
});

test('a gate goes on to its equation, and to the sheet, alone or from NAND', async ({ page }) => {
  await page.goto('/logic?tab=gates&gate=XNOR');
  await page.getByTestId('gates-to-equation').click();
  await expect(page.getByTestId('logic-equation')).toHaveValue("Y = (A ⊕ B)'");
  await expect(page.getByTestId('logic-original')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('gates-equation')).toHaveText("Y = (A ⊕ B)'");

  await page.getByTestId('gates-nand-show').click();
  await expect(page.getByTestId('gates-nand-diagram')).toBeVisible();
  await page.getByTestId('gates-nand-sheet').click();
  await expect(page.getByTestId('logic-sheet-tab')).toBeVisible();
  await expect(page.locator('[data-kind="NAND"]')).toHaveCount(5);
});

test('the page fits every width, for every gate', async ({ page }) => {
  await page.goto('/logic?tab=gates&inputs=4');
  await page.getByTestId('gates-nand-show').click();
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const gate of ['AND', 'XOR', 'XNOR', 'BUF']) {
      await page.getByTestId(`gates-gate-${gate}`).click();
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(wide, `${gate} at ${width}`).toBeLessThanOrEqual(width);
    }
  }
});
