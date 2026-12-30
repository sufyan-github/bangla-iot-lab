import { describe, expect, it } from 'vitest';
import { simplestTerms } from './sheet';
import { expressionValue, parseExpression, readExpression } from './sheet-build';
import { simplifySteps, writeExpression } from './simplify';

/** The sum of all the rows where a table is 1, its rows the bits of `table`. */
const allRows = (inputs: number, table: number) =>
  Array.from({ length: 1 << inputs }, (_, row) => row)
    .filter((row) => Math.floor(table / 2 ** row) % 2)
    .map((row) =>
      [...'ABCD'.slice(0, inputs)]
        .map((letter, i) => letter + ((row >> (inputs - 1 - i)) & 1 ? '' : "'"))
        .join(''),
    )
    .join(' + ');
const laws = (text: string) => simplifySteps(text)!.map((step) => step.law);
const last = (text: string) => simplifySteps(text)!.at(-1)?.text;

/** As many products and letters as the simplest form, and the same on every row. */
function reaches(text: string) {
  const { inputs, outputs } = readExpression(text)!;
  const end = last(text) ?? text;
  const read = parseExpression(end)!;
  outputs.forEach((y, row) => expect(expressionValue(read.tree, inputs, row), text).toBe(y));
  const best = simplestTerms(inputs, outputs);
  if (best.length > 0 && best[0]!.mask !== 0) {
    expect(end.split(' + '), `${text} → ${end}`).toHaveLength(best.length);
    const letters = best.reduce((n, t) => n + t.mask.toString(2).replaceAll('0', '').length, 0);
    expect(end.replace(/[^A-F]/g, ''), `${text} → ${end}`).toHaveLength(letters);
  }
}

describe('simplifying by the laws (D-163)', () => {
  it('takes a sum of products down step by step, saying what was used on what', () => {
    expect(simplifySteps("Y = A'B + AB' + AB")).toEqual([
      { law: 'merge', text: "B + AB'", used: "A'B + AB = B" },
      { law: 'shorten', text: 'B + A', used: "B + AB' = B + A" },
    ]);
    expect(laws('(A + B)(A + C)')).toEqual(['distribute', 'repeat', 'absorb']);
    expect(last('(A + B)(A + C)')).toBe('A + BC');
    expect(laws("((A + B)'C)'")).toEqual(['demorgan']);
    expect(laws("AB + A'C + BC")).toEqual(['consensus']);
    expect(laws("A + A'")).toEqual(['whole']);
    expect(last("AA'")).toBe('0');
    expect(last('A·0 + B')).toBe('B');
    expect(last('A ⊕ B')).toBe("A'B + AB'");
  });

  it('has nothing to do for what is simplest already, and reads only what can be read', () => {
    for (const text of ['A', "A + B'", "A'B + AB'", '1', 'AB'])
      expect(simplifySteps(text)).toEqual([]);
    expect(simplifySteps('A +')).toBeNull();
  });

  it('writes an expression back with the brackets it needs', () => {
    for (const text of ["(A + B)'C", "(AB)' + C", 'A(B ⊕ C)', "((A + B)C)'", "A'B + C"])
      expect(writeExpression(parseExpression(text)!.tree)).toBe(text);
  });

  it('reaches the simplest form of every table of two and three inputs, by the laws alone', () => {
    for (const inputs of [2, 3])
      for (let table = 1; table < 2 ** (2 ** inputs); table++) {
        const text = allRows(inputs, table);
        reaches(text);
        expect(laws(text), text).not.toContain('kmap');
      }
  });

  it('reaches it for four inputs too, only now and then by the K-map', () => {
    let tables = 0;
    let helped = 0;
    for (let table = 1; table < 65536; table += 97) {
      const text = allRows(4, table);
      reaches(text);
      tables++;
      if (laws(text).includes('kmap')) helped++;
    }
    expect(helped / tables).toBeLessThan(0.05);
  });

  it('takes any expression, however it is nested, of up to six inputs', () => {
    // A small generator with a fixed seed, so that a failure comes back.
    let seed = 7;
    const random = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    const make = (depth: number, letters: string): string => {
      if (depth === 0 || random(5) === 0) return letters[random(letters.length)]!;
      const [x, y] = [make(depth - 1, letters), make(depth - 1, letters)];
      const forms = ['(X + Y)', '(X·Y)', '(X ⊕ Y)', "(X + Y)'", "(X·Y)'", "X'"];
      return forms[random(6)]!.replace(/X|Y/g, (which) => (which === 'X' ? x : y));
    };
    for (let i = 0; i < 400; i++) reaches(make(3, 'ABCD'));
    for (let i = 0; i < 300; i++) reaches(make(4, 'ABCDEF'));
  });

  it('gives the K-map’s answer where the laws would write pages', () => {
    const steps = simplifySteps('A ⊕ B ⊕ C ⊕ D ⊕ E ⊕ F')!;
    expect(steps.at(-1)!.law).toBe('kmap');
    expect(steps.at(-1)!.text.split(' + ')).toHaveLength(32);
    for (const step of steps.slice(0, -1)) expect(step.text.length).toBeLessThanOrEqual(160);
  });
});
