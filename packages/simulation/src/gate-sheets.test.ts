import { SHEET_GATES, isLogicSheet, sheetGateOutput } from '@banglalab/shared';
import { describe, expect, it } from 'vitest';
import { sheetTruthTable } from './sheet';
import { gateAlone, gateCount, gateFromNands, gateInputs } from './sheet-build';

describe('circuits from the Gates page (D-162)', () => {
  it('makes every gate, alone and from NAND only, right on every row, for one to four inputs', () => {
    for (const gate of SHEET_GATES)
      for (const asked of [2, 3, 4]) {
        const inputs = gateInputs(gate, asked);
        const wanted = Array.from({ length: 1 << inputs }, (_, row) =>
          sheetGateOutput(
            gate,
            Array.from({ length: inputs }, (_, i) => ((row >> (inputs - 1 - i)) & 1) === 1),
          ),
        );
        for (const sheet of [gateAlone(gate, asked), gateFromNands(gate, asked)]) {
          expect(isLogicSheet(sheet)).toBe(true);
          const table = sheetTruthTable(sheet)!;
          expect(
            table.rows.map((r) => r.outputs[0]),
            `${gate} ${inputs}`,
          ).toEqual(wanted);
        }
        expect(gateCount(gateAlone(gate, asked))).toBe(1);
        expect(
          gateFromNands(gate, asked).elements.every((e) =>
            ['input', 'output', 'NAND'].includes(e.kind),
          ),
        ).toBe(true);
      }
  });

  it('takes as few NAND gates as it can for two inputs', () => {
    const counts = Object.fromEntries(
      SHEET_GATES.map((gate) => [gate, gateCount(gateFromNands(gate, 2))]),
    );
    expect(counts).toEqual({ AND: 2, OR: 3, NOT: 1, NAND: 1, NOR: 4, XOR: 4, XNOR: 5, BUF: 2 });
  });
});
