import {
  MAX_OBSERVATION_ROWS,
  emptyObservations,
  isObservationTable,
  ledCircuitExample,
} from '@banglalab/shared';
import type { SimulationResult } from '@banglalab/simulation';
import { describe, expect, it } from 'vitest';
import { columnsOf, inUnit, measureOf, tableRows, valueNow, withReading } from './observations';

const circuit = ledCircuitExample();
const running = {
  readings: {
    LED1: { voltage: 1.987, current: 0.02131, power: 0.04234 },
    R1: { voltage: 7.013, current: 0.02131, power: 0.1494 },
  },
} as unknown as SimulationResult;
const part = (id: string) => circuit.components.find((c) => c.id === id)!;

describe('the observation table (D-120)', () => {
  it('offers each part its readings and its settings, and nothing for a breadboard', () => {
    expect(columnsOf(part('BAT1'))).toEqual(['BAT1:V', 'BAT1:I', 'BAT1:P', 'BAT1:voltage']);
    expect(columnsOf(part('R1'))).toContain('R1:resistance');
    expect(columnsOf(part('LED1'))).toEqual(['LED1:V', 'LED1:I', 'LED1:P']);
    expect(columnsOf(part('BB1'))).toEqual([]);
  });

  it('takes a row of the columns chosen, at the lab time', () => {
    const table = { columns: ['BAT1:voltage', 'LED1:I', 'R1:V'], rows: [] };
    const once = withReading(table, circuit, running, 2504.4);
    expect(once.rows).toEqual([
      { at: 2504, values: { 'BAT1:voltage': 9, 'LED1:I': 0.02131, 'R1:V': 7.013 } },
    ]);
    // Stopped, a reading has no value; a setting still has.
    const twice = withReading(once, circuit, null, 0, true);
    expect(twice.rows[1]).toEqual({
      at: 0,
      auto: true,
      values: { 'BAT1:voltage': 9, 'LED1:I': null, 'R1:V': null },
    });
    expect(isObservationTable(twice)).toBe(true);
  });

  it('takes nothing without columns, or once full', () => {
    expect(withReading(emptyObservations(), circuit, running, 0).rows).toEqual([]);
    const full = {
      columns: ['R1:V'],
      rows: Array.from({ length: MAX_OBSERVATION_ROWS }, () => ({ at: 0, values: {} })),
    };
    expect(withReading(full, circuit, running, 0)).toBe(full);
  });

  it('a switch is a yes or a no', () => {
    const withSwitch = {
      ...circuit,
      components: [
        ...circuit.components,
        { id: 'S1', type: 'switch', pins: { a: 'BB1.a20', b: 'BB1.a22' }, props: { closed: true } },
      ],
    } as typeof circuit;
    expect(valueNow('S1:closed', withSwitch, null)).toBe(1);
    expect(measureOf('S1:closed')?.yesNo).toBe(true);
  });

  it('writes each column in its own unit, to three figures', () => {
    expect(inUnit('LED1:I', 0.02131)).toBe(21.3);
    expect(inUnit('R1:P', 0.1494)).toBe(149);
    expect(inUnit('R1:V', 7.013)).toBe(7.01);
    expect(inUnit('POT1:position', 0.5)).toBe(50);
    expect(inUnit('R1:V', null)).toBe(null);
    const table = withReading({ columns: ['LED1:I'], rows: [] }, circuit, running, 1500);
    table.rows[0]!.note = 'নব অর্ধেকে';
    expect(tableRows(table)).toEqual([[1, 1.5, 21.3, 'নব অর্ধেকে']]);
  });
});
