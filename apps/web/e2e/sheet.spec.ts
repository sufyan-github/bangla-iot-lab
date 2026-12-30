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
  await place(page, 'NOT', 3.5, 3.5);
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
  await page.locator('[data-group="CNT1.q"]').click();
  await page.locator('[data-group="BCD1.d"]').click();
  // The decoder's seven outputs to the display's seven segments, in one go.
  await page.locator('[data-group="BCD1.s"]').click();
  await page.locator('[data-group="SEG1.s"]').click();
  await expect(page.locator('[data-bus="K2"]')).toHaveAttribute('data-width', '7');
  // Before the clock is joined, nothing counts: the display shows 0.
  const display = page.locator('[data-element="SEG1"] [data-lit]');
  await expect(display).toHaveAttribute('data-value', '0');
  await expect(display).toHaveAttribute('data-lit', 'abcdef');
  await port(page, 'CLK1.q');
  await port(page, 'CNT1.clk');

  // The display shows the count as a digit, going up as the clock ticks.
  await expect(display).toHaveAttribute('data-value', '2', { timeout: 5000 });
  await expect(display).toHaveAttribute('data-lit', 'abdeg');

  // The dot is a pin of its own, outside the bus.
  await expect(page.locator('[data-port="SEG1.dp"]')).toBeVisible();
  // One wire from the clock; the bus wires are drawn as the two buses.
  await expect(page.locator('[data-wire]')).toHaveCount(1);
  await expect(page.locator('[data-bus]')).toHaveCount(2);
});

test('an SR latch remembers; a flip-flop takes PRE and CLR; a gate turns to face down', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await page.getByTestId('view-sheet').click();
  await place(page, 'input', 3, 3);
  await place(page, 'input', 3, 9);
  await place(page, 'SRL', 11, 6);
  await page.getByTestId('sheet-tool-select').click();
  await port(page, 'IN1.q');
  await port(page, 'L1.s');
  await port(page, 'IN2.q');
  await port(page, 'L1.r');
  const latch = page.locator('[data-element="L1"]');
  await expect(latch).toHaveAttribute('data-high', 'false');
  // S on sets it; S off again, it remembers; R clears it.
  await page.locator('[data-element="IN1"] rect').first().click();
  await expect(latch).toHaveAttribute('data-high', 'true');
  await page.locator('[data-element="IN1"] rect').first().click();
  await expect(latch).toHaveAttribute('data-high', 'true');
  await page.locator('[data-element="IN2"] rect').first().click();
  await expect(latch).toHaveAttribute('data-high', 'false');

  // A D flip-flop given PRE and CLR grows taller, with the two pins on its left.
  await place(page, 'DFF', 19, 6);
  await page.getByTestId('sheet-tool-select').click();
  await page.locator('[data-element="FF1"] rect').first().click();
  await expect(page.locator('[data-port="FF1.pre"]')).toHaveCount(0);
  await page.getByTestId('sheet-preset').check();
  await expect(page.locator('[data-port="FF1.pre"]')).toBeVisible();
  await expect(page.locator('[data-port="FF1.clr"]')).toBeVisible();

  // An AND gate turned (R) faces down: its output below its inputs.
  await place(page, 'AND', 27, 6);
  await page.getByTestId('sheet-tool-select').click();
  await page.locator('[data-element="G1"] rect').first().click();
  await page.getByTestId('sheet-turn').click();
  const gate = page.locator('[data-element="G1"]');
  await expect(gate).toHaveAttribute('data-facing', 'south');
  const cy = async (name: string) =>
    Number(await page.locator(`[data-port="${name}"]`).getAttribute('cy'));
  expect(await cy('G1.y')).toBeGreaterThan(await cy('G1.a'));
  await page.keyboard.press('r');
  await expect(gate).toHaveAttribute('data-facing', 'west');
  const cx = async (name: string) =>
    Number(await page.locator(`[data-port="${name}"]`).getAttribute('cx'));
  expect(await cx('G1.y')).toBeLessThan(await cx('G1.a'));
});

test('a 4-bit adder adds what it is given, shown as a number', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await page.getByTestId('view-sheet').click();
  await place(page, 'const', 3, 3);
  await place(page, 'const', 3, 9);
  await place(page, 'ADD4', 11, 3);
  await page.getByTestId('sheet-tool-select').click();
  // 1 on A0 and 2 on B1: 1 + 2.
  await port(page, 'C1.q');
  await port(page, 'ADD1.a0');
  await port(page, 'C2.q');
  await port(page, 'ADD1.b1');
  const sum = page.locator('[data-element="ADD1"] [data-value]');
  await expect(sum).toHaveAttribute('data-value', '3');
  await page.locator('[data-element="C1"] rect').first().click();
  await expect(sum).toHaveAttribute('data-value', '2');
  // Its inputs and outputs join other blocks by buses.
  await expect(page.locator('[data-group="ADD1.a"]')).toBeVisible();
  await expect(page.locator('[data-group="ADD1.s"]')).toBeVisible();
});

test('a circuit is built from an expression, NAND only, then from a table in its place', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await page.getByTestId('view-sheet').click();
  await page.getByTestId('sheet-build').click();
  await page.getByTestId('sheet-build-expression').fill('AB + C');
  await expect(page.getByTestId('sheet-build-sum')).toHaveText('Y = A·B + C');
  await page.getByTestId('sheet-build-nand').check();
  // The sheet is empty, so the circuit goes straight there.
  await page.getByTestId('sheet-build-go').click();
  await expect(page.getByTestId('sheet-build-form')).toHaveCount(0);
  await expect(page.locator('[data-kind="NAND"]')).toHaveCount(3);
  await expect(page.locator('[data-kind="AND"], [data-kind="OR"]')).toHaveCount(0);
  // A and B on: Y lights.
  const lamp = page.locator('[data-kind="output"]');
  await expect(lamp).toHaveAttribute('data-high', 'false');
  await page.locator('[data-element="IN1"] rect').first().click();
  await page.locator('[data-element="IN2"] rect').first().click();
  await expect(lamp).toHaveAttribute('data-high', 'true');

  // XOR from a table: the sheet asks before replacing what is there.
  await page.getByTestId('sheet-build').click();
  await page.getByTestId('sheet-build-inputs-2').click();
  await page.getByTestId('sheet-build-cell').nth(1).click();
  await page.getByTestId('sheet-build-cell').nth(2).click();
  await expect(page.getByTestId('sheet-build-sum')).toHaveText('Y = A̅·B + A·B̅');
  await page.getByTestId('sheet-build-go').click();
  await expect(page.getByTestId('sheet-build-asking')).toBeVisible();
  await page.getByTestId('sheet-build-go').click();
  await expect(page.locator('[data-kind="NAND"]')).toHaveCount(0);
  await expect(page.locator('[data-kind="AND"]')).toHaveCount(2);
  await expect(page.locator('[data-kind="NOT"]')).toHaveCount(2);
  await page.getByTestId('sheet-table').click();
  await expect(page.getByTestId('sheet-expression')).toHaveText('Y = A̅·B + A·B̅');
  // Undo brings the NAND circuit back.
  await page.getByTestId('sheet-undo').click();
  await expect(page.locator('[data-kind="NAND"]')).toHaveCount(3);
});

test('the sheet zooms in and out, and is saved as a picture', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await page.getByTestId('view-sheet').click();
  await place(page, 'XNOR', 11, 6);
  const canvas = page.getByTestId('sheet-canvas');
  const before = (await canvas.boundingBox())!.width;
  await page.getByTestId('sheet-zoom-in').click();
  await expect(canvas).toHaveAttribute('data-zoom', '1.5');
  await expect(page.getByTestId('sheet-zoom-level')).toHaveText('150%');
  expect((await canvas.boundingBox())!.width).toBeGreaterThan(before * 1.4);
  // Zoomed in, tapping still puts things where the grid says.
  await place(page, 'NOT', 3.5, 3.5);
  await expect(page.locator('[data-element="G2"]')).toHaveAttribute(
    'transform',
    `translate(${2 * 24} ${2 * 24})`,
  );
  await page.getByTestId('sheet-zoom-fit').click();
  await expect(canvas).toHaveAttribute('data-zoom', '1');

  const download = page.waitForEvent('download');
  await page.getByTestId('sheet-png').click();
  expect((await download).suggestedFilename()).toMatch(/\.png$/);
});

/** Opens a new project on the logic sheet. */
async function newSheet(page: Page) {
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await page.getByTestId('view-sheet').click();
}
const join = async (page: Page, pairs: [string, string][]) => {
  await page.getByTestId('sheet-tool-select').click();
  for (const [a, b] of pairs) {
    await port(page, a);
    await port(page, b);
  }
};
const choose = (page: Page, id: string) =>
  page.locator(`[data-element="${id}"] rect`).first().click();

test('the clocks pause, and step one change at a time', async ({ page }) => {
  await newSheet(page);
  await place(page, 'clock', 2, 4);
  await place(page, 'CNT', 9, 3);
  await join(page, [['CLK1.q', 'CNT1.clk']]);
  await page.getByTestId('sheet-pause').click();
  await expect(page.getByTestId('sheet-paused')).toBeVisible();
  const count = page.locator('[data-element="CNT1"] [data-value]');
  const before = Number(await count.getAttribute('data-value'));
  await page.waitForTimeout(1500);
  await expect(count).toHaveAttribute('data-value', String(before));
  // Two changes of the clock: one rising edge, one more.
  await page.getByTestId('sheet-step').click();
  await page.getByTestId('sheet-step').click();
  await expect(count).toHaveAttribute('data-value', String(before + 1));
  await page.getByTestId('sheet-pause').click();
  await expect(page.getByTestId('sheet-step')).toBeDisabled();
});

test('controlled buffers share a lamp, a pull-down holds it LOW, and unknown levels can be shown', async ({
  page,
}) => {
  await newSheet(page);
  await place(page, 'input', 2, 2);
  await place(page, 'input', 2, 8);
  await place(page, 'TRI', 9, 4);
  await place(page, 'PULLD', 9, 12);
  await place(page, 'output', 17, 6);
  await join(page, [
    ['IN1.q', 'T1.a'],
    ['IN2.q', 'T1.en'],
    ['T1.y', 'OUT1.a'],
    ['PD1.q', 'OUT1.a'],
  ]);
  const lamp = page.locator('[data-element="OUT1"]');
  await expect(page.locator('[data-wire]')).toHaveCount(4);
  // The buffer is off: its wire is floating, and the pull-down holds the lamp LOW.
  await expect(page.locator('[data-wire][data-level="z"]')).toHaveCount(1);
  await choose(page, 'IN1');
  await expect(lamp).toHaveAttribute('data-high', 'false');
  await choose(page, 'IN2');
  await expect(lamp).toHaveAttribute('data-high', 'true');

  // With unknown levels shown, a gate with a loose input shows X on its lamp.
  await place(page, 'AND', 9, 17);
  await place(page, 'output', 17, 17);
  await join(page, [
    ['IN1.q', 'G1.a'],
    ['G1.y', 'OUT2.a'],
  ]);
  await expect(page.locator('[data-element="OUT2"]')).not.toHaveAttribute('data-level', 'x');
  await page.getByTestId('sheet-strict').check();
  await expect(page.locator('[data-element="OUT2"]')).toHaveAttribute('data-level', 'x');
  await expect(page.locator('[data-element="OUT2"] text', { hasText: '?' })).toBeVisible();
});

test('a counter of 6 bits through a splitter and a probe; a tunnel carries a level', async ({
  page,
}) => {
  await newSheet(page);
  await place(page, 'CNT', 3, 2);
  await page.getByTestId('sheet-tool-select').click();
  await choose(page, 'CNT1');
  await page.getByTestId('sheet-bits').selectOption('6');
  await expect(page.locator('[data-port="CNT1.q5"]')).toBeVisible();
  await place(page, 'SPLIT', 11, 1);
  await page.getByTestId('sheet-tool-select').click();
  await choose(page, 'SP1');
  await page.getByTestId('sheet-bits').selectOption('6');
  await page.locator('[data-group="CNT1.q"]').click();
  await page.locator('[data-group="SP1.d"]').click();
  await expect(page.locator('[data-bus]')).toHaveAttribute('data-width', '6');
  // A probe on one bit, and a tunnel from the switch to a lamp far off.
  await place(page, 'PROBE', 18, 2);
  await place(page, 'input', 2, 15);
  await place(page, 'TX', 8, 16);
  await place(page, 'RX', 26, 18);
  await place(page, 'output', 33, 17);
  await join(page, [
    ['SP1.q5', 'P1.a'],
    ['IN1.q', 'TX1.a'],
    ['RX1.q', 'OUT1.a'],
  ]);
  await expect(page.locator('[data-element="P1"] [data-value]')).toHaveAttribute('data-value', '0');
  await choose(page, 'IN1');
  await expect(page.locator('[data-element="OUT1"]')).toHaveAttribute('data-high', 'true');
});

test('test vectors check a circuit row by row', async ({ page }) => {
  await newSheet(page);
  await page.getByTestId('sheet-build').click();
  await page.getByTestId('sheet-build-expression').fill("A'B + AB'");
  await page.getByTestId('sheet-build-go').click();
  await page.getByTestId('sheet-vectors').click();
  for (let i = 0; i < 4; i++) await page.getByTestId('sheet-vector-add').click();
  // Rows 00→0, 01→1, 10→1, 11→1 (the last one wrong on purpose).
  const cell = (row: number, col: number) =>
    page.getByTestId('sheet-vector-row').nth(row).getByTestId('sheet-vector-cell').nth(col);
  await cell(1, 1).click();
  await cell(1, 2).click();
  await cell(2, 0).click();
  await cell(2, 2).click();
  await cell(3, 0).click();
  await cell(3, 1).click();
  await cell(3, 2).click();
  await page.getByTestId('sheet-vector-run').click();
  await expect(page.getByTestId('sheet-vector-result')).toContainText('3');
  await expect(page.getByTestId('sheet-vector-row').nth(3)).toHaveAttribute('data-ok', 'false');
  await expect(page.getByTestId('sheet-vector-row').nth(0)).toHaveAttribute('data-ok', 'true');
});

test('a table of five inputs and two outputs is built, with its product of sums', async ({
  page,
}) => {
  await newSheet(page);
  await page.getByTestId('sheet-build').click();
  await page.getByTestId('sheet-build-expression').fill('A·E + B');
  await page.getByTestId('sheet-build-outputs-2').click();
  await expect(page.getByTestId('sheet-build-sum').first()).toHaveText('Y1 = A·E + B');
  // Y2: only the last row.
  await page.getByTestId('sheet-build-cell-2').last().click();
  await page.getByTestId('sheet-build-go').click();
  await expect(page.locator('[data-kind="input"]')).toHaveCount(5);
  await expect(page.locator('[data-kind="output"]')).toHaveCount(2);
  await page.getByTestId('sheet-table').click();
  await expect(page.getByTestId('sheet-row')).toHaveCount(32);
  await expect(page.getByTestId('sheet-product').first()).toContainText('(A + B)·(B + E)');
});

test('a large sheet, a wire branched from another, and a wire moved aside', async ({ page }) => {
  await newSheet(page);
  await place(page, 'input', 2, 4);
  await place(page, 'output', 14, 2);
  await place(page, 'output', 14, 9);
  await join(page, [['IN1.q', 'OUT1.a']]);
  // Choose the wire, then tap another input: a branch from the same switch.
  await page.locator('[data-wire] path').first().click({ force: true });
  await port(page, 'OUT2.a');
  await expect(page.locator('[data-wire]')).toHaveCount(2);
  await expect(page.locator('[data-joint]')).toHaveCount(1);
  // Drag the chosen wire's upright run sideways, and put it back.
  await page.locator('[data-wire] path').first().click({ force: true });
  const handle = page.getByTestId('sheet-wire-handle');
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByTestId('sheet-route-reset')).toBeVisible();
  await page.getByTestId('sheet-route-reset').click();
  await expect(page.getByTestId('sheet-route-reset')).toHaveCount(0);

  await page.getByTestId('sheet-large').check();
  const canvas = page.getByTestId('sheet-canvas');
  await expect(canvas).toHaveAttribute('data-large', 'true');
  await expect(canvas).toHaveAttribute('viewBox', `0 0 ${80 * 24} ${48 * 24}`);
  await expect(page.getByTestId('sheet-zoom-level')).toHaveText('50%');
});

test('two fingers zoom the sheet (D-160)', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'fingers');
  await newSheet(page);
  const canvas = page.getByTestId('sheet-canvas');
  const box = (await canvas.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', apart?: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: apart
        ? [
            { x: x - apart, y, id: 0 },
            { x: x + apart, y, id: 1 },
          ]
        : [],
    });
  await send('touchStart', 40);
  for (let apart = 44; apart <= 80; apart += 4) await send('touchMove', apart);
  await send('touchEnd');
  await expect
    .poll(async () => Number(await canvas.getAttribute('data-zoom')))
    .toBeGreaterThan(1.8);
  expect(await page.evaluate(() => window.visualViewport!.scale)).toBe(1);
  // The buttons go on to their next step from there.
  await page.getByTestId('sheet-zoom-out').click();
  await expect(canvas).toHaveAttribute('data-zoom', '1.5');
});
