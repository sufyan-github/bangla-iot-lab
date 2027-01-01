import { translate } from '@banglalab/i18n';
import type { MessageKey } from '@banglalab/i18n';
import { isLogicSheet } from '@banglalab/shared';
import { circuitFromGates, sheetTruthTable } from '@banglalab/simulation';
import { describe, expect, it } from 'vitest';
import { INPUTS, PUZZLES, PUZZLE_GATES, compare, lampOf, rowsOf } from './puzzles';

/** What each story says, written out by itself, so that a puzzle and its words cannot part. */
const SAYS: Record<string, (a: boolean, b: boolean, c: boolean, d: boolean) => boolean> = {
  press: (a, b) => a && b,
  bell: (a, b) => a || b,
  stairs: (a, b) => a !== b,
  both: (a, b) => !(a && b),
  empty: (a, b) => !a && !b,
  match: (a, b) => a === b,
  alarm: (a, b, c) => (a || b) && c,
  fan: (a, b, c) => (a && b) || c,
  pump: (a, b, c) => !a && !b && c,
  school: (a, b, c) => a && b && !c,
  smoke: (a, b, c, d) => (a || b) && (c || d),
  vault: (a, b, c, d) => (a && b) || (c && d),
  code: (a, b, c, d) => a === b && c === d,
};

describe('gate puzzles (D-166)', () => {
  it('wants the lamp its story says, on every row, and is solved by what it was made with', () => {
    for (const puzzle of PUZZLES) {
      for (const row of compare(puzzle, puzzle.made)) {
        const [a = false, b = false, c = false, d = false] = row.inputs;
        expect(row.wanted, `${puzzle.id} ${row.inputs}`).toBe(SAYS[puzzle.id]!(a, b, c, d));
        expect(row.given).toBe(row.wanted);
      }
      expect(
        compare(
          puzzle,
          puzzle.made.map(() => null),
        ).every((r) => r.given === null),
      ).toBe(true);
    }
  });

  it('is not solved by the same gate everywhere, nor by most guesses', () => {
    for (const puzzle of PUZZLES) {
      let guesses: (typeof PUZZLE_GATES)[number][][] = [[]];
      puzzle.made.forEach(() => {
        guesses = guesses.flatMap((g) => PUZZLE_GATES.map((x) => [...g, x]));
      });
      const solving = guesses.filter((g) =>
        compare(puzzle, g).every((row) => row.given === row.wanted),
      );
      expect(solving.length, puzzle.id).toBeGreaterThan(0);
      expect(solving.length / guesses.length, puzzle.id).toBeLessThanOrEqual(1 / 6);
    }
  });

  it('opens as a circuit that lights the same lamp', () => {
    for (const puzzle of PUZZLES) {
      const sheet = circuitFromGates(puzzle.shape, puzzle.made);
      expect(isLogicSheet(sheet)).toBe(true);
      expect(sheetTruthTable(sheet)!.rows.map((row) => row.outputs[0])).toEqual(
        rowsOf(puzzle.shape).map((inputs) => lampOf(puzzle.shape, puzzle.made, inputs)),
      );
    }
  });

  it('has its story and every input in both languages', () => {
    for (const puzzle of PUZZLES)
      for (const locale of ['bn', 'en'] as const)
        for (const key of ['', ...['.A', '.B', '.C', '.D'].slice(0, INPUTS[puzzle.shape])]) {
          const name = `puzzle.${puzzle.id}${key}`;
          const text = translate(locale, name as MessageKey);
          expect(text, name).toBeTruthy();
          expect(text).not.toBe(name);
        }
  });
});
