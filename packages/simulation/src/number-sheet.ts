import {
  addSheetElement,
  connectSheet,
  emptySheet,
  setSheetElement,
  setWireRoute,
  type LogicSheet,
  type SheetEdit,
  type SheetKind,
} from '@banglalab/shared';

/**
 * Circuits for the Numbers page (D-161): a number on switches with its value
 * and its hexadecimal digits beside it, and two numbers into an adder or a
 * subtractor. The smallest bit is at the top, as the blocks have their pins.
 */
export class SheetBuilder {
  sheet: LogicSheet;
  constructor(large: boolean) {
    this.sheet = large ? { ...emptySheet(), large: true } : emptySheet();
  }
  private keep(edit: SheetEdit) {
    if (!edit.ok) throw new Error(`number circuit: ${edit.error}`);
    this.sheet = edit.sheet;
  }
  add(kind: SheetKind, x: number, y: number, change: Parameters<typeof setSheetElement>[2] = {}) {
    this.keep(addSheetElement(this.sheet, kind, x, y));
    const id = this.sheet.elements.at(-1)!.id;
    this.keep(setSheetElement(this.sheet, id, change));
    return id;
  }
  /** A wire whose upright run is at `mid`: with one place for each bit, no two lie on another. */
  join(from: string, to: string, mid: number) {
    this.keep(connectSheet(this.sheet, from, to));
    this.keep(setWireRoute(this.sheet, this.sheet.wires.at(-1)!.id, mid));
  }
  /** One switch for each bit, set as the number has them. */
  switches(value: number, width: number, y: number, name: (bit: number) => string) {
    return Array.from({ length: width }, (_, bit) =>
      this.add('input', 3, y + bit * 3, {
        on: Math.floor(value / 2 ** bit) % 2 === 1,
        label: name(bit),
      }),
    );
  }
}

/** Where the first bit's wire turns, just past the switches. */
const TURN = 8;

/** A number of 4, 8 or 16 bits: its switches, named by their place values, and what they make. */
export function numberSheet(value: number, width: 4 | 8 | 16): LogicSheet {
  const build = new SheetBuilder(width === 16);
  const bits = build.switches(value, width, 0, (bit) => String(2 ** bit));
  const blocks = TURN + width + 2;
  for (let digit = 0; digit < width / 4; digit++) {
    const id = build.add('HEX', blocks, digit * 12 + 4, { label: `×${16 ** digit}` });
    for (let i = 0; i < 4; i++) {
      const bit = digit * 4 + i;
      build.join(`${bits[bit]}.q`, `${id}.d${i}`, TURN + bit);
    }
  }
  // A probe takes eight bits at most. Its wires pass between the digits, or under the only one.
  if (width <= 8) {
    const probe = build.add('PROBE', blocks + 10, width === 8 ? 7 : 8, { bits: width });
    for (let i = 0; i < width; i++) build.join(`${bits[i]}.q`, `${probe}.d${i}`, TURN + i);
  }
  return build.sheet;
}

/** Two numbers of 4 or 8 bits, added or subtracted by a block, with a lamp for every bit. */
export function sumSheet(a: number, b: number, width: 4 | 8, op: '+' | '-'): LogicSheet {
  const build = new SheetBuilder(width === 8);
  const x = build.switches(a, width, 0, (bit) => `A${bit}`);
  const y = build.switches(b, width, width * 3, (bit) => `B${bit}`);
  const at = TURN + 2 * width + 2;
  const block = build.add(op === '+' ? 'ADD4' : 'SUB4', at, width * 3 - (width + 1), {
    bits: width,
  });
  const [out, over] = op === '+' ? ['s', 'cout'] : ['d', 'bout'];
  for (let i = 0; i < width; i++) {
    // A's wires come down and B's go up: the ones with furthest to go turn last, so none cross.
    build.join(`${x[i]}.q`, `${block}.a${i}`, TURN + width - 1 - i);
    build.join(`${y[i]}.q`, `${block}.b${i}`, TURN + width + i);
  }
  const top = Math.floor((width * 6 - (width + 1) * 3) / 2);
  for (let i = 0; i <= width; i++) {
    const last = i === width;
    const lamp = build.add('output', at + width + 9, top + i * 3, {
      label: last ? (op === '+' ? String(2 ** width) : 'Bout') : String(2 ** i),
    });
    build.join(`${block}.${last ? over : `${out}${i}`}`, `${lamp}.a`, at + 6 + i);
  }
  return build.sheet;
}
