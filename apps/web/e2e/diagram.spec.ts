import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { pick } from './pick';

/** The diagram view: the breadboard circuit drawn as a schematic, kept in step with it. */

test('the diagram shows the breadboard circuit as a schematic', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('open-example').click();
  await expect(page).toHaveURL(/\/lab\//);
  await page.getByTestId('view-diagram').click();

  const diagram = page.getByTestId('diagram');
  const symbols = diagram.locator('[data-symbol]');
  await expect(symbols).toHaveCount(3);
  await expect(diagram.locator('[data-symbol="R1"]')).toContainText('R1');
  await expect(diagram.locator('[data-net="supply"]')).toHaveCount(1);
  await expect(diagram.locator('[data-net="ground"]')).toHaveCount(1);
  // The resistor and LED are in series: one net joins exactly those two legs.
  await expect(diagram.locator('[data-legs="R1.b LED1.anode"]')).toHaveCount(1);

  // Tapping a symbol selects the part, so its settings show beside the diagram.
  await diagram.locator('[data-symbol="R1"]').click();
  await expect(diagram.locator('[data-symbol="R1"]')).toHaveAttribute('data-selected', 'true');
  await expect(page.getByTestId('resistance')).toBeVisible();

  // The diagram follows the running circuit and edits made on the breadboard.
  await page.getByTestId('run').click();
  await expect(page.getByTestId('meter-current')).toContainText('mA');
  await page.getByTestId('view-board').click();
  await expect(page.getByTestId('canvas-frame')).toBeVisible();
  await pick(page, 'button');
  await page.locator('[data-endpoint="BB1.h20"]').click();
  await page.getByTestId('view-diagram').click();
  await expect(symbols).toHaveCount(4);
  await page.getByTestId('view-board').click();
  await page.getByTestId('undo').click();
  await page.getByTestId('view-diagram').click();
  await expect(symbols).toHaveCount(3);
});

test('the diagram of a board circuit shows the board as a box with its sockets', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('open-example-uno').click();
  await page.getByTestId('view-diagram').click();
  const board = page.locator('[data-symbol="UNO1"]');
  await expect(board).toHaveAttribute('data-type', 'uno');
  for (const socket of ['D13', 'D2', 'A0', '5V', 'GND']) await expect(board).toContainText(socket);
  await expect(page.locator('[data-symbol]')).toHaveCount(5);
});

test('an empty circuit says where the diagram will come from', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await page.getByTestId('view-diagram').click();
  await expect(page.getByTestId('diagram-empty')).toBeVisible();
});

test('the diagram shows where current flows while the circuit runs', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('open-example').click();
  await page.getByTestId('view-diagram').click();
  const flow = page.getByTestId('diagram-flow');
  await expect(flow).toHaveCount(0);

  await page.getByTestId('run').click();
  await expect(flow).toBeVisible();
  // One loop: every piece of wire carries the LED's 21.8 mA.
  const pieces = flow.locator('path');
  expect(await pieces.count()).toBeGreaterThan(4);
  for (const milliamps of await pieces.evaluateAll((paths) =>
    paths.map((path) => Number(path.getAttribute('data-ma'))),
  )) {
    expect(milliamps).toBeCloseTo(21.8, 0);
  }

  // Break the loop on the breadboard: the flow stops.
  await page.getByTestId('view-board').click();
  await page.locator('[data-hit="LED1"]').click();
  await page.getByTestId('quick-remove').click();
  await page.getByTestId('view-diagram').click();
  await expect(page.locator('[data-symbol]')).toHaveCount(2);
  await expect(flow).toHaveCount(0);
});

test('the notebook view: black on white, named and dated, with its parts, printed or saved', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('open-example').click();
  await page.getByTestId('view-diagram').click();
  const diagram = page.getByTestId('diagram');
  await expect(page.getByTestId('diagram-print')).toHaveCount(0);

  await page.getByTestId('diagram-notebook').click();
  await expect(diagram).toHaveAttribute('data-notebook', 'true');
  // Ink on paper, whatever the theme.
  expect(await diagram.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
    'rgb(255, 255, 255)',
  );
  await expect(page.getByTestId('diagram-heading')).toContainText('আমার প্রথম LED সার্কিট');
  await expect(page.getByTestId('diagram-heading')).toContainText('তারিখ:');
  const listed = page.getByTestId('diagram-parts');
  await expect(listed.locator('[data-listed]')).toHaveText([
    'BAT1ব্যাটারি৯ V',
    'R1রেজিস্টর৩৩০ Ω',
    'LED1LEDলাল',
  ]);
  // Running, it stays plain: no moving current, no lit LED.
  await page.getByTestId('run').click();
  await expect(page.getByTestId('run')).toContainText('বন্ধ করো');
  await expect(diagram.getByTestId('diagram-flow')).toHaveCount(0);

  // Saved as SVG: a file of its own, its colours written out, with the heading and list.
  const svgDownload = page.waitForEvent('download');
  await page.getByTestId('diagram-svg').click();
  const svgFile = await svgDownload;
  expect(svgFile.suggestedFilename()).toBe('আমার প্রথম LED সার্কিট - সার্কিট ডায়াগ্রাম.svg');
  const svg = readFileSync((await svgFile.path())!, 'utf8');
  expect(svg).toMatch(/^<svg[^>]*xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  expect(svg).not.toContain('var(--');
  expect(svg).toContain('যন্ত্রাংশের তালিকা');
  expect(svg).toContain('LED1');

  // As a picture.
  const pngDownload = page.waitForEvent('download');
  await page.getByTestId('diagram-png').click();
  const pngFile = await pngDownload;
  expect(pngFile.suggestedFilename()).toMatch(/\.png$/);
  const png = readFileSync((await pngFile.path())!);
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  expect(png.length).toBeGreaterThan(5000);

  // Printed, the sheet is the drawing alone.
  await page.evaluate(() => {
    window.print = () => undefined;
  });
  await page.getByTestId('diagram-print').click();
  await expect(page.locator('.print-sheet svg [data-listed="R1"]')).toHaveCount(1);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(page.locator('.print-sheet')).toHaveCount(0);

  // The view is remembered.
  await page.reload();
  await page.getByTestId('view-diagram').click();
  await expect(page.getByTestId('diagram')).toHaveAttribute('data-notebook', 'true');
});

test('measured values on the diagram: each part’s voltage and current under its name', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('open-example').click();
  await page.getByTestId('view-diagram').click();
  const diagram = page.getByTestId('diagram');

  // Stopped, there is nothing to show yet, and the switch says so.
  await page.getByTestId('diagram-values').click();
  await expect(page.getByTestId('diagram-values')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('diagram-values-off')).toBeVisible();
  await expect(diagram.locator('[data-reading]')).toHaveCount(0);

  // Running, each part has its values: the LED's current in milliamperes.
  await page.getByTestId('run').click();
  await expect(page.getByTestId('diagram-values-off')).toHaveCount(0);
  await expect(diagram.locator('[data-reading]')).toHaveCount(3);
  await expect(diagram.locator('[data-reading="LED1"]')).toHaveText(/^[০-৯.]+ V, [০-৯.]+ mA$/);
  await expect(diagram.locator('[data-reading="R1"]')).toHaveText(/^[০-৯.]+ V, [০-৯.]+ mA$/);
  // Each is the line under its part's name.
  const under = await diagram.locator('[data-symbol="R1"]').evaluate((symbol) => {
    const texts = [...symbol.querySelectorAll('text')];
    const name = texts.find((t) => t.textContent?.startsWith('R1'))!;
    const values = symbol.querySelector('[data-reading]')!;
    return Number(values.getAttribute('y')) - Number(name.getAttribute('y'));
  });
  expect(under).toBe(13);

  // In the notebook view and its files too.
  await page.getByTestId('diagram-notebook').click();
  await expect(diagram.locator('[data-reading="LED1"]')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByTestId('diagram-svg').click();
  const svg = readFileSync((await (await download).path())!, 'utf8');
  expect(svg).toMatch(/data-reading="LED1"[^>]*>[০-৯.]+ V, [০-৯.]+ mA</);

  // Switched off, they go; the choice is remembered.
  await page.getByTestId('diagram-values').click();
  await expect(diagram.locator('[data-reading]')).toHaveCount(0);
  await page.getByTestId('diagram-values').click();
  await page.reload();
  await page.getByTestId('view-diagram').click();
  await expect(page.getByTestId('diagram-values')).toHaveAttribute('aria-pressed', 'true');
});
