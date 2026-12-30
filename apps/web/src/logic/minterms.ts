import { bitsOf, plainDigits } from './numbers';

/** Rows of a truth table where Y is 1, as minterm numbers: the equations page's other way in (D-163). */

/** "1, 3, 5" (or with spaces, or Σm( ) round it) as row numbers; null when any is none of the table's. */
export function readMinterms(typed: string, inputs: number): number[] | null {
  const text = typed.replace(/^\s*(Σ|∑)?\s*m?\s*\(?/i, '').replace(/\)\s*$/, '');
  const parts = text
    .split(/[\s,،;]+/)
    .filter(Boolean)
    .map(plainDigits);
  if (parts.some((part) => !/^\d{1,3}$/.test(part) || Number(part) >= 1 << inputs)) return null;
  return [...new Set(parts.map(Number))].sort((a, b) => a - b);
}

/** The table's rows that are 1, added up: each a product of every input. */
export const sumOfMinterms = (minterms: readonly number[], inputs: number) =>
  minterms
    .map((row) =>
      bitsOf(row, inputs)
        .map((bit, i) => 'ABCD'[i]! + (bit ? '' : "'"))
        .join(''),
    )
    .join(' + ');
