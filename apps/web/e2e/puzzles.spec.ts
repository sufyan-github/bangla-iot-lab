import { expect, test } from '@playwright/test';

/** The way in for each level, and the gate puzzles, of the logic lab (D-166). */

test('a level has its own path, each step leads to its page, and the level is kept', async ({
  page,
}) => {
  const leads: Record<string, [string, string][]> = {
    school: [
      ['gate', 'gates-one'],
      ['puzzle', 'logic-puzzle-tab'],
      ['binary', 'numbers-convert'],
      ['practice', 'logic-practice-tab'],
    ],
    college: [
      ['convert', 'numbers-convert'],
      ['negative', 'numbers-negative'],
      ['codes', 'numbers-codes'],
      ['gates', 'gates-one'],
      ['simplify', 'logic-steps'],
      ['devices', 'logic-devices-tab'],
      ['puzzle', 'logic-puzzle-tab'],
      ['practice', 'logic-practice-tab'],
    ],
    university: [
      ['minterms', 'table-minterms'],
      ['kmap', 'logic-simplest'],
      ['nand', 'gates-nand'],
      ['puzzle', 'logic-puzzle-tab'],
      ['devices', 'device-clock'],
      ['practice', 'logic-practice-tab'],
    ],
  };
  await page.goto('/logic');
  for (const [level, steps] of Object.entries(leads)) {
    await page.getByTestId(`start-level-${level}`).click();
    for (const [step, lands] of steps) {
      await page.getByTestId(`start-step-${step}`).click();
      await expect(page.getByTestId(lands)).toBeVisible();
      if (['negative', 'codes', 'nand'].includes(step))
        await expect(page.getByTestId(lands)).toBeInViewport();
      await page.goBack();
      await expect(page.getByTestId(`start-level-${level}`)).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    }
  }
  await page.getByTestId('start-step-practice').click();
  await expect(page.getByTestId('practice-level-3')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('practice-topic-simplify')).toHaveAttribute('aria-pressed', 'true');
});

test('a puzzle says which rows are right, helps, and is solved', async ({ page }) => {
  await page.goto('/logic?tab=puzzle&puzzle=alarm');
  const says = page.getByTestId('puzzle-says');
  const rows = page.getByTestId('puzzle-table').locator('tbody tr');
  await expect(rows).toHaveCount(8);
  await expect(page.locator('tr[data-right]')).toHaveCount(0);
  await page.getByTestId('puzzle-gate-AND').click();
  await page.getByTestId('puzzle-gate-AND').click();
  await expect(says).toHaveAttribute('data-done', 'false');
  await expect(page.locator('tr[data-right="false"]')).toHaveCount(2);
  await page.getByTestId('puzzle-hint').click();
  await expect(says).toContainText('১');
  await page.getByTestId('puzzle-place-0').click();
  await page.getByTestId('puzzle-gate-OR').click();
  await expect(says).toHaveAttribute('data-done', 'true');
  // The switches move the lamp: the door is open, and now the alarm is on.
  await expect(page.getByTestId('puzzle-lamp')).toHaveAttribute('data-on', 'false');
  await page.getByTestId('puzzle-input-C').click();
  await expect(page.getByTestId('puzzle-lamp')).toHaveAttribute('data-on', 'true');
  await page.getByTestId('puzzle-next').click();
  await expect(page.getByTestId('logic-puzzle-tab')).toHaveAttribute('data-puzzle', 'fan');
  await page.reload();
  await expect(page.getByTestId('puzzle-pick-alarm')).toHaveAttribute('data-solved', 'true');
});

test('a solved puzzle runs on the logic sheet', async ({ page }) => {
  await page.goto('/logic?tab=puzzle&puzzle=smoke');
  for (const gate of ['OR', 'OR', 'AND']) await page.getByTestId(`puzzle-gate-${gate}`).click();
  await page.getByTestId('puzzle-to-sheet').click();
  await expect(page.getByTestId('logic-sheet-tab')).toBeVisible();
  await expect(page.locator('[data-kind="OR"]')).toHaveCount(2);
  await expect(page.locator('[data-kind="AND"]')).toHaveCount(1);
});

test('the level page and every kind of puzzle fit every width', async ({ page }) => {
  for (const at of [
    '',
    '?tab=puzzle&puzzle=press',
    '?tab=puzzle&puzzle=pump',
    '?tab=puzzle&puzzle=code',
  ]) {
    await page.goto(`/logic${at}`);
    for (const width of [360, 768, 1024, 1366]) {
      await page.setViewportSize({ width, height: 768 });
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(wide, `${at} at ${width}`).toBeLessThanOrEqual(width);
    }
  }
});
