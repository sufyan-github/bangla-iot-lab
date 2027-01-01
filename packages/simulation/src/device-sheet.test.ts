import { isLogicSheet, type LogicSheet } from '@banglalab/shared';
import { describe, expect, it } from 'vitest';
import { DEVICES, DEVICE_CLOCK, DEVICE_FORMS, devicePins, deviceSheet } from './device-sheet';
import { evaluateSheet, type SheetState } from './sheet';

const press = (sheet: LogicSheet, held: boolean): LogicSheet => ({
  ...sheet,
  elements: sheet.elements.map((e) => (e.label === DEVICE_CLOCK ? { ...e, on: held } : e)),
});
const read = (sheet: LogicSheet, state: SheetState, names: readonly string[]) =>
  names
    .map((name) => sheet.elements.find((e) => e.kind === 'output' && e.label === name)!)
    .map((e) => (state.levels[`${e.id}.a`] ? '1' : '0'))
    .join('');
const shown = (device: (typeof DEVICES)[number], form: string, on: string[]) => {
  const sheet = deviceSheet(device, form, on);
  return read(sheet, evaluateSheet(sheet, 0), devicePins(device, form).outputs);
};

describe('the devices of a digital course (D-167)', () => {
  it('is a whole sheet in every form, its pins named and every input joined', () => {
    for (const device of DEVICES)
      for (const form of DEVICE_FORMS[device]) {
        const sheet = deviceSheet(device, form);
        expect(isLogicSheet(sheet)).toBe(true);
        const names = (kind: string) =>
          sheet.elements.flatMap((e) => (e.kind === kind ? [e.label!] : [])).sort();
        expect(names('input')).toEqual(devicePins(device, form).inputs.toSorted());
        expect(names('output')).toEqual(devicePins(device, form).outputs.toSorted());
        expect(evaluateSheet(sheet, 0).floating).toEqual([]);
      }
  });

  it('adds two bits, and three', () => {
    for (let row = 0; row < 8; row++) {
      const on = ['A', 'B', 'Cin'].filter((_, i) => (row >> i) & 1);
      const two = on.filter((name) => name !== 'Cin');
      expect(shown('half', 'one', two)).toBe(two.length.toString(2).padStart(2, '0'));
      expect(shown('full', 'one', on)).toBe(on.length.toString(2).padStart(2, '0'));
    }
  });

  it('encodes a line to its number, and decodes a number to its line', () => {
    for (const [form, bits] of [
      ['4', 2],
      ['8', 3],
    ] as const)
      for (let line = 0; line < Number(form); line++) {
        const binary = line.toString(2).padStart(bits, '0');
        expect(shown('encoder', form, [`D${line}`])).toBe(binary);
        const on = [...'ABC'].filter((_, i) => binary[i] === '1');
        const lines = Array.from({ length: Number(form) }, (_, i) => (i === line ? '1' : '0'));
        expect(shown('decoder', form, on)).toBe(lines.join(''));
      }
  });

  /** What the lamps show after each press of the clock, with the switches as given each time. */
  const run = (device: 'register' | 'counter', form: string, each: string[][]) => {
    let state: SheetState | undefined;
    const { outputs } = devicePins(device, form);
    return each.map((on) => {
      const sheet = deviceSheet(device, form, on);
      for (const held of [false, true, false]) state = evaluateSheet(press(sheet, held), 0, state);
      return read(sheet, state!, outputs);
    });
  };

  it('keeps a number until the next clock, or moves bits along', () => {
    expect(run('register', 'parallel', [['D3', 'D1'], ['D0'], []])).toEqual([
      '1010',
      '0001',
      '0000',
    ]);
    const sheet = deviceSheet('register', 'parallel', ['D3']);
    expect(read(sheet, evaluateSheet(sheet, 0), ['Q3'])).toBe('0');
    expect(run('register', 'shift', [['D'], [], ['D'], [], [], []])).toEqual([
      '1000',
      '0100',
      '1010',
      '0101',
      '0010',
      '0001',
    ]);
  });

  it('counts up and starts again', () => {
    for (const form of DEVICE_FORMS.counter) {
      const states = 2 ** Number(form);
      const counted = run('counter', form, Array<string[]>(states + 1).fill([]));
      expect(counted.map((bits) => parseInt(bits, 2))).toEqual(
        Array.from({ length: states + 1 }, (_, i) => (i + 1) % states),
      );
    }
  });
});
