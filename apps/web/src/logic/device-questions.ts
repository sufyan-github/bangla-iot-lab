import type { Device } from '@banglalab/simulation';

/**
 * Questions on digital devices in the way an exam asks them (D-167): made as
 * they are asked, each with one right choice and its reason. Numbers in
 * `values` are counts and are shown in the reader's digits; strings are bits
 * and names, shown as they are.
 */
export const DEVICE_ASKS = {
  half: ['halfOutput'],
  full: ['fullOutput'],
  encoder: ['encoderLines', 'encoderOutput'],
  decoder: ['decoderLines', 'decoderOutput'],
  register: ['registerBits', 'shiftAfter'],
  counter: ['counterStates', 'counterFlops', 'counterAfter'],
} as const satisfies Record<Device, readonly string[]>;
export type DeviceAsk = (typeof DEVICE_ASKS)[Device][number];

/** What each level of the practice page asks. */
export const LEVEL_ASKS: Record<1 | 2 | 3, readonly DeviceAsk[]> = {
  1: ['halfOutput', 'encoderLines', 'decoderLines', 'registerBits'],
  2: ['fullOutput', 'encoderOutput', 'decoderOutput', 'counterStates'],
  3: ['shiftAfter', 'counterFlops', 'counterAfter'],
};

export interface DeviceQuestion {
  topic: 'devices';
  ask: DeviceAsk;
  values: Record<string, string | number>;
  answer: string;
  choices: string[];
  address: string;
}

type Random = (n: number) => number;
const binary = (value: number, width: number) => value.toString(2).padStart(width, '0');
const raised = (n: number) => `2${'⁰¹²³⁴⁵⁶⁷⁸⁹'[n]}`;

/** The right answer among three wrong ones: the first three offered that differ, in any order. */
function among(random: Random, answer: string, offered: readonly (string | number)[]): string[] {
  const wrong = [...new Set(offered.map(String))].filter((x) => x !== answer).slice(0, 3);
  const left = [answer, ...wrong];
  return Array.from({ length: left.length }, () => left.splice(random(left.length), 1)[0]!);
}

export function deviceQuestion(ask: DeviceAsk, random: Random): DeviceQuestion {
  const device = (Object.keys(DEVICE_ASKS) as Device[]).find((d) =>
    (DEVICE_ASKS[d] as readonly string[]).includes(ask),
  )!;
  const say = (
    values: Record<string, string | number>,
    answer: string | number,
    offered: readonly (string | number)[],
    form?: string,
  ): DeviceQuestion => ({
    topic: 'devices',
    ask,
    values,
    answer: String(answer),
    choices: among(random, String(answer), offered),
    address: `/logic?tab=devices&device=${device}${form ? `&form=${form}` : ''}`,
  });
  /** A few numbers around one, for wrong answers that look likely. */
  const near = (value: number, states: number) =>
    [1, states - 1, 2, states - 2, 3].map((d) => (value + d) % states);

  switch (ask) {
    case 'halfOutput':
    case 'fullOutput': {
      const bits = Array.from({ length: ask === 'halfOutput' ? 2 : 3 }, () => random(2));
      const sum = bits.reduce((a, b) => a + b, 0);
      const carry = ask === 'halfOutput' ? 'C' : 'Cout';
      const as = (total: number) => `${carry}=${total >> 1}, S=${total & 1}`;
      return say(
        {
          given: ['A', 'B', 'Cin']
            .flatMap((n, i) => (i in bits ? [`${n}=${bits[i]}`] : []))
            .join(', '),
          sum: `${bits.join(' + ')} = ${sum}`,
          bits: binary(sum, 2),
        },
        as(sum),
        [0, 1, 2, 3].map(as),
      );
    }
    case 'encoderLines': {
      const out = 2 + random(4);
      const lines = 2 ** out;
      return say({ lines, power: `${raised(out)} = ${lines}` }, out, [
        lines / 2,
        out + 1,
        lines,
        out - 1,
        2 * lines,
      ]);
    }
    case 'decoderLines': {
      const inputs = 2 + random(4);
      const lines = 2 ** inputs;
      return say({ inputs, power: `${raised(inputs)} = ${lines}` }, lines, [
        2 * inputs,
        lines / 2,
        2 * lines,
        lines - 1,
        inputs,
      ]);
    }
    case 'encoderOutput': {
      const line = 1 + random(7);
      const bits = binary(line, 3);
      return say(
        { line: `D${line}`, power: `${line} = ${bits}` },
        bits,
        [binary(7 - line, 3), ...near(line, 8).map((n) => binary(n, 3))],
        '8',
      );
    }
    case 'decoderOutput': {
      const line = random(8);
      const bits = binary(line, 3);
      return say(
        { bits, power: `${bits} = ${line}` },
        `D${line}`,
        [7 - line, ...near(line, 8)].map((n) => `D${n}`),
        '8',
      );
    }
    case 'registerBits': {
      const width = [4, 8, 16][random(3)]!;
      return say({ width }, width, [width / 2, 2 * width, 2 ** (width / 4), width + 1]);
    }
    case 'shiftAfter': {
      const held = random(16);
      const d = random(2);
      const bits = binary(held, 4);
      const after = `${d}${bits.slice(0, 3)}`;
      return say(
        { bits, d: String(d) },
        after,
        [
          `${bits.slice(1)}${d}`,
          `${1 - d}${bits.slice(0, 3)}`,
          bits,
          ...near(parseInt(after, 2), 16).map((n) => binary(n, 4)),
        ],
        'shift',
      );
    }
    case 'counterStates': {
      const flops = 2 + random(4);
      const states = 2 ** flops;
      return say({ flops, power: `${raised(flops)} = ${states}` }, states, [
        states - 1,
        2 * flops,
        2 * states,
        states / 2,
      ]);
    }
    case 'counterFlops': {
      const mod = [5, 6, 7, 10, 12, 16, 20, 30][random(8)]!;
      const flops = Math.ceil(Math.log2(mod));
      return say(
        {
          mod: `MOD-${mod}`,
          flops,
          less: `${raised(flops - 1)} = ${2 ** (flops - 1)}`,
          power: `${raised(flops)} = ${2 ** flops}`,
        },
        flops,
        [flops - 1, mod, flops + 1, 2 ** flops],
      );
    }
    case 'counterAfter': {
      const held = random(16);
      const pulses = 2 + random(5);
      const after = (held + pulses) % 16;
      const bits = binary(held, 4);
      return say(
        {
          bits,
          pulses,
          power: `${held} + ${pulses} = ${held + pulses}${held + pulses > 15 ? `, ${held + pulses} − 16 = ${after}` : ''}`,
        },
        binary(after, 4),
        [binary((held - pulses + 16) % 16, 4), ...near(after, 16).map((n) => binary(n, 4))],
        '4',
      );
    }
  }
}
