import { sheetGateOutput, type SheetGate } from '@banglalab/shared';
import { readExpression, simplifySteps, type SimplifyStep } from '@banglalab/simulation';
import { bitsOf, inFours, negative, placesOf, plainDigits } from './numbers';
import { sumOfMinterms } from './minterms';
import { LEVEL_ASKS, deviceQuestion, type DeviceQuestion } from './device-questions';

/**
 * Questions of the practice page (D-163), made as they are asked, so they never
 * run out: converting numbers, knowing gates, simplifying, digital devices. Each knows its answer,
 * why, and where in the logic lab the same thing can be looked at.
 */
export const TOPICS = ['numbers', 'gates', 'simplify', 'devices'] as const;
export type Topic = (typeof TOPICS)[number];
export const LEVELS = [1, 2, 3] as const;
export type Level = (typeof LEVELS)[number];

export type Question = { address: string } & (
  | {
      topic: 'numbers';
      ask:
        | 'toBinary'
        | 'fromBinary'
        | 'toHex'
        | 'fromHex'
        | 'hexToBinary'
        | 'binaryToHex'
        | 'negative';
      /** What is given, as shown, and the number it is. */
      given: string;
      value: number;
      width: 4 | 8;
      answer: string;
      why: string;
    }
  | {
      topic: 'gates';
      ask: 'output';
      gate: SheetGate;
      inputs: boolean[];
      answer: '0' | '1';
      choices: string[];
    }
  | {
      topic: 'gates';
      ask: 'which';
      gate: SheetGate;
      count: number;
      answer: string;
      choices: string[];
    }
  | { topic: 'simplify'; given: string; answer: string; choices: string[]; steps: SimplifyStep[] }
  | DeviceQuestion
);

/** A whole number from 0 up to, not including, n. */
export type Random = (n: number) => number;
const pick = <T>(random: Random, list: readonly T[]): T => list[random(list.length)]!;
function shuffle<T>(random: Random, list: readonly T[]): T[] {
  const left = [...list];
  return Array.from({ length: left.length }, () => left.splice(random(left.length), 1)[0]!);
}

function numbers(level: Level, random: Random): Question {
  const width = level === 1 ? 4 : 8;
  const ask = pick(
    random,
    level === 1
      ? (['toBinary', 'fromBinary'] as const)
      : level === 2
        ? (['toBinary', 'fromBinary', 'hexToBinary', 'binaryToHex'] as const)
        : (['toHex', 'fromHex', 'negative'] as const),
  );
  // Big enough to be worth the level; a negative number's size is at most 127.
  const least = level === 1 ? 1 : 17;
  const value = least + random((ask === 'negative' ? 128 : 2 ** width) - least);
  const binary = inFours(bitsOf(value, width));
  const hex = value.toString(16).toUpperCase();
  const places = `${placesOf(value, width).join(' + ')} = ${value}`;
  const digits = [Math.floor(value / 16), value % 16];
  const byDigits = `${hex} = ${digits.map((d) => bitsOf(d, 4).join('')).join(' ')}`;
  const bySixteens = `${digits[0]} × 16 + ${digits[1]} = ${value}`;
  const about = `/logic?tab=numbers&bits=${width}&n=${value}`;
  const say = (given: string, answer: string, why: string, base: number): Question => ({
    topic: 'numbers',
    ask,
    given,
    value,
    width,
    answer,
    why,
    address: `${about}&base=${base}`,
  });
  switch (ask) {
    case 'toBinary':
      return say(String(value), binary, places, 10);
    case 'fromBinary':
      return say(binary, String(value), places, 2);
    case 'hexToBinary':
      return say(hex, binary, byDigits, 16);
    case 'binaryToHex':
      return say(binary, hex, byDigits, 2);
    case 'toHex':
      return say(String(value), hex, bySixteens, 10);
    case 'fromHex':
      return say(hex, String(value), bySixteens, 16);
    case 'negative': {
      const { inverted, result } = negative(value, width);
      return say(
        `−${value}`,
        inFours(result),
        `${binary} → ${inFours(inverted)} → ${inFours(result)}`,
        10,
      );
    }
  }
}

const SIMPLE: SheetGate[] = ['AND', 'OR', 'NAND', 'NOR'];
const ALL: SheetGate[] = [...SIMPLE, 'XOR', 'XNOR'];

function gates(level: Level, random: Random): Question {
  const gate = pick(random, level === 1 ? [...SIMPLE, 'NOT' as const] : ALL);
  if (level === 1) {
    const inputs = Array.from({ length: gate === 'NOT' ? 1 : 2 }, () => random(2) === 1);
    return {
      topic: 'gates',
      ask: 'output',
      gate,
      inputs,
      answer: sheetGateOutput(gate, inputs) ? '1' : '0',
      choices: ['0', '1'],
      address: `/logic?tab=gates&gate=${gate}`,
    };
  }
  const count = level === 2 ? 2 : 3;
  const others = shuffle(
    random,
    ALL.filter((g) => g !== gate),
  ).slice(0, 3);
  return {
    topic: 'gates',
    ask: 'which',
    gate,
    count,
    answer: gate,
    choices: shuffle(random, [gate, ...others]),
    address: `/logic?tab=gates&gate=${gate}&inputs=${count}`,
  };
}

/** One law, or two, with X and Y to be A and B either way round. */
const EXPRESSIONS: Record<1 | 2, string[]> = {
  1: ['X + XY', "XY + XY'", 'X(X + Y)', "XY + X'Y", 'X·1 + XY', "X'Y' + X'Y"],
  2: [
    "X + X'Y",
    "(X + Y)(X + Y')",
    "(XY)'",
    "(X + Y)'",
    "XY + X'Y + XY'",
    "(X' + Y)'",
    "X'(X + Y)",
    "(X'Y)'",
  ],
};
const outputsOf = (text: string, inputs: number) =>
  // With the last letter named, so that every expression is read with as many inputs.
  readExpression(`(${text}) + ${'ABC'[inputs - 1]}·0`)!.outputs;
const simplest = (text: string) => simplifySteps(text)!.at(-1)?.text ?? text;
const rowsOf = (outputs: readonly boolean[]) => outputs.flatMap((y, row) => (y ? [row] : []));

function simplify(level: Level, random: Random): Question {
  const inputs = level === 3 ? 3 : 2;
  let given: string;
  if (level === 3) {
    // Some rows of a three-input table, until they make something with a few steps to it.
    do {
      const rows = shuffle(random, [0, 1, 2, 3, 4, 5, 6, 7]).slice(0, 3 + random(3));
      given = sumOfMinterms(
        rows.sort((a, b) => a - b),
        3,
      );
    } while (simplifySteps(given)!.length < 2 || /^[01]$/.test(simplest(given)));
  } else {
    const [x, y] = random(2) ? ['A', 'B'] : ['B', 'A'];
    given = pick(random, EXPRESSIONS[level]).replaceAll('X', x!).replaceAll('Y', y!);
  }
  const steps = simplifySteps(given)!;
  const answer = steps.at(-1)!.text;
  // Wrong answers: right for every row but one or two, each another function altogether.
  const outputs = outputsOf(given, inputs);
  const seen = new Set([outputs.join()]);
  const wrong: string[] = [];
  while (wrong.length < 3) {
    const flips = shuffle(
      random,
      outputs.map((_, row) => row),
    ).slice(0, 1 + random(2));
    const other = outputs.map((y, row) => (flips.includes(row) ? !y : y));
    const rows = rowsOf(other);
    if (seen.has(other.join()) || rows.length === 0 || rows.length === other.length) continue;
    seen.add(other.join());
    wrong.push(simplest(sumOfMinterms(rows, inputs)));
  }
  return {
    topic: 'simplify',
    given,
    answer,
    choices: shuffle(random, [answer, ...wrong]),
    steps,
    address: `/logic?${new URLSearchParams({ tab: 'equation', eq: `Y = ${given}` })}`,
  };
}

export function makeQuestion(topic: Topic, level: Level, random: Random): Question {
  return topic === 'numbers'
    ? numbers(level, random)
    : topic === 'gates'
      ? gates(level, random)
      : topic === 'devices'
        ? deviceQuestion(pick(random, LEVEL_ASKS[level]), random)
        : simplify(level, random);
}

/**
 * Whether a typed answer is right. Zeros in front do not matter, except in a
 * negative number, whose bits must all be there; spaces and capitals never do.
 */
export function isRight(question: Question, typed: string): boolean {
  if (question.topic !== 'numbers') return typed === question.answer;
  const plain = (text: string) =>
    plainDigits(text)
      .toUpperCase()
      .replace(/^0+(?=.)/, '');
  if (question.ask === 'negative' && plainDigits(typed).length !== question.width) return false;
  return plain(typed) === plain(question.answer);
}

/** Whether what was typed could be an answer at all: the digits its base has. */
export function couldAnswer(question: Question, typed: string): boolean {
  if (question.topic !== 'numbers') return typed !== '';
  const digits =
    question.ask === 'toHex' || question.ask === 'binaryToHex'
      ? /^[0-9a-f]+$/i
      : question.ask === 'fromBinary' || question.ask === 'fromHex'
        ? /^\d+$/
        : /^[01]+$/;
  return digits.test(plainDigits(typed));
}

/** How many were right, of how many, by topic and level: kept in this browser alone. */
export type Score = Record<string, { right: number; all: number }>;
const KEY = 'banglalab.practice';
export const scoreKey = (topic: Topic, level: Level) => `${topic}-${level}`;

export function readScore(): Score {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (typeof kept !== 'object' || kept === null) return {};
    return Object.fromEntries(
      Object.entries(kept as Score).filter(
        ([, s]) => Number.isInteger(s?.right) && Number.isInteger(s?.all) && s.right <= s.all,
      ),
    );
  } catch {
    return {};
  }
}

export function keepScore(score: Score): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(score));
  } catch {
    // No room, or not allowed: the score lasts as long as the page.
  }
}
