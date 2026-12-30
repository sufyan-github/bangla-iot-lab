/** The sums behind the Numbers page of the logic lab (D-161). Whole numbers, up to 16 bits. */

export const BASES = [10, 2, 8, 16] as const;
export type Base = (typeof BASES)[number];
export const WIDTHS = [4, 8, 16] as const;
export type Width = (typeof WIDTHS)[number];

export const largest = (width: number) => 2 ** width - 1;

/** Bangla digits as the ones programs use, and no spaces: 1011 0010 is written in fours. */
export const plainDigits = (typed: string) =>
  typed.replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d))).replace(/\s/g, '');

const ALLOWED: Record<Base, RegExp> = {
  2: /^[01]+$/,
  8: /^[0-7]+$/,
  10: /^[0-9]+$/,
  16: /^[0-9a-f]+$/i,
};

/** What was typed, as a number, or why it is none. */
export function readNumber(
  typed: string,
  base: Base,
  width: number,
): { value: number } | { error: 'empty' | 'digit' | 'range' } {
  const text = plainDigits(typed);
  if (text === '') return { error: 'empty' };
  if (!ALLOWED[base].test(text)) return { error: 'digit' };
  const value = parseInt(text, base);
  return value > largest(width) ? { error: 'range' } : { value };
}

/** The number's bits, the biggest place first. */
export const bitsOf = (value: number, width: number): number[] =>
  Array.from({ length: width }, (_, i) => Math.floor(value / 2 ** (width - 1 - i)) % 2);

export const valueOf = (bits: readonly number[]) => bits.reduce((sum, bit) => sum * 2 + bit, 0);

/** "0010 1101": in fours, from the right. */
export const inFours = (bits: readonly number[]) =>
  bits.map((bit, i) => (i > 0 && (bits.length - i) % 4 === 0 ? ' ' : '') + bit).join('');

/** Written in a base: binary to its full width, the others with no zeros in front. */
export const written = (value: number, base: Base, width: number) =>
  base === 2 ? inFours(bitsOf(value, width)) : value.toString(base).toUpperCase();

/** Dividing by two until nothing is left: the remainders, read upwards, are the bits. */
export function halvings(value: number): { from: number; to: number; left: number }[] {
  const steps = [];
  let from = value;
  do {
    const to = Math.floor(from / 2);
    steps.push({ from, to, left: from % 2 });
    from = to;
  } while (from > 0);
  return steps;
}

/** The place values that have a 1, the biggest first: 45 is 32 + 8 + 4 + 1. */
export const placesOf = (value: number, width: number) =>
  bitsOf(value, width).flatMap((bit, i) => (bit ? [2 ** (width - 1 - i)] : []));

/** Each hexadecimal (or octal) digit beside its own four (or three) bits. */
export function digitGroups(value: number, base: 8 | 16, width: number) {
  const size = base === 16 ? 4 : 3;
  const count = Math.ceil(width / size);
  return Array.from({ length: count }, (_, i) => {
    const digit = Math.floor(value / base ** (count - 1 - i)) % base;
    return { digit: digit.toString(base).toUpperCase(), bits: bitsOf(digit, size).join('') };
  });
}

/**
 * Adding two numbers bit by bit. `carries` has the carry into each place, one
 * place more than the numbers have; the first of them is the carry out.
 */
export function addBits(a: number, b: number, width: number, carryIn: 0 | 1 = 0) {
  const [x, y] = [bitsOf(a, width), bitsOf(b, width)];
  const carries = Array<number>(width + 1).fill(0);
  carries[width] = carryIn;
  const sum = Array<number>(width).fill(0);
  for (let i = width - 1; i >= 0; i--) {
    const total = x[i]! + y[i]! + carries[i + 1]!;
    sum[i] = total % 2;
    carries[i] = total > 1 ? 1 : 0;
  }
  return { a: x, b: y, carries, sum, carryOut: carries[0]! };
}

export const flipped = (bits: readonly number[]) => bits.map((bit) => 1 - bit);

/** −n in two's complement, in its three steps. n is 1 to 2^(width−1). */
export function negative(n: number, width: number) {
  const bits = bitsOf(n, width);
  const inverted = flipped(bits);
  return { bits, inverted, result: bitsOf((valueOf(inverted) + 1) % 2 ** width, width) };
}

/** Binary-coded decimal: four bits for each decimal digit. */
export const bcdOf = (value: number) =>
  [...String(value)].map((digit) => bitsOf(Number(digit), 4).join('')).join(' ');

/** Gray code: from one number to the next only one bit changes. */
export const grayOf = (value: number, width: number) =>
  inFours(bitsOf(value ^ Math.floor(value / 2), width));
