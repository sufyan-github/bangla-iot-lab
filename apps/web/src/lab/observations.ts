import {
  MAX_OBSERVATION_ROWS,
  isReadingColumn,
  observationColumn,
  splitColumn,
  type CircuitComponent,
  type CircuitDocument,
  type ObservationTable,
} from '@banglalab/shared';
import type { MessageKey } from '@banglalab/i18n';
import type { SimulationResult } from '@banglalab/simulation';

/**
 * What the observation table (D-120) can measure, and how each column is
 * written: one unit for the whole column, given in its heading, as a
 * practical notebook has it.
 */
export interface Measure {
  label: MessageKey;
  /** The unit in the heading; empty for a count, a yes or no. */
  unit: string;
  /** What a stored value is multiplied by to be in that unit (amperes to milliamperes: 1000). */
  scale: number;
  /** A yes or no, stored as 1 or 0. */
  yesNo?: boolean;
}

/** The readings of the running circuit, by their letters. */
const READINGS: Record<string, Measure> = {
  V: { label: 'meter.voltage', unit: 'V', scale: 1 },
  I: { label: 'meter.current', unit: 'mA', scale: 1000 },
  P: { label: 'meter.power', unit: 'mW', scale: 1000 },
};

/** The parts' settings that can be a column. A fraction from 0 to 1 is written as a percentage. */
const SETTINGS: Record<string, Measure> = {
  voltage: { label: 'observe.set.voltage', unit: 'V', scale: 1 },
  volts: { label: 'observe.set.voltage', unit: 'V', scale: 1 },
  resistance: { label: 'observe.set.resistance', unit: 'Ω', scale: 1 },
  capacitance: { label: 'observe.set.capacitance', unit: 'µF', scale: 1e6 },
  position: { label: 'observe.set.position', unit: '%', scale: 100 },
  light: { label: 'observe.set.light', unit: '%', scale: 100 },
  moisture: { label: 'observe.set.moisture', unit: '%', scale: 100 },
  wetness: { label: 'observe.set.wetness', unit: '%', scale: 100 },
  gas: { label: 'observe.set.gas', unit: '%', scale: 100 },
  co: { label: 'observe.set.gas', unit: '%', scale: 100 },
  charge: { label: 'observe.set.charge', unit: '%', scale: 100 },
  threshold: { label: 'observe.set.threshold', unit: '%', scale: 100 },
  celsius: { label: 'observe.set.celsius', unit: '°C', scale: 1 },
  humidity: { label: 'observe.set.humidity', unit: '%', scale: 1 },
  hpa: { label: 'observe.set.pressure', unit: 'hPa', scale: 1 },
  distance: { label: 'observe.set.distance', unit: 'cm', scale: 1 },
  range: { label: 'observe.set.range', unit: 'cm', scale: 1 },
  hz: { label: 'observe.set.frequency', unit: 'Hz', scale: 1 },
  offset: { label: 'observe.set.offset', unit: 'V', scale: 1 },
  limit: { label: 'observe.set.limit', unit: 'A', scale: 1 },
  ph: { label: 'observe.set.ph', unit: '', scale: 1 },
  ppm: { label: 'observe.set.tds', unit: 'ppm', scale: 1 },
  ntu: { label: 'observe.set.turbidity', unit: 'NTU', scale: 1 },
  pm25: { label: 'observe.set.dust', unit: 'µg/m³', scale: 1 },
  km: { label: 'observe.set.distance', unit: 'km', scale: 1 },
  closed: { label: 'observe.set.closed', unit: '', scale: 1, yesNo: true },
  obstacle: { label: 'observe.set.obstacle', unit: '', scale: 1, yesNo: true },
  motion: { label: 'observe.set.motion', unit: '', scale: 1, yesNo: true },
  detected: { label: 'observe.set.obstacle', unit: '', scale: 1, yesNo: true },
};

/** How a column is written, or undefined for one the lab no longer knows. */
export function measureOf(column: string): Measure | undefined {
  const { what } = splitColumn(column);
  return isReadingColumn(column) ? READINGS[what] : SETTINGS[what];
}

/** Parts with nothing to measure: the breadboards. */
const NOT_MEASURED = new Set(['breadboard']);

/** The columns a part offers: its readings, then the settings it has. */
export function columnsOf(part: CircuitComponent): string[] {
  if (NOT_MEASURED.has(part.type)) return [];
  const props = ('props' in part ? part.props : {}) as Record<string, unknown>;
  const settings = Object.keys(SETTINGS).filter(
    (key) => typeof props[key] === 'number' || typeof props[key] === 'boolean',
  );
  return [...Object.keys(READINGS), ...settings].map((what) => observationColumn(part.id, what));
}

/** A column's value in the circuit now, as stored (SI units, a yes as 1); null when it has none. */
export function valueNow(
  column: string,
  circuit: CircuitDocument,
  result: SimulationResult | null,
): number | null {
  const { part, what } = splitColumn(column);
  if (isReadingColumn(column)) {
    const reading = result?.readings[part];
    if (!reading) return null;
    const value = what === 'V' ? reading.voltage : what === 'I' ? reading.current : reading.power;
    return Number.isFinite(value) ? value : null;
  }
  const component = circuit.components.find((c) => c.id === part);
  const props = (component && 'props' in component ? component.props : {}) as Record<
    string,
    unknown
  >;
  const value = props[what];
  if (typeof value === 'boolean') return value ? 1 : 0;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * The table with a row taken now: each chosen column's value, at the lab's
 * time. Unchanged when it has no columns or is full.
 */
export function withReading(
  table: ObservationTable,
  circuit: CircuitDocument,
  result: SimulationResult | null,
  labTimeMs: number,
  auto = false,
): ObservationTable {
  if (table.columns.length === 0 || table.rows.length >= MAX_OBSERVATION_ROWS) return table;
  const values: Record<string, number | null> = {};
  for (const column of table.columns) values[column] = valueNow(column, circuit, result);
  const row = { at: Math.max(0, Math.round(labTimeMs)), values, ...(auto ? { auto: true } : {}) };
  return { ...table, rows: [...table.rows, row] };
}

/** A stored value in its column's unit, rounded for the page: three significant figures. */
export function inUnit(column: string, value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const measure = measureOf(column);
  const scaled = value * (measure?.scale ?? 1);
  return Number(scaled.toPrecision(3));
}

/** The table as rows for a spreadsheet: time in seconds, then each column in its unit, then the note. */
export function tableRows(table: ObservationTable): (number | string | null)[][] {
  return table.rows.map((row, index) => [
    index + 1,
    Number((row.at / 1000).toFixed(2)),
    ...table.columns.map((column) => inUnit(column, row.values[column])),
    row.note ?? '',
  ]);
}
