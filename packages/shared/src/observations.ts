import { Type, type Static } from 'typebox';
import { Value } from 'typebox/value';

/**
 * The observation table (D-120): what a student measured, a row at a time, as
 * they would write it in a practical notebook. Each column is one quantity of
 * one part: a reading of the running circuit (its voltage, current or power)
 * or one of the part's settings (a battery's voltage, a resistor's value, the
 * light on an LDR). It is kept with the project, apart from the circuit, so
 * the circuit's own format does not change.
 */

/** The readings a column can take from the running circuit, by their letters. */
export const OBSERVATION_READINGS = ['V', 'I', 'P'] as const;
export type ObservationReading = (typeof OBSERVATION_READINGS)[number];

/** How many columns and rows one table holds, and how long a row's note is. */
export const MAX_OBSERVATION_COLUMNS = 10;
export const MAX_OBSERVATION_ROWS = 500;
export const MAX_OBSERVATION_NOTE = 200;

/**
 * A column, as the part's id, a colon and what is measured: "R1:V" for the
 * resistor's voltage, "BAT1:voltage" for the battery's setting. A row keeps
 * its values by these, so choosing other columns never mixes up a row.
 */
const ColumnSchema = Type.String({
  pattern: '^[A-Za-z0-9_-]{1,40}:(V|I|P|[a-z][A-Za-z0-9]{0,30})$',
});

const RowSchema = Type.Object(
  {
    /** The lab's time when it was taken, in milliseconds since the circuit was switched on. */
    at: Type.Number({ minimum: 0 }),
    /** Taken by the timer, not by the student's press. */
    auto: Type.Optional(Type.Boolean()),
    /** Each column's value when the row was taken; null when it had none (the circuit was off). */
    values: Type.Record(ColumnSchema, Type.Union([Type.Number(), Type.Null()]), {
      additionalProperties: false,
    }),
    note: Type.Optional(Type.String({ maxLength: MAX_OBSERVATION_NOTE })),
  },
  { additionalProperties: false },
);

export const ObservationTableSchema = Type.Object(
  {
    columns: Type.Array(ColumnSchema, { maxItems: MAX_OBSERVATION_COLUMNS }),
    rows: Type.Array(RowSchema, { maxItems: MAX_OBSERVATION_ROWS }),
  },
  { additionalProperties: false },
);

export type ObservationTable = Static<typeof ObservationTableSchema>;
export type ObservationRow = Static<typeof RowSchema>;

export function emptyObservations(): ObservationTable {
  return { columns: [], rows: [] };
}

export function isObservationTable(value: unknown): value is ObservationTable {
  return Value.Check(ObservationTableSchema, value);
}

/** A column's part and what it measures. */
export function splitColumn(column: string): { part: string; what: string } {
  const colon = column.indexOf(':');
  return { part: column.slice(0, colon), what: column.slice(colon + 1) };
}

/** A column's key for a part and what it measures. */
export function observationColumn(part: string, what: string): string {
  return `${part}:${what}`;
}

/** Whether a column is a reading of the running circuit, not a setting. */
export function isReadingColumn(column: string): boolean {
  return (OBSERVATION_READINGS as readonly string[]).includes(splitColumn(column).what);
}
