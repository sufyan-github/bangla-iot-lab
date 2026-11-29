import { describe, expect, it } from 'vitest';
import {
  MAX_OBSERVATION_COLUMNS,
  emptyObservations,
  isObservationTable,
  isReadingColumn,
  splitColumn,
} from './observations';

describe('the observation table (D-120)', () => {
  const table = {
    columns: ['BAT1:voltage', 'LED1:I', 'R1:V'],
    rows: [
      { at: 0, values: { 'BAT1:voltage': 9, 'LED1:I': null, 'R1:V': null } },
      { at: 2000, auto: true, values: { 'BAT1:voltage': 9, 'LED1:I': 0.021 }, note: 'চালু' },
    ],
  };

  it('accepts a table of readings and settings, with notes', () => {
    expect(isObservationTable(emptyObservations())).toBe(true);
    expect(isObservationTable(table)).toBe(true);
  });

  it('refuses what it could not show', () => {
    expect(isObservationTable({ columns: ['R1'], rows: [] })).toBe(false);
    expect(isObservationTable({ columns: ['R1:Voltage'], rows: [] })).toBe(false);
    expect(isObservationTable({ ...table, rows: [{ at: -1, values: {} }] })).toBe(false);
    expect(isObservationTable({ ...table, rows: [{ at: 0, values: { 'R1:V': '3' } }] })).toBe(
      false,
    );
    expect(isObservationTable({ ...table, rows: [{ at: 0, values: { nope: 1 } }] })).toBe(false);
    expect(
      isObservationTable({ ...table, rows: [{ at: 0, values: {}, note: 'x'.repeat(201) }] }),
    ).toBe(false);
    expect(isObservationTable({ ...table, extra: 1 })).toBe(false);
    const many = Array.from({ length: MAX_OBSERVATION_COLUMNS + 1 }, (_, i) => `R${i}:V`);
    expect(isObservationTable({ columns: many, rows: [] })).toBe(false);
  });

  it('names a column by its part and what it measures', () => {
    expect(splitColumn('BAT1:voltage')).toEqual({ part: 'BAT1', what: 'voltage' });
    expect(isReadingColumn('LED1:I')).toBe(true);
    expect(isReadingColumn('BAT1:voltage')).toBe(false);
  });
});
