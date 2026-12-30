import { sheetGateOutput } from '@banglalab/shared';
import { readExpression } from '@banglalab/simulation';
import { describe, expect, it } from 'vitest';
import { readMinterms, sumOfMinterms } from './minterms';
import { LEVELS, couldAnswer, isRight, makeQuestion, type Random } from './practice';

const seeded = (seed: number): Random => {
  let state = seed;
  return (n) => {
    state = (state * 48271) % 2147483647;
    return state % n;
  };
};
const rows = (text: string) => readExpression(`(${text}) + C·0`)!.outputs.join();

describe('minterms (D-163)', () => {
  it('reads row numbers however they are typed, or none', () => {
    expect(readMinterms('1, 3,5', 3)).toEqual([1, 3, 5]);
    expect(readMinterms('Σm(৭, 0 0)', 3)).toEqual([0, 7]);
    expect(readMinterms('', 3)).toEqual([]);
    for (const bad of ['8', '1, x', '-1', '1.5']) expect(readMinterms(bad, 3)).toBeNull();
  });
  it('makes an equation true on those rows and no others', () => {
    for (let table = 1; table < 256; table++) {
      const wanted = Array.from({ length: 8 }, (_, row) => ((table >> row) & 1) === 1);
      const list = wanted.flatMap((y, row) => (y ? [row] : []));
      expect(readExpression(sumOfMinterms(list, 3))).toEqual({ inputs: 3, outputs: wanted });
    }
  });
});

describe('practice questions (D-163)', () => {
  const random = seeded(11);
  it('asks numbers whose answer is right, and takes it as people type it', () => {
    for (const level of LEVELS)
      for (let i = 0; i < 300; i++) {
        const q = makeQuestion('numbers', level, random);
        if (q.topic !== 'numbers') throw new Error('topic');
        const bare = q.answer.replaceAll(' ', '');
        const base = /toBinary|hexToBinary|negative/i.test(q.ask)
          ? 2
          : /^(toHex|binaryToHex)$/.test(q.ask)
            ? 16
            : 10;
        expect(parseInt(bare, base)).toBe(q.ask === 'negative' ? 256 - q.value : q.value);
        for (const typed of [q.answer, bare, bare.toLowerCase(), ` ${bare} `]) {
          expect(couldAnswer(q, typed)).toBe(true);
          expect(isRight(q, typed)).toBe(true);
        }
        expect(isRight(q, `${bare}1`)).toBe(false);
        expect(couldAnswer(q, 'xyz')).toBe(false);
      }
  });

  it('asks gates with one right choice among different ones', () => {
    for (const level of LEVELS)
      for (let i = 0; i < 200; i++) {
        const q = makeQuestion('gates', level, random);
        if (q.topic !== 'gates') throw new Error('topic');
        expect(new Set(q.choices).size).toBe(q.choices.length);
        expect(q.choices).toContain(q.answer);
        if (q.ask === 'output')
          expect(q.answer).toBe(sheetGateOutput(q.gate, q.inputs) ? '1' : '0');
        else expect(q.answer).toBe(q.gate);
      }
  });

  it('asks for a simplest form that only one choice is', () => {
    for (const level of LEVELS)
      for (let i = 0; i < 150; i++) {
        const q = makeQuestion('simplify', level, random);
        if (q.topic !== 'simplify') throw new Error('topic');
        expect(q.steps.length).toBeGreaterThan(0);
        expect(q.choices).toHaveLength(4);
        expect(q.choices.filter((c) => rows(c) === rows(q.given))).toEqual([q.answer]);
        expect(new Set(q.choices.map(rows)).size).toBe(4);
      }
  });
});
