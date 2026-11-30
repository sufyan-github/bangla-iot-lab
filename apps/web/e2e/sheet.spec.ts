import { expect, test, type Page } from '@playwright/test';

/** The logic sheet: gates as symbols, wired port to port, worked out as logic. */

/** Taps the sheet at a grid step (the sheet is 40 × 24 steps). */
async function tapSheet(page: Page, gx: number, gy: number) {
  const svg = page.getByTestId('sheet-canvas');
  const box = (await svg.boundingBox())!;
  await svg.click({ position: { x: (gx / 40) * box.width, y: (gy / 24) * box.height } });
}
async function place(page: Page, tool: string, gx: number, gy: number) {
  await page.getByTestId(`sheet-tool-${tool}`).click();
  await tapSheet(page, gx, gy);
}
const port = (page: Page, name: string) => page.locator(`[data-port="${name}"]`).click();

test('two switches, an AND gate and a lamp: the lamp lights only with both on', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await page.getByTestId('view-sheet').click();
  await place(page, 'input', 3, 3);
  await place(page, 'input', 3, 9);
  await place(page, 'AND', 11, 6);
  await place(page, 'output', 19, 6);
  await page.getByTestId('sheet-tool-select').click();
  for (const [from, to] of [
    ['IN1.q', 'G1.a'],
    ['IN2.q', 'G1.b'],
    ['G1.y', 'OUT1.a'],
  ]) {
    await port(page, from!);
    await port(page, to!);
  }
  await expect(page.locator('[data-wire]')).toHaveCount(3);
  const lamp = page.locator('[data-element="OUT1"]');
  await expect(lamp).toHaveAttribute('data-high', 'false');
  await page.locator('[data-element="IN1"] rect').first().click();
  await expect(lamp).toHaveAttribute('data-high', 'false');
  await page.locator('[data-element="IN2"] rect').first().click();
  await expect(lamp).toHaveAttribute('data-high', 'true');

  // The truth table of what was drawn.
  await page.getByTestId('sheet-table').click();
  await expect(page.getByTestId('sheet-row')).toHaveCount(4);
  await expect(page.getByTestId('sheet-row').last()).toHaveText(/1\s*1\s*1/);
  // And its expression, in the simplest form.
  await expect(page.getByTestId('sheet-expression')).toHaveText('OUT1 = A·B');

  // Undo turns IN2 back off, so the lamp goes out; redo turns it on again.
  await page.getByTestId('sheet-undo').click();
  await expect(lamp).toHaveAttribute('data-high', 'false');
  await page.getByTestId('sheet-redo').click();
  await expect(lamp).toHaveAttribute('data-high', 'true');

  // Two outputs cannot be joined.
  await port(page, 'IN1.q');
  await port(page, 'IN2.q');
  await expect(page.getByTestId('sheet-problem')).toBeVisible();

  // The sheet is saved with the project.
  await expect(page.getByTestId('save-state')).toHaveAttribute('data-state', 'saved');
  await page.reload();
  await page.getByTestId('view-sheet').click();
  await expect(page.locator('[data-wire]')).toHaveCount(3);

  // Named, the lamp is called by its name in the expression.
  await page.locator('[data-element="OUT1"] rect').first().click();
  await page.getByTestId('sheet-label').fill('Both');
  await page.getByTestId('sheet-label').press('Enter');
  await page.getByTestId('sheet-table').click();
  await expect(page.getByTestId('sheet-expression')).toHaveText('Both = A·B');

  // Its K-map: four cells, one of them 1 (A and B both HIGH), in the one group A·B.
  const cells = page.getByTestId('kmap-cell');
  await expect(cells).toHaveCount(4);
  await expect(page.locator('[data-testid="kmap-cell"][data-value="1"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="kmap-cell"][data-row="3"]')).toHaveAttribute(
    'data-groups',
    '1',
  );
  await page.getByTestId('kmap-term').click();
  await expect(page.getByTestId('kmap-term')).toHaveAttribute('aria-pressed', 'true');
});

test('a clock and a D flip-flop with Q̅ to D: the flip-flop turns over by itself', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await page.getByTestId('view-sheet').click();
  await place(page, 'clock', 3, 6);
  await place(page, 'DFF', 11, 6);
  await page.getByTestId('sheet-tool-select').click();
  await port(page, 'CLK1.q');
  await port(page, 'FF1.clk');
  await port(page, 'FF1.nq');
  await port(page, 'FF1.d');
  const flipFlop = page.locator('[data-element="FF1"]');
  // At 1 Hz it turns over once a second.
  await expect(flipFlop).toHaveAttribute('data-high', 'true', { timeout: 3000 });
  await expect(flipFlop).toHaveAttribute('data-high', 'false', { timeout: 3000 });
  // With a clock there is no truth table.
  await page.getByTestId('sheet-table').click();
  await expect(page.getByTestId('sheet-no-table')).toBeVisible();

  // The timing diagram: the clock's line, and Q changing at half its rate.
  await page.getByTestId('sheet-timing').click();
  const rows = page.getByTestId('timing-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toHaveAttribute('data-signal', 'CLK1');
  await expect(rows.last()).toHaveAttribute('data-signal', 'FF1.Q');
  const changes = async (i: number) => Number(await rows.nth(i).getAttribute('data-changes'));
  await expect.poll(() => changes(0), { timeout: 4000 }).toBeGreaterThanOrEqual(5);
  expect(await changes(1)).toBeGreaterThanOrEqual(2);
  expect(await changes(1)).toBeLessThan(await changes(0));

  // Held still, the lines stop moving.
  await page.getByTestId('timing-hold').click();
  const held = await changes(0);
  await page.waitForTimeout(1200);
  expect(await changes(0)).toBe(held);
});

/** Drags a box over the sheet, from one grid step to another. */
async function dragBox(page: Page, from: [number, number], to: [number, number]) {
  const box = (await page.getByTestId('sheet-canvas').boundingBox())!;
  const at = ([gx, gy]: [number, number]) =>
    [box.x + (gx / 40) * box.width, box.y + (gy / 24) * box.height] as const;
  await page.mouse.move(...at(from));
  await page.mouse.down();
  await page.mouse.move(...at([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]), { steps: 4 });
  await page.mouse.move(...at(to), { steps: 4 });
  await page.mouse.up();
}

test('a box chooses several; they are copied with their wire, pasted and removed together', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await page.getByTestId('view-sheet').click();
  await place(page, 'NOT', 3, 3);
  await place(page, 'output', 9, 3);
  await page.getByTestId('sheet-tool-select').click();
  await port(page, 'G1.y');
  await port(page, 'OUT1.a');
  await expect(page.locator('[data-wire]')).toHaveCount(1);

  await dragBox(page, [1, 1], [14, 7]);
  await expect(page.locator('[data-selected="true"]')).toHaveCount(2);
  await page.getByTestId('sheet-copy').click();
  await page.getByTestId('sheet-paste').click();
  // Two more elements, with new ids, joined as the originals are; the copies are chosen.
  await expect(page.locator('[data-element]')).toHaveCount(4);
  await expect(page.locator('[data-element="G2"]')).toHaveCount(1);
  await expect(page.locator('[data-element="OUT2"]')).toHaveCount(1);
  await expect(page.locator('[data-wire]')).toHaveCount(2);
  await expect(page.locator('[data-selected="true"]')).toHaveCount(2);
  // The copied NOT gate lights its own copied lamp.
  await expect(page.locator('[data-element="OUT2"]')).toHaveAttribute('data-high', 'true');

  await page.getByTestId('sheet-delete').click();
  await expect(page.locator('[data-element]')).toHaveCount(2);
  await expect(page.locator('[data-wire]')).toHaveCount(1);
  await page.getByTestId('sheet-undo').click();
  await expect(page.locator('[data-element]')).toHaveCount(4);
});

test('a clock drives a counter, whose bits show on a hex digit', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await page.getByTestId('view-sheet').click();
  await place(page, 'clock', 3, 4);
  await place(page, 'CNT', 10, 3);
  await place(page, 'HEX', 18, 4);
  await page.getByTestId('sheet-tool-select').click();
  await port(page, 'CLK1.q');
  await port(page, 'CNT1.clk');
  for (let bit = 0; bit < 4; bit++) {
    await port(page, `CNT1.q${bit}`);
    await port(page, `HEX1.d${bit}`);
  }
  await expect(page.locator('[data-wire]')).toHaveCount(5);
  // At 1 Hz the digit counts up once a second, as the counter does.
  const digit = page.locator('[data-element="HEX1"] [data-value]');
  const counter = page.locator('[data-element="CNT1"] [data-value]');
  await expect(digit).toHaveAttribute('data-value', '2', { timeout: 4000 });
  await expect(counter).toHaveAttribute('data-value', /^[23]$/);

  // Its bits are lines on the timing diagram.
  await page.getByTestId('sheet-timing').click();
  await expect(page.locator('[data-testid="timing-row"][data-signal="CNT1.Q0"]')).toBeVisible();
});

test('a half adder made into a block, placed and wired, adds; it is kept with the project', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await page.getByTestId('view-sheet').click();
  await place(page, 'input', 3, 2);
  await place(page, 'input', 3, 8);
  await place(page, 'XOR', 10, 2);
  await place(page, 'AND', 10, 8);
  await place(page, 'output', 17, 2);
  await place(page, 'output', 17, 8);
  await page.getByTestId('sheet-tool-select').click();
  for (const [a, b] of [
    ['IN1.q', 'G1.a'],
    ['IN2.q', 'G1.b'],
    ['IN1.q', 'G2.a'],
    ['IN2.q', 'G2.b'],
    ['G1.y', 'OUT1.a'],
    ['G2.y', 'OUT2.a'],
  ]) {
    await port(page, a!);
    await port(page, b!);
  }
  // From empty space below and to the right, so the box does not start on an element.
  await dragBox(page, [23, 14], [0.5, 0.5]);
  await expect(page.locator('[data-selected="true"]')).toHaveCount(6);
  await page.getByTestId('sheet-make-block').click();
  await page.getByTestId('block-name').fill('Half add');
  await page.getByTestId('block-make').click();
  // The new block is the tool now: put it down and wire it to the same switches.
  await expect(page.getByTestId('sheet-tool-block:B1')).toHaveAttribute('aria-pressed', 'true');
  await tapSheet(page, 27, 3);
  await page.getByTestId('sheet-tool-output').click();
  await tapSheet(page, 34, 3);
  await page.getByTestId('sheet-tool-select').click();
  await expect(page.locator('[data-element="U1"][data-kind="SUB"]')).toBeVisible();
  for (const [a, b] of [
    ['IN1.q', 'U1.i1'],
    ['IN2.q', 'U1.i2'],
    ['U1.o1', 'OUT3.a'],
  ]) {
    await port(page, a!);
    await port(page, b!);
  }
  const sum = page.locator('[data-element="OUT3"]');
  await expect(sum).toHaveAttribute('data-high', 'false');
  await page.locator('[data-element="IN1"] rect').first().click();
  await expect(sum).toHaveAttribute('data-high', 'true');
  // 1 + 1: the sum is 0 again, as the XOR inside gives.
  await page.locator('[data-element="IN2"] rect').first().click();
  await expect(sum).toHaveAttribute('data-high', 'false');
  await page.locator('[data-element="IN2"] rect').first().click();
  await expect(sum).toHaveAttribute('data-high', 'true');

  // Opened, the block's inside is on the sheet; a change there reaches the copy.
  await page.locator('[data-element="U1"] rect').first().click();
  await page.getByTestId('sheet-open-block').click();
  await expect(page.getByTestId('sheet-block-open')).toContainText('Half add');
  await expect(page.locator('[data-element="U1"]')).toHaveCount(0);
  await page.locator('[data-element="G1"] rect').first().click();
  await page.getByTestId('sheet-delete').click();
  await page.getByTestId('sheet-block-done').click();
  await expect(page.getByTestId('sheet-block-open')).toHaveCount(0);
  // Without its XOR, the block gives no sum.
  await expect(sum).toHaveAttribute('data-high', 'false');
  await page.getByTestId('sheet-undo').click();
  await expect(sum).toHaveAttribute('data-high', 'true');

  // Saved with the project, block and all.
  await expect(page.getByTestId('save-state')).toHaveAttribute('data-state', 'saved');
  await page.reload();
  await page.getByTestId('view-sheet').click();
  await expect(page.locator('[data-element="U1"][data-kind="SUB"]')).toBeVisible();
  await expect(page.getByTestId('sheet-tool-block:B1')).toBeVisible();
});

test('a bus joins a counter to a hex digit in one go, and shows the value it carries', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await page.getByTestId('view-sheet').click();
  await place(page, 'clock', 3, 4);
  await place(page, 'CNT', 10, 3);
  await place(page, 'HEX', 20, 4);
  await page.getByTestId('sheet-tool-select').click();
  await port(page, 'CLK1.q');
  await port(page, 'CNT1.clk');
  // The bar beside the counter's outputs, then the one beside the digit's inputs.
  await page.locator('[data-group="CNT1.q"]').click();
  await page.locator('[data-group="HEX1.d"]').click();
  const bus = page.locator('[data-bus="K1"]');
  await expect(bus).toHaveAttribute('data-width', '4');
  const digit = page.locator('[data-element="HEX1"] [data-value]');
  await expect(digit).toHaveAttribute('data-value', '2', { timeout: 4000 });
  await expect(bus).toHaveAttribute('data-value', /^[23]$/);

  // A group cannot be joined to a single pin.
  await page.locator('[data-group="CNT1.q"]').click();
  await port(page, 'HEX1.d0');
  await expect(page.getByTestId('sheet-problem')).toBeVisible();

  // The whole bus goes at once.
  await bus.locator('path').first().click({ force: true });
  await page.getByTestId('sheet-delete').click();
  await expect(page.locator('[data-bus]')).toHaveCount(0);
  await expect(page.locator('[data-wire]')).toHaveCount(1);
});

test('with a gate delay, A AND (NOT A) shows a glitch on the timing diagram', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await page.getByTestId('view-sheet').click();
  await place(page, 'input', 3, 4);
  await place(page, 'NOT', 10, 1);
  await place(page, 'AND', 17, 4);
  await place(page, 'output', 24, 4);
  await page.getByTestId('sheet-tool-select').click();
  for (const [a, b] of [
    ['IN1.q', 'G1.a'],
    ['IN1.q', 'G2.a'],
    ['G1.y', 'G2.b'],
    ['G2.y', 'OUT1.a'],
  ]) {
    await port(page, a!);
    await port(page, b!);
  }
  await page.getByTestId('sheet-delay-50').click();
  await expect(page.getByTestId('sheet-delay-50')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('sheet-timing').click();
  const lamp = page.locator('[data-testid="timing-row"][data-signal="OUT1"]');
  await expect(lamp).toHaveAttribute('data-changes', '1');
  // A rises: for one gate delay the AND sees the new A and the NOT's old answer.
  await page.locator('[data-element="IN1"] rect').first().click();
  await expect(lamp).toHaveAttribute('data-changes', '3');
  await expect(lamp).toHaveAttribute('data-level', 'low');
});

test('a push button lights the lamp only while held; a constant changes with a tap', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await page.getByTestId('view-sheet').click();
  // The toolbar keeps to one row; a fade shows there are tools beyond its edge until it is
  // scrolled to the end.
  const more = page.getByTestId('sheet-tools-more');
  await expect(more).toBeVisible();
  await page.getByRole('toolbar').evaluate((bar) => bar.scrollTo({ left: bar.scrollWidth }));
  await expect(more).toBeHidden();
  await place(page, 'button', 3, 3);
  await place(page, 'const', 3, 9);
  await place(page, 'XNOR', 11, 6);
  await place(page, 'output', 19, 6);
  await page.getByTestId('sheet-tool-select').click();
  for (const [from, to] of [
    ['BTN1.q', 'G1.a'],
    ['C1.q', 'G1.b'],
    ['G1.y', 'OUT1.a'],
  ]) {
    await port(page, from!);
    await port(page, to!);
  }
  const lamp = page.locator('[data-element="OUT1"]');
  const button = page.locator('[data-element="BTN1"]');
  // The constant starts at 1, the button is up: 0 XNOR 1 is 0.
  await expect(page.locator('[data-element="C1"]')).toHaveAttribute('data-high', 'true');
  await expect(lamp).toHaveAttribute('data-high', 'false');

  // Held down, the button is HIGH (1 XNOR 1 = 1); let go, it is LOW again.
  const box = (await button.locator('rect').first().boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(button).toHaveAttribute('data-high', 'true');
  await expect(lamp).toHaveAttribute('data-high', 'true');
  await page.mouse.up();
  await expect(button).toHaveAttribute('data-high', 'false');
  await expect(lamp).toHaveAttribute('data-high', 'false');

  // Chosen, Space holds it down too.
  await page.keyboard.down(' ');
  await expect(lamp).toHaveAttribute('data-high', 'true');
  await page.keyboard.up(' ');
  await expect(lamp).toHaveAttribute('data-high', 'false');

  // A tap turns the constant to 0: 0 XNOR 0 = 1.
  await page.locator('[data-element="C1"] rect').first().click();
  await expect(page.locator('[data-element="C1"]')).toHaveAttribute('data-high', 'false');
  await expect(lamp).toHaveAttribute('data-high', 'true');

  // The button is an input of the truth table; the constant is not.
  await page.getByTestId('sheet-table').click();
  await expect(page.getByTestId('sheet-row')).toHaveCount(2);

  // Saved and opened again, the button is up and the constant still 0.
  await expect(page.getByTestId('save-state')).toHaveAttribute('data-state', 'saved');
  await page.reload();
  await page.getByTestId('view-sheet').click();
  await expect(page.locator('[data-element="C1"]')).toHaveAttribute('data-high', 'false');
  await expect(page.locator('[data-element="BTN1"]')).toHaveAttribute('data-high', 'false');
  await expect(lamp).toHaveAttribute('data-high', 'true');
});

test('a counter, a decoder and a seven-segment display, joined by two buses, count', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await page.getByTestId('view-sheet').click();
  await place(page, 'clock', 2, 4);
  await place(page, 'CNT', 8, 3);
  await place(page, 'BCD7', 15, 2);
  await place(page, 'SEG7', 22, 1);
  await page.getByTestId('sheet-tool-select').click();
  await port(page, 'CLK1.q');
  await port(page, 'CNT1.clk');
  await page.locator('[data-group="CNT1.q"]').click();
  await page.locator('[data-group="BCD1.d"]').click();
  // The decoder's seven outputs to the display's seven segments, in one go.
  await page.locator('[data-group="BCD1.s"]').click();
  await page.locator('[data-group="SEG1.s"]').click();
  await expect(page.locator('[data-bus="K2"]')).toHaveAttribute('data-width', '7');

  // The display shows the count as a digit: 0, then 1, then 2 as the clock ticks.
  const display = page.locator('[data-element="SEG1"] [data-lit]');
  await expect(display).toHaveAttribute('data-value', '0');
  await expect(display).toHaveAttribute('data-lit', 'abcdef');
  await expect(display).toHaveAttribute('data-value', '2', { timeout: 4000 });
  await expect(display).toHaveAttribute('data-lit', 'abdeg');

  // The dot is a pin of its own, outside the bus.
  await expect(page.locator('[data-port="SEG1.dp"]')).toBeVisible();
  // One wire from the clock; the bus wires are drawn as the two buses.
  await expect(page.locator('[data-wire]')).toHaveCount(1);
  await expect(page.locator('[data-bus]')).toHaveCount(2);
});
