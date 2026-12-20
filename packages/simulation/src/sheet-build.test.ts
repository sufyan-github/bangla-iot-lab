import { SHEET_GATES, isLogicSheet } from '@banglalab/shared';
import { describe, expect, it } from 'vitest';
import { sheetTruthTable } from './sheet';
import {
  circuitFromColumns,
  circuitFromExpression,
  circuitFromTable,
  gateCount,
  readExpression,
} from './sheet-build';

/** The output column of a built circuit, read back through the sheet's own truth table. */
const column = (inputs: number, outputs: boolean[], nand = false) => {
  const sheet = circuitFromTable({ inputs, outputs }, { nand })!;
  expect(isLogicSheet(sheet)).toBe(true);
  return { sheet, back: sheetTruthTable(sheet)!.rows.map((row) => row.outputs[0]) };
};

/** A built circuit's own truth table, read by the sheet, as one output column. */
const circuitTable = (sheet: Parameters<typeof sheetTruthTable>[0]) =>
  sheetTruthTable(sheet)!.rows.map((row) => row.outputs[0]);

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
    for (const bad of ['', 'A +', 'G', '(A', 'A)', 'A ^', 'A'.repeat(201)])
      expect(readExpression(bad), bad).toBeNull();
    // XOR (D-147), binding looser than AND and tighter than OR, and a name in front.
    expect(readExpression('A ^ B')?.outputs).toEqual([false, true, true, false]);
    expect(readExpression('Y = A ⊕ B')?.outputs).toEqual([false, true, true, false]);
    expect(readExpression('A ⊕ B + C')?.outputs).toEqual(readExpression('(A ⊕ B) + C')?.outputs);
    expect(readExpression("A ⊕ BC'")?.outputs).toEqual(readExpression("A ⊕ (BC')")?.outputs);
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

  it('builds several outputs at once, sharing the gates they have in common', () => {
    // A half adder: S = A XOR B, C = A·B.
    const sum = [false, true, true, false];
    const carry = [false, false, false, true];
    const sheet = circuitFromColumns(2, [sum, carry])!;
    expect(isLogicSheet(sheet)).toBe(true);
    const table = sheetTruthTable(sheet)!;
    expect(table.rows.map((r) => r.outputs)).toEqual(sum.map((s, i) => [s, carry[i]]));
    expect(sheet.elements.filter((e) => e.kind === 'output').map((e) => e.label)).toEqual([
      'Y1',
      'Y2',
    ]);
    // Two outputs with a term in common share its AND gate: A·B and A·B + C.
    const shared = circuitFromColumns(3, [
      [false, false, false, false, false, false, true, true],
      [false, true, false, true, false, true, true, true],
    ])!;
    expect(shared.elements.filter((e) => e.kind === 'AND')).toHaveLength(1);
  });

  it('reads E and F, and builds on a large sheet what does not fit on a normal one', () => {
    const six = readExpression('AB + CD + EF')!;
    expect(six.inputs).toBe(6);
    const sheet = circuitFromTable(six)!;
    expect(sheetTruthTable(sheet)!.rows.map((r) => r.outputs[0])).toEqual(six.outputs);
    // Six-way parity: 32 terms of six letters, too many for a normal sheet, and for a large one.
    const parity = Array.from({ length: 64 }, (_, r) => r.toString(2).split('1').length % 2 === 0);
    expect(circuitFromTable({ inputs: 6, outputs: parity })).toBeNull();
    // Five-way parity, 16 terms, fits on a large sheet.
    const five = Array.from({ length: 32 }, (_, r) => r.toString(2).split('1').length % 2 === 0);
    const big = circuitFromTable({ inputs: 5, outputs: five })!;
    expect(big.large).toBe(true);
    expect(sheetTruthTable(big)!.rows.map((r) => r.outputs[0])).toEqual(five);
  });
});

describe('the circuit of an expression as written (D-147)', () => {
  it('has a gate for each operation written, and works as the expression does', () => {
    const text = "Y = A'B + AB' + AB";
    const sheet = circuitFromExpression(text)!;
    const kinds = sheet.elements.map((e) => e.kind).sort();
    // Two NOTs (A', B'), three ANDs, one OR; switches A and B; lamp Y.
    expect(kinds).toEqual(['AND', 'AND', 'AND', 'NOT', 'NOT', 'OR', 'input', 'input', 'output']);
    expect(gateCount(sheet)).toBe(6);
    expect(circuitTable(sheet)).toEqual(readExpression(text)!.outputs);
    // The simplest circuit of the same table is one OR gate.
    expect(gateCount(circuitFromTable(readExpression(text)!)!)).toBe(1);
  });

  it('builds XOR, nested brackets and NOT of a bracket as written', () => {
    for (const text of ["(A + B)' C", 'A ⊕ B ⊕ C', "((A B)' + C)(D + A')", '1', "A'"]) {
      const sheet = circuitFromExpression(text);
      expect(sheet, text).not.toBeNull();
      expect(circuitTable(sheet!), text).toEqual(readExpression(text)!.outputs);
    }
    expect(circuitFromExpression('A +')).toBeNull();
  });
});
