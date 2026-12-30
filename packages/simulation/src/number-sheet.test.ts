import { isLogicSheet } from '@banglalab/shared';
import { describe, expect, it } from 'vitest';
import { numberSheet, sumSheet } from './number-sheet';
import { evaluateSheet } from './sheet';

const lit = (sheet: ReturnType<typeof sumSheet>, label: string) => {
  const lamp = sheet.elements.find((e) => e.kind === 'output' && e.label === label)!;
  return evaluateSheet(sheet, 0).levels[`${lamp.id}.a`] === true;
};

describe('circuits from the Numbers page (D-161)', () => {
  it('sets a number on its switches and into the digits', () => {
    for (const [value, width] of [
      [9, 4],
      [45, 8],
      [0xbeef, 16],
    ] as const) {
      const sheet = numberSheet(value, width);
      expect(isLogicSheet(sheet)).toBe(true);
      const { levels } = evaluateSheet(sheet, 0);
      const digits = sheet.elements.filter((e) => e.kind === 'HEX');
      const shown = digits.map((e) =>
        [0, 1, 2, 3].reduce((sum, i) => sum + (levels[`${e.id}.d${i}`] ? 2 ** i : 0), 0),
      );
      expect(shown.reduce((sum, digit, i) => sum + digit * 16 ** i, 0)).toBe(value);
      const probe = sheet.elements.find((e) => e.kind === 'PROBE');
      if (width === 16) expect(probe).toBeUndefined();
      else
        expect(
          Array.from({ length: width }, (_, i) =>
            levels[`${probe!.id}.d${i}`] ? 2 ** i : 0,
          ).reduce((a, b) => a + b),
        ).toBe(value);
    }
  });

  it('adds and subtracts, every lamp right', () => {
    for (const [a, b, width] of [
      [5, 3, 4],
      [15, 15, 4],
      [200, 100, 8],
    ] as const) {
      const sum = sumSheet(a, b, width, '+');
      expect(isLogicSheet(sum)).toBe(true);
      for (let i = 0; i <= width; i++)
        expect(lit(sum, String(2 ** i))).toBe(Math.floor((a + b) / 2 ** i) % 2 === 1);
    }
    for (const [a, b] of [
      [5, 3],
      [3, 5],
    ] as const) {
      const difference = sumSheet(a, b, 4, '-');
      for (let i = 0; i < 4; i++)
        expect(lit(difference, String(2 ** i))).toBe(((a - b + 16) >> i) % 2 === 1);
      expect(lit(difference, 'Bout')).toBe(a < b);
    }
  });
});
