import type { LogicSheet } from '@banglalab/shared';
import { SheetBuilder } from './number-sheet';

/**
 * The circuits inside the devices of a digital course (D-167): adders, an
 * encoder, a decoder, registers and a counter, from gates and flip-flops, laid
 * out as a textbook draws them. Every output has an upright line of its own, so
 * that no two wires lie on one another.
 */
export const DEVICES = ['half', 'full', 'encoder', 'decoder', 'register', 'counter'] as const;
export type Device = (typeof DEVICES)[number];

/** The forms a device comes in: how many lines or bits, or a register's two kinds. */
export const DEVICE_FORMS = {
  half: ['one'],
  full: ['one'],
  encoder: ['4', '8'],
  decoder: ['4', '8'],
  register: ['parallel', 'shift'],
  counter: ['2', '3', '4'],
} as const satisfies Record<Device, readonly string[]>;

/** The name of the push button that is the clock of a register or a counter. */
export const DEVICE_CLOCK = 'CLK';

/** The names of a device's switches and lamps, the highest bit first where they are one number. */
export function devicePins(device: Device, form: string): { inputs: string[]; outputs: string[] } {
  const row = (letter: string, count: number) =>
    Array.from({ length: count }, (_, i) => `${letter}${i}`);
  const letters = (count: number) => [...'ABC'.slice(0, count)];
  switch (device) {
    case 'half':
      return { inputs: ['A', 'B'], outputs: ['C', 'S'] };
    case 'full':
      return { inputs: ['A', 'B', 'Cin'], outputs: ['Cout', 'S'] };
    case 'encoder':
      return { inputs: row('D', Number(form)), outputs: letters(form === '8' ? 3 : 2) };
    case 'decoder':
      return { inputs: letters(form === '8' ? 3 : 2), outputs: row('D', Number(form)) };
    case 'register':
      return form === 'shift'
        ? { inputs: ['D'], outputs: row('Q', 4) }
        : { inputs: row('D', 4).reverse(), outputs: row('Q', 4).reverse() };
    case 'counter':
      return { inputs: [], outputs: row('Q', Number(form)).reverse() };
  }
}

/** The device as a circuit, with the switches named in `on` set. */
export function deviceSheet(device: Device, form: string, on: readonly string[] = []): LogicSheet {
  const build = new SheetBuilder(false);
  const input = (label: string, x: number, y: number) =>
    `${build.add('input', x, y, { label, on: on.includes(label) })}.q`;
  const lamp = (label: string, x: number, y: number) => `${build.add('output', x, y, { label })}.a`;
  const clock = (x: number, y: number) => `${build.add('button', x, y, { label: DEVICE_CLOCK })}.q`;

  switch (device) {
    case 'half': {
      const [a, b] = [input('A', 0, 0), input('B', 0, 5)];
      const [xor, and] = [build.add('XOR', 9, 1), build.add('AND', 9, 5)];
      for (const gate of [xor, and]) {
        build.join(a, `${gate}.a`, 5);
        build.join(b, `${gate}.b`, 7);
      }
      build.join(`${xor}.y`, lamp('S', 16, 1), 14);
      build.join(`${and}.y`, lamp('C', 16, 5), 14);
      break;
    }
    case 'full': {
      const [a, b, c] = [input('A', 0, 0), input('B', 0, 4), input('Cin', 0, 8)];
      const first = build.add('XOR', 8, 1);
      const sum = build.add('XOR', 17, 2);
      const passed = build.add('AND', 17, 8);
      const made = build.add('AND', 17, 13);
      const or = build.add('OR', 24, 10);
      for (const gate of [first, made]) {
        build.join(a, `${gate}.a`, 5);
        build.join(b, `${gate}.b`, 6);
      }
      for (const gate of [sum, passed]) {
        build.join(`${first}.y`, `${gate}.a`, 13);
        build.join(c, `${gate}.b`, 14);
      }
      build.join(`${passed}.y`, `${or}.a`, 22);
      build.join(`${made}.y`, `${or}.b`, 22);
      build.join(`${sum}.y`, lamp('S', 30, 2), 28);
      build.join(`${or}.y`, lamp('Cout', 30, 10), 28);
      break;
    }
    case 'encoder': {
      const lines = Number(form);
      const { outputs } = devicePins(device, form);
      const from = Array.from({ length: lines }, (_, i) => input(`D${i}`, 0, i * 3));
      // Placed so that no gate's pin is level with a line that ends before it.
      const tops = lines === 8 ? [2, 11, 17] : [1, 7];
      for (const [o, name] of outputs.entries()) {
        const place = 1 << (outputs.length - 1 - o);
        const fed = from.flatMap((_, i) => (i & place ? [i] : []));
        const y = tops[o]!;
        const gate = build.add('OR', 7 + lines, y, fed.length > 2 ? { inputs: fed.length } : {});
        for (const [port, i] of fed.entries())
          build.join(from[i]!, `${gate}.${'abcd'[port]}`, 4 + i);
        build.join(`${gate}.y`, lamp(name, 13 + lines, y), 11 + lines);
      }
      break;
    }
    case 'decoder': {
      const { inputs, outputs } = devicePins(device, form);
      const many = inputs.length;
      // Each letter with its NOT under it: two upright lines, the letter and its opposite.
      const tops = many === 3 ? [0, 8, 17] : [0, 7];
      const rails = inputs.map((name, i) => {
        const plain = input(name, 0, tops[i]!);
        const not = build.add('NOT', 6, tops[i]! + 2);
        build.join(plain, `${not}.a`, 4);
        return [`${not}.y`, plain] as const;
      });
      const gates = 12 + 2 * many;
      const gap = many === 3 ? 3 : 4;
      for (const [o, name] of outputs.entries()) {
        const gate = build.add('AND', gates, o * gap, many === 3 ? { inputs: 3 } : {});
        for (const [i, rail] of rails.entries()) {
          const high = (o >> (many - 1 - i)) & 1;
          build.join(rail[high]!, `${gate}.${'abc'[i]}`, 10 + 2 * i + (high ? 0 : 1));
        }
        build.join(`${gate}.y`, lamp(name, gates + 6, o * gap), gates + 4);
      }
      break;
    }
    case 'register': {
      if (form === 'shift') {
        // In a row: each passes what it holds to the next.
        let before = input('D', 0, 5);
        const pulse = clock(0, 10);
        for (let i = 0; i < 4; i++) {
          const x = 7 + i * 8;
          const flop = build.add('DFF', x, 5);
          build.join(before, `${flop}.d`, x - 3);
          build.join(pulse, `${flop}.clk`, x - 1);
          build.join(`${flop}.q`, lamp(`Q${i}`, x + 5, 0), x + 4);
          before = `${flop}.q`;
        }
        break;
      }
      const names = [3, 2, 1, 0];
      const from = names.map((bit, i) => input(`D${bit}`, 0, i * 4));
      const pulse = clock(0, 17);
      for (const [i, bit] of names.entries()) {
        const flop = build.add('DFF', 9, i * 4);
        build.join(from[i]!, `${flop}.d`, 5);
        build.join(pulse, `${flop}.clk`, 7);
        build.join(`${flop}.q`, lamp(`Q${bit}`, 16, i * 4), 14);
      }
      break;
    }
    case 'counter': {
      // Each flip-flop turns over at every edge of its clock; the next one's clock is its Q̅.
      const one = `${build.add('const', 0, 0, { label: '1' })}.q`;
      let pulse = clock(0, 6);
      for (let i = 0; i < Number(form); i++) {
        const x = 7 + i * 8;
        const flop = build.add('TFF', x, 5);
        build.join(one, `${flop}.t`, x - 1);
        build.join(pulse, `${flop}.clk`, x - 2);
        build.join(`${flop}.q`, lamp(`Q${i}`, x + 5, 10), x + 4);
        pulse = `${flop}.nq`;
      }
      break;
    }
  }
  return build.sheet;
}
