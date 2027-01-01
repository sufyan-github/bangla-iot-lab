import { sheetGateOutput, type SheetGate } from '@banglalab/shared';
import type { GateShape } from '@banglalab/simulation';

/**
 * Gate puzzles (D-166): a situation in words, and empty places for one to three
 * gates. Any gates that give the right lamp on every row solve it, not only
 * those it was made with. The words are in the messages, by the puzzle's id.
 */
export const PUZZLE_GATES = [
  'AND',
  'OR',
  'NAND',
  'NOR',
  'XOR',
  'XNOR',
] as const satisfies readonly SheetGate[];
export type PuzzleGate = (typeof PUZZLE_GATES)[number];

export interface Puzzle {
  id: string;
  level: 1 | 2 | 3;
  shape: GateShape;
  /** What it was made with, in the order of the places. */
  made: readonly PuzzleGate[];
}

const one = (id: string, gate: PuzzleGate): Puzzle => ({
  id,
  level: 1,
  shape: 'one',
  made: [gate],
});
const two = (id: string, ...made: PuzzleGate[]): Puzzle => ({ id, level: 2, shape: 'two', made });
const three = (id: string, ...made: PuzzleGate[]): Puzzle => ({
  id,
  level: 3,
  shape: 'three',
  made,
});

export const PUZZLES: readonly Puzzle[] = [
  one('press', 'AND'),
  one('bell', 'OR'),
  one('stairs', 'XOR'),
  one('both', 'NAND'),
  one('empty', 'NOR'),
  one('match', 'XNOR'),
  two('alarm', 'OR', 'AND'),
  two('fan', 'AND', 'OR'),
  two('pump', 'NOR', 'AND'),
  two('school', 'NAND', 'NOR'),
  three('smoke', 'OR', 'OR', 'AND'),
  three('vault', 'AND', 'AND', 'OR'),
  three('code', 'XNOR', 'XNOR', 'AND'),
];

export const INPUTS: Record<GateShape, number> = { one: 2, two: 3, three: 4 };

/** The lamp for one row of inputs, or null while a place is empty. */
export function lampOf(
  shape: GateShape,
  gates: readonly (PuzzleGate | null)[],
  inputs: readonly boolean[],
): boolean | null {
  const [a, b, c, d] = inputs as [boolean, boolean, boolean, boolean];
  const [first, second, third] = gates;
  if (!first) return null;
  const x = sheetGateOutput(first, [a, b]);
  if (shape === 'one') return x;
  if (!second) return null;
  if (shape === 'two') return sheetGateOutput(second, [x, c]);
  return third ? sheetGateOutput(third, [x, sheetGateOutput(second, [c, d])]) : null;
}

export const rowsOf = (shape: GateShape): boolean[][] =>
  Array.from({ length: 1 << INPUTS[shape] }, (_, row) =>
    Array.from({ length: INPUTS[shape] }, (_, i) => ((row >> (INPUTS[shape] - 1 - i)) & 1) === 1),
  );

/** Every row with the lamp wanted and the one these gates give. */
export const compare = (puzzle: Puzzle, gates: readonly (PuzzleGate | null)[]) =>
  rowsOf(puzzle.shape).map((inputs) => ({
    inputs,
    wanted: lampOf(puzzle.shape, puzzle.made, inputs)!,
    given: lampOf(puzzle.shape, gates, inputs),
  }));

/** The puzzles solved, kept in this browser alone. */
const KEY = 'banglalab.puzzles';
export function readSolved(): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(kept) ? PUZZLES.map((p) => p.id).filter((id) => kept.includes(id)) : [];
  } catch {
    return [];
  }
}
export function keepSolved(ids: readonly string[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    // Not allowed here: they are kept as long as the page is open.
  }
}
