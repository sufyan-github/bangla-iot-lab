import { SHEET_GATES, sheetGateOutput } from '@banglalab/shared';
import { gateInputs, readExpression } from '@banglalab/simulation';
import { expect, it } from 'vitest';
import { gateEquation } from './GatesTab';

it('writes each gate as an equation that means the same (D-162)', () => {
  for (const gate of SHEET_GATES)
    for (const asked of [2, 3, 4]) {
      const inputs = gateInputs(gate, asked);
      const read = readExpression(gateEquation(gate, asked))!;
      expect(read.inputs).toBe(inputs);
      read.outputs.forEach((y, row) =>
        expect(y, `${gate} ${inputs} row ${row}`).toBe(
          sheetGateOutput(
            gate,
            Array.from({ length: inputs }, (_, i) => ((row >> (inputs - 1 - i)) & 1) === 1),
          ),
        ),
      );
    }
});
