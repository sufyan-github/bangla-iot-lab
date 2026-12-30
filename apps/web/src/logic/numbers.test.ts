import { describe, expect, it } from 'vitest';
import {
  addBits,
  bcdOf,
  bitsOf,
  digitGroups,
  flipped,
  grayOf,
  halvings,
  inFours,
  negative,
  placesOf,
  readNumber,
  valueOf,
  written,
} from './numbers';

describe('the Numbers page (D-161)', () => {
  it('reads what is typed in each base, in Bangla digits too, or says why not', () => {
    expect(readNumber('45', 10, 8)).toEqual({ value: 45 });
    expect(readNumber('৪৫', 10, 8)).toEqual({ value: 45 });
    expect(readNumber('0010 1101', 2, 8)).toEqual({ value: 45 });
    expect(readNumber('55', 8, 8)).toEqual({ value: 45 });
    expect(readNumber('2d', 16, 8)).toEqual({ value: 45 });
    expect(readNumber('', 10, 8)).toEqual({ error: 'empty' });
    expect(readNumber('12', 2, 8)).toEqual({ error: 'digit' });
    expect(readNumber('8', 8, 8)).toEqual({ error: 'digit' });
    expect(readNumber('-3', 10, 8)).toEqual({ error: 'digit' });
    expect(readNumber('4.5', 10, 8)).toEqual({ error: 'digit' });
    expect(readNumber('256', 10, 8)).toEqual({ error: 'range' });
    expect(readNumber('255', 10, 8)).toEqual({ value: 255 });
    expect(readNumber('9'.repeat(400), 10, 16)).toEqual({ error: 'range' });
  });

  it('writes and explains every 8-bit number so that it comes out the same', () => {
    for (let n = 0; n < 256; n++) {
      expect(valueOf(bitsOf(n, 8))).toBe(n);
      for (const base of [10, 2, 8, 16] as const)
        expect(readNumber(written(n, base, 8), base, 8)).toEqual({ value: n });
      const steps = halvings(n);
      expect(
        parseInt(
          steps
            .map((s) => s.left)
            .reverse()
            .join(''),
          2,
        ),
      ).toBe(n);
      expect(steps.at(-1)!.to).toBe(0);
      expect(placesOf(n, 8).reduce((a, b) => a + b, 0)).toBe(n);
      for (const base of [8, 16] as const) {
        const groups = digitGroups(n, base, 8);
        expect(parseInt(groups.map((g) => g.digit).join(''), base)).toBe(n);
        expect(parseInt(groups.map((g) => g.bits).join(''), 2)).toBe(n);
      }
    }
    expect(written(45, 2, 8)).toBe('0010 1101');
    expect(inFours(bitsOf(45, 16))).toBe('0000 0000 0010 1101');
  });

  it('adds with carries, for every pair of 4-bit numbers', () => {
    for (let a = 0; a < 16; a++)
      for (let b = 0; b < 16; b++) {
        const { sum, carryOut } = addBits(a, b, 4);
        expect(carryOut * 16 + valueOf(sum)).toBe(a + b);
      }
    expect(addBits(5, 3, 4).carries).toEqual([0, 1, 1, 1, 0]);
  });

  it('subtracts by adding the other way up and one: the carry out says which was bigger', () => {
    for (let a = 0; a < 16; a++)
      for (let b = 0; b < 16; b++) {
        const { sum, carryOut } = addBits(a, valueOf(flipped(bitsOf(b, 4))), 4, 1);
        expect(carryOut).toBe(a >= b ? 1 : 0);
        expect(carryOut ? valueOf(sum) : valueOf(sum) - 16).toBe(a - b);
      }
  });

  it('makes a negative number in three steps, to the last one that fits', () => {
    expect(negative(5, 8).result.join('')).toBe('11111011');
    expect(negative(128, 8).result.join('')).toBe('10000000');
    for (let n = 1; n <= 128; n++) expect(valueOf(negative(n, 8).result)).toBe(256 - n);
  });

  it('codes in BCD and Gray', () => {
    expect(bcdOf(45)).toBe('0100 0101');
    expect(bcdOf(255)).toBe('0010 0101 0101');
    const gray = (n: number) => grayOf(n, 8).replace(' ', '');
    for (let n = 1; n < 256; n++)
      expect([...gray(n)].filter((bit, i) => bit !== gray(n - 1)[i])).toHaveLength(1);
  });
});
