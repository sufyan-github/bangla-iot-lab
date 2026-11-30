import { SHEET_GATES, isLogicSheet } from '@banglalab/shared';
import { describe, expect, it } from 'vitest';
import { sheetTruthTable } from './sheet';
import { circuitFromTable, readExpression } from './sheet-build';

/** The output column of a built circuit, read back through the sheet's own truth table. */
const column = (inputs: number, outputs: boolean[], nand = false) => {
  const sheet = circuitFromTable({ inputs, outputs }, { nand })!;
  expect(isLogicSheet(sheet)).toBe(true);
  return { sheet, back: sheetTruthTable(sheet)!.rows.map((row) => row.outputs[0]) };
};

/** A fixed run of pseudo-random numbers, so the test is the same every time. */
function* numbers(seed: number) {
  for (;;) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    yield seed;
  }
}

describe('a circuit from a truth table or an expression', () => {
  it('reads expressions written the ways a textbook and a keyboard write them', () => {
    const xor = [false, true, true, false];
    expect(readExpression("A'B + AB'")!.outputs).toEqual(xor);
    expect(readExpression('!A·B + A·!B')!.outputs).toEqual(xor);
    expect(readExpression('A̅B + AB̅')!.outputs).toEqual(xor);
    expect(readExpression('(a + b) * ~(a & b)')!.outputs).toEqual(xor);
    expect(readExpression('C')).toEqual({
      inputs: 3,
      outputs: [false, true, false, true, false, true, false, true],
    });
    expect(readExpression('1')).toEqual({ inputs: 1, outputs: [true, true] });
    for (const bad of ['', 'A +', 'E', '(A', 'A)', 'A ^ B', 'A'.repeat(201)])
      expect(readExpression(bad), bad).toBeNull();
  });

  it('builds a circuit with the same table, with AND, OR and NOT or with NAND alone', () => {
    const random = numbers(7);
    for (let n = 0; n < 120; n++) {
      const inputs = 1 + (n % 4);
      const bits = random.next().value!;
      const outputs = Array.from({ length: 1 << inputs }, (_, row) => ((bits >> row) & 1) === 1);
      for (const nand of [false, true]) {
        const { sheet, back } = column(inputs, outputs, nand);
        expect(back, `${inputs} inputs, ${bits} ${nand ? 'NAND' : ''}`).toEqual(outputs);
        const gates = sheet.elements.filter((e) =>
          (SHEET_GATES as readonly string[]).includes(e.kind),
        );
        if (nand) expect(gates.every((g) => g.kind === 'NAND')).toBe(true);
        else expect(gates.every((g) => ['AND', 'OR', 'NOT'].includes(g.kind))).toBe(true);
      }
    }
  });

  it('fits the hardest four-input table, a four-way XOR, on the sheet either way', () => {
    const parity = Array.from(
      { length: 16 },
      (_, row) => [0, 1, 2, 3].filter((b) => (row >> b) & 1).length % 2 === 1,
    );
    for (const nand of [false, true]) {
      const { sheet, back } = column(4, parity, nand);
      expect(back).toEqual(parity);
      expect(sheet.elements.length).toBeLessThanOrEqual(30);
      expect(sheet.elements.every((e) => e.x + 3 <= 40 && e.y + 3 <= 24)).toBe(true);
    }
  });

  it('names the switches A to D and the lamp Y, and builds a constant for 0 and 1', () => {
    const { sheet } = column(2, [false, false, false, true]);
    expect(sheet.elements.filter((e) => e.kind === 'input').map((e) => e.label)).toEqual([
      'A',
      'B',
    ]);
    expect(sheet.elements.find((e) => e.kind === 'output')!.label).toBe('Y');
    // A AND B is one AND gate, nothing more.
    expect(sheet.elements.map((e) => e.kind).sort()).toEqual(['AND', 'input', 'input', 'output']);
    // With NAND gates: a NAND, turned over by a NAND.
    expect(
      column(2, [false, false, false, true], true).sheet.elements.filter((e) => e.kind === 'NAND'),
    ).toHaveLength(2);
    for (const value of [false, true]) {
      const { sheet: constant, back } = column(2, [value, value, value, value]);
      expect(back).toEqual([value, value, value, value]);
      expect(constant.elements.find((e) => e.kind === 'const')!.on).toBe(value);
    }
  });
});
