import { expect, test, type Page } from '@playwright/test';

/** Simplifying by the laws, equations from a table, and practice (D-163). */

test('an equation is simplified a step at a time, each saying its law', async ({ page }) => {
  await page.goto('/logic?tab=equation');
  const steps = page.getByTestId('simplify-step');
  await expect(steps).toHaveCount(0);
  await page.getByTestId('simplify-next').click();
  await expect(steps).toHaveCount(1);
  await expect(steps.first()).toContainText("Y = B + AB'");
  await expect(steps.first()).toContainText("A'B + AB = B");
  await page.getByTestId('simplify-next').click();
  await expect(steps.last()).toContainText('Y = B + A');
  await expect(page.getByTestId('simplify-done')).toBeVisible();

  // Another equation starts afresh; one that is simple already has no steps.
  await page.getByTestId('logic-equation').fill("Y = (A + B)'C + A'");
  await page.getByTestId('logic-show').click();
  await expect(steps).toHaveCount(0);
  await page.getByTestId('simplify-all').click();
  await expect(steps.last()).toContainText("Y = A'");
  await page.getByTestId('logic-equation').fill('Y = AB');
  await page.getByTestId('logic-show').click();
  await expect(page.getByTestId('simplify-next')).toHaveCount(0);
});

test('an equation comes from a truth table or its minterms', async ({ page }) => {
  await page.goto('/logic?tab=equation');
  await page.getByTestId('logic-way-table').click();
  const equation = page.getByTestId('table-equation');
  await page.getByTestId('table-minterms').fill('১, 3');
  await expect(equation).toHaveText("Y = A'B'C + A'BC");
  await page.getByTestId('table-y-5').click();
  await expect(page.getByTestId('table-minterms')).toHaveValue('1, 3, 5');
  await page.getByTestId('table-minterms').fill('9');
  await expect(page.getByTestId('minterms-problem')).toBeVisible();
  await expect(page.getByTestId('table-use')).toHaveCount(0);
  await page.getByTestId('table-minterms').fill('');
  await expect(page.getByTestId('table-always')).toBeVisible();
  await page.getByTestId('table-minterms').fill('1 3');
  await page.getByTestId('table-use').click();
  await expect(page.getByTestId('logic-equation')).toHaveValue("Y = A'B'C + A'BC");
  await expect(page.getByTestId('logic-table').locator('tbody tr')).toHaveCount(8);
});

/** The answer to a converting question, worked out from what it asks. */
async function solve(page: Page): Promise<string> {
  const asked = page.getByTestId('practice-asked');
  const kind = (await asked.getAttribute('data-ask'))!;
  const digits = (await asked.textContent())!.match(/[0-9A-F][0-9A-F ]*/)![0].replaceAll(' ', '');
  return kind === 'toBinary' ? Number(digits).toString(2) : String(parseInt(digits, 2));
}

test('practice says at once whether an answer is right, and counts it in this browser', async ({
  page,
}) => {
  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST') sent.push(request.url());
  });
  await page.goto('/logic?tab=practice');
  await page.getByTestId('practice-check').click();
  await expect(page.getByTestId('practice-problem')).toBeVisible();
  await page.getByTestId('practice-answer').fill(await solve(page));
  await page.keyboard.press('Enter');
  const verdict = page.getByTestId('practice-verdict');
  await expect(verdict).toHaveAttribute('data-right', 'true');
  // Enter goes on; a wrong answer is told, with the right one.
  await page.keyboard.press('Enter');
  await expect(verdict).toHaveCount(0);
  const answer = await solve(page);
  await page.getByTestId('practice-answer').fill(answer === '1' ? '11' : '1');
  await page.getByTestId('practice-check').click();
  await expect(verdict).toHaveAttribute('data-right', 'false');
  await expect(page.getByTestId('practice-right-answer')).toBeVisible();
  await expect(page.getByTestId('practice-score')).toContainText(/২.*১/);
  await page.reload();
  await expect(page.getByTestId('practice-score')).toContainText(/২.*১/);
  await page.getByTestId('practice-reset').click();
  await expect(page.getByTestId('practice-reset')).toHaveCount(0);
  expect(sent.filter((url) => url.includes('practice'))).toEqual([]);
});

test('every topic and level asks, answers and leads to its page', async ({ page }) => {
  await page.goto('/logic?tab=practice');
  for (const topic of ['gates', 'devices', 'simplify'])
    for (const level of [1, 2, 3]) {
      await page.getByTestId(`practice-topic-${topic}`).click();
      await page.getByTestId(`practice-level-${level}`).click();
      await page.getByTestId('practice-choice').first().click();
      await page.getByTestId('practice-check').click();
      await expect(page.getByTestId('practice-verdict')).toBeVisible();
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(wide).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
  const given = (await page.getByTestId('practice-asked').textContent())!.match(/Y = .*/)![0];
  await page.getByTestId('practice-verdict').getByRole('link').click();
  await expect(page.getByTestId('logic-equation')).toHaveValue(given);
});
