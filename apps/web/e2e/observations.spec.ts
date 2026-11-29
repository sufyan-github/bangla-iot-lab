import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

/**
 * The observation table (D-120): columns chosen from the parts, rows taken by
 * a press or by the timer, a note on a row, kept with the project, and as a
 * spreadsheet or a printed sheet.
 */
test('a student measures the LED circuit a row at a time, and keeps the table', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('open-example').click();
  await page.getByTestId('tab-observe').click();

  // A new table asks for its columns first.
  await expect(page.getByTestId('observe-columns')).toBeVisible();
  await expect(page.getByTestId('observe-take')).toBeDisabled();
  for (const column of ['BAT1:voltage', 'R1:V', 'LED1:I']) {
    await page.getByTestId(`observe-col-${column}`).click();
  }
  await page.getByTestId('observe-columns-done').click();
  await expect(page.getByTestId('observe-head-LED1:I')).toContainText('(mA)');

  // Stopped, a reading has no value yet; the battery's setting has.
  await expect(page.getByTestId('observe-off')).toBeVisible();
  await page.getByTestId('observe-take').click();
  const rows = page.getByTestId('observe-row');
  await expect(rows).toHaveCount(1);
  await expect(rows.nth(0).locator('[data-column="BAT1:voltage"]')).toHaveText('৯');
  await expect(rows.nth(0).locator('[data-column="LED1:I"]')).toHaveText('—');

  // Running, every column has its value: the LED's current in milliamperes.
  await page.getByTestId('run').click();
  // The hint stays until the circuit's first values have arrived.
  await expect(page.getByTestId('observe-off')).toHaveCount(0);
  await page.getByTestId('observe-take').click();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1).locator('[data-column="LED1:I"]')).toHaveText(/^[০-৯]{2}\.[০-৯]$/);
  await expect(rows.nth(1).locator('[data-column="R1:V"]')).toHaveText(/^[০-৯]\.[০-৯]{1,2}$/);
  await rows.nth(1).getByTestId('observe-note').fill('৯ V ব্যাটারি');

  // The timer adds rows by itself, and stops when switched off.
  await page.getByTestId('observe-auto').check();
  await page.getByTestId('observe-every').selectOption('1');
  await expect.poll(() => rows.count(), { timeout: 10_000 }).toBeGreaterThanOrEqual(4);
  await page.getByTestId('observe-auto').uncheck();
  const counted = await rows.count();

  // A row can be removed.
  await rows.nth(0).getByTestId('observe-remove').click();
  await expect(rows).toHaveCount(counted - 1);
  await expect(rows.nth(0).getByTestId('observe-note')).toHaveValue('৯ V ব্যাটারি');

  // Saved with the project.
  await expect(page.getByText('সেভ হয়েছে')).toBeVisible();
  await page.reload();
  await page.getByTestId('tab-observe').click();
  await expect(rows).toHaveCount(counted - 1);
  await expect(rows.nth(0).getByTestId('observe-note')).toHaveValue('৯ V ব্যাটারি');

  // As a spreadsheet: headings with units, the time in seconds, the note.
  const download = page.waitForEvent('download');
  await page.getByTestId('observe-csv').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/পর্যবেক্ষণ সারণি\.csv$/);
  const csv = readFileSync((await file.path())!, 'utf8')
    .replace(/^\uFEFF/, '')
    .split('\r\n');
  expect(csv[0]).toBe('নং,সময় (s),BAT1 সেট করা ভোল্টেজ (V),R1 ভোল্টেজ (V),LED1 কারেন্ট (mA),নোট');
  expect(csv[1]).toMatch(/^1,[\d.]+,9,[\d.]+,[\d.]+,৯ V ব্যাটারি$/);

  // Printed, the sheet is the table alone, with every row.
  await page.evaluate(() => {
    window.print = () => undefined;
  });
  await page.getByTestId('observe-print').click();
  const sheet = page.locator('.print-sheet');
  await expect(sheet.locator('h1')).toHaveText('পর্যবেক্ষণ সারণি');
  await expect(sheet.locator('tbody tr')).toHaveCount(counted - 1);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(sheet).toHaveCount(0);

  // Removing every row asks first.
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByTestId('observe-clear').click();
  await expect(rows).toHaveCount(0);
  await expect(page.getByText('এখনো কোনো সারি নেই।')).toBeVisible();
});
