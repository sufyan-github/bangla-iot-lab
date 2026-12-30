import { Type, type Static } from 'typebox';
import { Value } from 'typebox/value';
import { gateOutput, type GateKind } from './circuit';

/**
 * The logic sheet: a circuit drawn with logic symbols instead of chips. Each
 * element is a switch, a push button, a constant, a lamp, a clock, a gate, a
 * flip-flop or a larger block, and wires go
 * from an element's output to another's input. It is worked out as pure
 * logic (HIGH and LOW), with no voltages, as a textbook draws it.
 */

export const SHEET_GATES = ['AND', 'OR', 'NOT', 'NAND', 'NOR', 'XOR', 'XNOR', 'BUF'] as const;
export type SheetGate = (typeof SHEET_GATES)[number];
/** Gates that may have three or four inputs instead of two. */
export const SHEET_WIDE_GATES = ['AND', 'OR', 'NAND', 'NOR', 'XOR', 'XNOR'] as const;
export const SHEET_KINDS = [
  'input',
  'button',
  'const',
  'output',
  'clock',
  ...SHEET_GATES,
  'MUX',
  'FA',
  'DFF',
  'JKFF',
  'TFF',
  'SRFF',
  'SRL',
  'DL',
  'MUX4',
  'MUX8',
  'DMX4',
  'ENC4',
  'PENC',
  'ADD4',
  'SUB4',
  'CMP4',
  'HEX',
  'SEG7',
  'BCD7',
  'DEC',
  'CNT',
  'REG',
  'RAM',
  'SUB',
  'SPLIT',
  'PROBE',
  'TX',
  'RX',
  'SHIFT',
  'ROM',
  'MUL',
  'DIV',
  'SHL',
  'NEG',
  'BITC',
  'TRI',
  'PULLU',
  'PULLD',
] as const;
/**
 * Elements that remember one bit: the flip-flops, which change only on their
 * clock's rising edge, and the latches, which follow their inputs while enabled.
 */
export const SHEET_MEMORY_KINDS = ['DFF', 'JKFF', 'TFF', 'SRFF', 'SRL', 'DL'] as const;
/** Latches: they have no clock, and change as soon as their inputs say so. */
export const SHEET_LATCH_KINDS = ['SRL', 'DL'] as const;
/** Flip-flops that may be given PRE and CLR pins, which set or clear them at once. */
export const SHEET_PRESET_KINDS = ['DFF', 'JKFF', 'TFF', 'SRFF'] as const;
/**
 * Blocks that hold a number (a count, a register's or shift register's value,
 * a memory's words), changed on a clock edge.
 */
export const SHEET_STORE_KINDS = ['CNT', 'REG', 'RAM', 'SHIFT'] as const;
/**
 * Outputs that may share a line with others (D-142): a controlled buffer's,
 * which lets go of the line while it is off, and a pull resistor's, which
 * gives the line its level only while nothing else drives it.
 */
export const SHEET_SHARED_DRIVERS = ['TRI', 'PULLU', 'PULLD'] as const;
/** Kinds whose width in bits can be chosen, and the widths each may have. */
export const SHEET_WIDTHS: Partial<Record<SheetKind, { min: number; max: number; usual: number }>> =
  {
    SPLIT: { min: 2, max: 8, usual: 4 },
    PROBE: { min: 1, max: 8, usual: 1 },
    SHIFT: { min: 2, max: 8, usual: 4 },
    ROM: { min: 1, max: 8, usual: 4 },
    CNT: { min: 2, max: 8, usual: 4 },
    REG: { min: 1, max: 8, usual: 4 },
    RAM: { min: 1, max: 8, usual: 4 },
    ADD4: { min: 2, max: 8, usual: 4 },
    SUB4: { min: 2, max: 8, usual: 4 },
    CMP4: { min: 2, max: 8, usual: 4 },
    MUL: { min: 2, max: 4, usual: 4 },
    DIV: { min: 2, max: 8, usual: 4 },
    SHL: { min: 2, max: 8, usual: 4 },
    NEG: { min: 2, max: 8, usual: 4 },
    BITC: { min: 2, max: 8, usual: 4 },
  };
/** How many address bits a RAM may have: 16 to 64 words. */
export const RAM_ADDRESS_BITS = { min: 4, max: 6 } as const;
/** How many words a ROM holds (address A0 to A3). */
export const ROM_WORDS = 16;
/** How many words the RAM block holds when its address is not widened. */
export const RAM_WORDS = 16;
export type SheetKind = (typeof SHEET_KINDS)[number];

/** Each kind's input and output ports, in the order they are drawn, with a gate's usual two inputs. */
/** A seven-segment display's segments, a to g, as its pins are named. */
const SEGMENT_PINS = ['a', 'b', 'c', 'd', 'e', 'f', 'g'] as const;

/** Pins named by a letter and 0 up: d0, d1, d2… */
const pinRow = (letter: string, count: number) =>
  Array.from({ length: count }, (_, i) => `${letter}${i}`);
/** How many bits it takes to write the numbers 0 to n. */
const bitsFor = (n: number) => Math.max(1, Math.ceil(Math.log2(n + 1)));

/** The ports of a kind whose width can be chosen, at a width (and a RAM's address bits). */
function sizedPorts(
  kind: SheetKind,
  n: number,
  addressBits = 4,
): { inputs: readonly string[]; outputs: readonly string[] } | null {
  switch (kind) {
    case 'SPLIT':
      return { inputs: pinRow('d', n), outputs: pinRow('q', n) };
    case 'PROBE':
      return { inputs: n === 1 ? ['a'] : pinRow('d', n), outputs: [] };
    case 'SHIFT':
      return { inputs: ['d', 'clk'], outputs: pinRow('q', n) };
    case 'ROM':
      return { inputs: pinRow('a', 4), outputs: pinRow('q', n) };
    case 'CNT':
      return { inputs: ['clk', 'clr'], outputs: [...pinRow('q', n), 'co'] };
    case 'REG':
      return { inputs: [...pinRow('d', n), 'clk'], outputs: pinRow('q', n) };
    case 'RAM':
      return {
        inputs: [...pinRow('a', addressBits), ...pinRow('d', n), 'we', 'clk'],
        outputs: pinRow('q', n),
      };
    case 'ADD4':
      return {
        inputs: [...pinRow('a', n), ...pinRow('b', n), 'cin'],
        outputs: [...pinRow('s', n), 'cout'],
      };
    case 'SUB4':
      return {
        inputs: [...pinRow('a', n), ...pinRow('b', n), 'bin'],
        outputs: [...pinRow('d', n), 'bout'],
      };
    case 'CMP4':
      return { inputs: [...pinRow('a', n), ...pinRow('b', n)], outputs: ['lt', 'eq', 'gt'] };
    case 'MUL':
      return { inputs: [...pinRow('a', n), ...pinRow('b', n)], outputs: pinRow('p', 2 * n) };
    case 'DIV':
      return {
        inputs: [...pinRow('a', n), ...pinRow('b', n)],
        outputs: [...pinRow('q', n), ...pinRow('r', n), 'dz'],
      };
    case 'SHL':
      return {
        inputs: [...pinRow('a', n), ...pinRow('s', bitsFor(n - 1)), 'dir'],
        outputs: pinRow('y', n),
      };
    case 'NEG':
      return { inputs: pinRow('a', n), outputs: pinRow('y', n) };
    case 'BITC':
      return { inputs: pinRow('d', n), outputs: pinRow('c', bitsFor(n)) };
    default:
      return null;
  }
}
const usualPorts = (kind: SheetKind) => sizedPorts(kind, SHEET_WIDTHS[kind]!.usual)!;

export const SHEET_PORTS: Record<
  SheetKind,
  { inputs: readonly string[]; outputs: readonly string[] }
> = {
  input: { inputs: [], outputs: ['q'] },
  /** HIGH only while it is held down. */
  button: { inputs: [], outputs: ['q'] },
  /** Always 0, or always 1. */
  const: { inputs: [], outputs: ['q'] },
  output: { inputs: ['a'], outputs: [] },
  clock: { inputs: [], outputs: ['q'] },
  AND: { inputs: ['a', 'b'], outputs: ['y'] },
  OR: { inputs: ['a', 'b'], outputs: ['y'] },
  NOT: { inputs: ['a'], outputs: ['y'] },
  NAND: { inputs: ['a', 'b'], outputs: ['y'] },
  NOR: { inputs: ['a', 'b'], outputs: ['y'] },
  XOR: { inputs: ['a', 'b'], outputs: ['y'] },
  XNOR: { inputs: ['a', 'b'], outputs: ['y'] },
  /** A buffer: Y is A. */
  BUF: { inputs: ['a'], outputs: ['y'] },
  /** Two data inputs and the select: Y is A while SEL is LOW, B while it is HIGH. */
  MUX: { inputs: ['a', 'b', 'sel'], outputs: ['y'] },
  /** A full adder: S and the carry out of A + B + Cin. */
  FA: { inputs: ['a', 'b', 'cin'], outputs: ['s', 'cout'] },
  DFF: { inputs: ['d', 'clk'], outputs: ['q', 'nq'] },
  JKFF: { inputs: ['j', 'clk', 'k'], outputs: ['q', 'nq'] },
  TFF: { inputs: ['t', 'clk'], outputs: ['q', 'nq'] },
  /** A clocked SR flip-flop: S sets it and R clears it at the rising edge; both HIGH is not allowed. */
  SRFF: { inputs: ['s', 'clk', 'r'], outputs: ['q', 'nq'] },
  /** An SR latch (two NOR gates): S sets it, R clears it, at once; both HIGH is not allowed. */
  SRL: { inputs: ['s', 'r'], outputs: ['q', 'nq'] },
  /** A gated D latch: while EN is HIGH, Q follows D; while it is LOW, Q holds. */
  DL: { inputs: ['d', 'en'], outputs: ['q', 'nq'] },
  /** Four data inputs, and S1 S0 choosing which one Y is. */
  MUX4: { inputs: ['d0', 'd1', 'd2', 'd3', 's0', 's1'], outputs: ['y'] },
  /** Eight data inputs, and S2 S1 S0 choosing which one Y is. */
  MUX8: {
    inputs: ['d0', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 's0', 's1', 's2'],
    outputs: ['y'],
  },
  /** A demultiplexer: D goes to the output S1 S0 chooses; the others are LOW. */
  DMX4: { inputs: ['d', 's0', 's1'], outputs: ['y0', 'y1', 'y2', 'y3'] },
  /** A 4-to-2 encoder: the number of the input that is HIGH (one at a time). */
  ENC4: { inputs: ['d0', 'd1', 'd2', 'd3'], outputs: ['a0', 'a1'] },
  /** A priority encoder: the number of the highest input that is HIGH; V is HIGH if any is. */
  PENC: { inputs: ['d0', 'd1', 'd2', 'd3'], outputs: ['a0', 'a1', 'v'] },
  /** A 4-bit adder: S and the carry out of A + B + Cin. */
  ADD4: {
    inputs: ['a0', 'a1', 'a2', 'a3', 'b0', 'b1', 'b2', 'b3', 'cin'],
    outputs: ['s0', 's1', 's2', 's3', 'cout'],
  },
  /** A 4-bit subtractor: D is A − B − Bin, and Bout is HIGH when it had to borrow. */
  SUB4: {
    inputs: ['a0', 'a1', 'a2', 'a3', 'b0', 'b1', 'b2', 'b3', 'bin'],
    outputs: ['d0', 'd1', 'd2', 'd3', 'bout'],
  },
  /** A 4-bit comparator: whether A is less than, equal to or greater than B. */
  CMP4: {
    inputs: ['a0', 'a1', 'a2', 'a3', 'b0', 'b1', 'b2', 'b3'],
    outputs: ['lt', 'eq', 'gt'],
  },
  /** Shows its four inputs (D0 the smallest) as one hexadecimal digit. */
  HEX: { inputs: ['d0', 'd1', 'd2', 'd3'], outputs: [] },
  /** A seven-segment display: each segment, and the dot, lit while its input is HIGH. */
  SEG7: { inputs: [...SEGMENT_PINS, 'dp'], outputs: [] },
  /**
   * A BCD to seven-segment decoder: the segments of the digit D3 to D0 give,
   * as the CD4511 lights them; 10 to 15 light none.
   */
  BCD7: { inputs: ['d0', 'd1', 'd2', 'd3'], outputs: SEGMENT_PINS },
  /** A 2-to-4 decoder: the output whose number A1 A0 gives is HIGH, the others LOW. */
  DEC: { inputs: ['a0', 'a1'], outputs: ['y0', 'y1', 'y2', 'y3'] },
  /** A 4-bit counter: one more on each rising clock edge, 0 again with CLR HIGH; CO HIGH at 15. */
  CNT: { inputs: ['clk', 'clr'], outputs: ['q0', 'q1', 'q2', 'q3', 'co'] },
  /** A 4-bit register: takes D0 to D3 on each rising clock edge, and holds them. */
  REG: { inputs: ['d0', 'd1', 'd2', 'd3', 'clk'], outputs: ['q0', 'q1', 'q2', 'q3'] },
  /**
   * 16 words of 4 bits: Q shows the word at address A0 to A3 at once; with WE
   * HIGH, a rising clock edge writes D0 to D3 there.
   */
  RAM: {
    inputs: ['a0', 'a1', 'a2', 'a3', 'd0', 'd1', 'd2', 'd3', 'we', 'clk'],
    outputs: ['q0', 'q1', 'q2', 'q3'],
  },
  /** A block the student made: its ports (i1, i2, … and o1, o2, …) come from its pins. */
  SUB: { inputs: [], outputs: [] },
  /** A splitter: each bit of a bus on one side, as a pin of its own on the other, either way. */
  SPLIT: usualPorts('SPLIT'),
  /** Shows the level of a wire, or the value of a bus. */
  PROBE: usualPorts('PROBE'),
  /** A tunnel's sending end: what reaches it comes out of every receiving end of the same name. */
  TX: { inputs: ['a'], outputs: [] },
  /** A tunnel's receiving end. */
  RX: { inputs: [], outputs: ['q'] },
  /** A shift register: on each rising edge every bit moves up one, and Q0 takes D. */
  SHIFT: usualPorts('SHIFT'),
  /** 16 words, typed in by the student: Q is the word at address A3 to A0. */
  ROM: usualPorts('ROM'),
  /** A multiplier: P = A × B, twice as wide. */
  MUL: usualPorts('MUL'),
  /** A divider: Q and R from A ÷ B; DZ HIGH when B is 0. */
  DIV: usualPorts('DIV'),
  /** A shifter: A moved left (DIR LOW) or right (DIR HIGH) by S places, 0s coming in. */
  SHL: usualPorts('SHL'),
  /** A negator: Y = −A in two's complement. */
  NEG: usualPorts('NEG'),
  /** A bit counter: C is how many of D are HIGH. */
  BITC: usualPorts('BITC'),
  /** A controlled buffer: Y is A while EN is HIGH; with EN LOW it lets go of its line. */
  TRI: { inputs: ['a', 'en'], outputs: ['y'] },
  /** Pull resistors: they give a line HIGH (or LOW) while nothing else drives it. */
  PULLU: { inputs: [], outputs: ['q'] },
  PULLD: { inputs: [], outputs: ['q'] },
};

/** The most inputs, and the most outputs, a block may have; and how many blocks a sheet may hold. */
export const MAX_PINS = 8;
export const MAX_BLOCKS = 12;

/** How much of the grid each kind takes, wide by high: most take 3 × 3; blocks with many ports are taller. */
const SIZES: Partial<Record<SheetKind, { w: number; h: number }>> = {
  DEC: { w: 3, h: 4 },
  MUX4: { w: 3, h: 7 },
  MUX8: { w: 3, h: 12 },
  DMX4: { w: 3, h: 5 },
  ENC4: { w: 3, h: 5 },
  PENC: { w: 3, h: 5 },
  ADD4: { w: 4, h: 10 },
  SUB4: { w: 4, h: 10 },
  CMP4: { w: 4, h: 9 },
  SEG7: { w: 4, h: 9 },
  BCD7: { w: 3, h: 8 },
  CNT: { w: 3, h: 5 },
  REG: { w: 3, h: 5 },
  RAM: { w: 4, h: 9 },
};
/** What decides an element's size and pins, besides its kind. */
type Shape = Pick<SheetElement, 'kind'> & {
  pins?: number[];
  preset?: boolean;
  inputs?: number;
  bits?: number;
  addr?: number;
};
/** Kinds new in D-135 onwards, always as tall as their pins need. */
const SMALL: Partial<Record<SheetKind, { w: number; h: number }>> = {
  TX: { w: 3, h: 2 },
  RX: { w: 3, h: 2 },
  PULLU: { w: 3, h: 2 },
  PULLD: { w: 3, h: 2 },
};
const ALWAYS_SIZED: readonly SheetKind[] = [
  'SPLIT',
  'PROBE',
  'SHIFT',
  'ROM',
  'MUL',
  'DIV',
  'SHL',
  'NEG',
  'BITC',
];
const WIDE_BOX: readonly SheetKind[] = ['ADD4', 'SUB4', 'CMP4', 'MUL', 'DIV', 'RAM'];

export function sheetSize(element: Shape): {
  w: number;
  h: number;
} {
  if (SMALL[element.kind]) return SMALL[element.kind]!;
  // A width chosen (or a new kind) makes it as tall as its pins need; an older one keeps its size.
  if (
    SHEET_WIDTHS[element.kind] &&
    (ALWAYS_SIZED.includes(element.kind) ||
      element.bits !== undefined ||
      element.addr !== undefined)
  ) {
    const { inputs, outputs } = sheetPorts(element);
    const tall = Math.max(inputs.length, outputs.length) + 1;
    return {
      w: WIDE_BOX.includes(element.kind) ? 4 : SIZE,
      h: Math.max(element.kind === 'PROBE' && tall <= 2 ? 2 : SIZE, tall),
    };
  }
  if (element.kind === 'SUB') {
    const [ins = 1, outs = 1] = element.pins ?? [];
    return { w: SIZE, h: Math.max(SIZE, Math.max(ins, outs) + 1) };
  }
  // With PRE and CLR, a flip-flop grows so each input has a grid line of its own.
  if (element.preset && PRESET_KINDS.includes(element.kind))
    return { w: SIZE, h: SHEET_PORTS[element.kind].inputs.length + 3 };
  return SIZES[element.kind] ?? { w: SIZE, h: SIZE };
}

const PRESET_KINDS: readonly SheetKind[] = SHEET_PRESET_KINDS;

/** Most elements take a 3 × 3 block of the grid. */
const SIZE = 3;

const WIDE_GATES: readonly SheetKind[] = SHEET_WIDE_GATES;
const GATE_INPUTS = ['a', 'b', 'c', 'd'];

/** An element's ports: a gate has as many inputs as it was given. */
export function sheetPorts(element: Shape): {
  inputs: readonly string[];
  outputs: readonly string[];
} {
  if (element.kind === 'SUB') {
    const [ins = 0, outs = 0] = element.pins ?? [];
    return {
      inputs: Array.from({ length: ins }, (_, i) => `i${i + 1}`),
      outputs: Array.from({ length: outs }, (_, i) => `o${i + 1}`),
    };
  }
  const width = SHEET_WIDTHS[element.kind];
  if (width && (element.bits !== undefined || element.addr !== undefined))
    return sizedPorts(element.kind, element.bits ?? width.usual, element.addr ?? 4)!;
  const base = SHEET_PORTS[element.kind];
  // PRE at the top and CLR at the bottom, as a textbook draws them.
  if (element.preset && PRESET_KINDS.includes(element.kind))
    return { inputs: ['pre', ...base.inputs, 'clr'], outputs: base.outputs };
  if (WIDE_GATES.includes(element.kind) && element.inputs) {
    return { inputs: GATE_INPUTS.slice(0, element.inputs), outputs: base.outputs };
  }
  return base;
}

/** The gate delays the sheet offers, in milliseconds: none, or long enough to see. */
export const SHEET_DELAYS = [0, 10, 20, 50] as const;

/** Sets how long each gate takes to answer (0 for at once). */
export function setSheetDelay(sheet: LogicSheet, delayMs: number): SheetEdit {
  if (!(SHEET_DELAYS as readonly number[]).includes(delayMs))
    return { ok: false, error: 'missing' };
  const next: LogicSheet = { ...sheet };
  if (delayMs === 0) delete next.delayMs;
  else next.delayMs = delayMs as 10 | 20 | 50;
  return { ok: true, sheet: next };
}

/** How fast a clock may tick, in hertz. */
export const MAX_HZ = 50;

/** The longest name an element may be given. */
export const MAX_LABEL = 12;

/** How many elements and wires a sheet may hold (D-143). */
export const MAX_SHEET_ELEMENTS = 200;
export const MAX_SHEET_WIRES = 400;
/** The sheet's size in grid steps; a large sheet is twice as wide and twice as high. */
export const SHEET_WIDTH = 40;
export const SHEET_HEIGHT = 24;
export const LARGE_SHEET_WIDTH = 80;
export const LARGE_SHEET_HEIGHT = 48;
/** A sheet's size in grid steps. */
export const sheetBounds = (sheet: Pick<LogicSheet, 'large'>) =>
  sheet.large
    ? { w: LARGE_SHEET_WIDTH, h: LARGE_SHEET_HEIGHT }
    : { w: SHEET_WIDTH, h: SHEET_HEIGHT };
/** The most rows a list of test vectors may have. */
export const MAX_VECTOR_ROWS = 64;

const SheetId = Type.String({ pattern: '^[A-Z]+[0-9]{1,3}$' });
const BlockId = Type.String({ pattern: '^B[0-9]{1,3}$' });
const Label = Type.String({ minLength: 1, maxLength: MAX_LABEL, pattern: '^[^\\n\\r\\t]+$' });
/** A port, "G1.y"; a port's name may end in a number, as a hex digit's "d0" does. */
const Port = Type.String({ pattern: '^[A-Z]+[0-9]{1,3}\\.[a-z][a-z0-9]*$' });

export const SheetElementSchema = Type.Object({
  id: SheetId,
  kind: Type.Union([
    Type.Literal('input'),
    Type.Literal('button'),
    Type.Literal('const'),
    Type.Literal('output'),
    Type.Literal('clock'),
    Type.Literal('AND'),
    Type.Literal('OR'),
    Type.Literal('NOT'),
    Type.Literal('NAND'),
    Type.Literal('NOR'),
    Type.Literal('XOR'),
    Type.Literal('XNOR'),
    Type.Literal('BUF'),
    Type.Literal('MUX'),
    Type.Literal('FA'),
    Type.Literal('DFF'),
    Type.Literal('JKFF'),
    Type.Literal('TFF'),
    Type.Literal('SRFF'),
    Type.Literal('SRL'),
    Type.Literal('DL'),
    Type.Literal('MUX4'),
    Type.Literal('MUX8'),
    Type.Literal('DMX4'),
    Type.Literal('ENC4'),
    Type.Literal('PENC'),
    Type.Literal('ADD4'),
    Type.Literal('SUB4'),
    Type.Literal('CMP4'),
    Type.Literal('HEX'),
    Type.Literal('SEG7'),
    Type.Literal('BCD7'),
    Type.Literal('DEC'),
    Type.Literal('CNT'),
    Type.Literal('REG'),
    Type.Literal('RAM'),
    Type.Literal('SUB'),
    Type.Literal('SPLIT'),
    Type.Literal('PROBE'),
    Type.Literal('TX'),
    Type.Literal('RX'),
    Type.Literal('SHIFT'),
    Type.Literal('ROM'),
    Type.Literal('MUL'),
    Type.Literal('DIV'),
    Type.Literal('SHL'),
    Type.Literal('NEG'),
    Type.Literal('BITC'),
    Type.Literal('TRI'),
    Type.Literal('PULLU'),
    Type.Literal('PULLD'),
  ]),
  /** Where its top-left corner is, in grid steps (a large sheet's are up to 79 and 47). */
  x: Type.Integer({ minimum: 0, maximum: LARGE_SHEET_WIDTH - 1 }),
  y: Type.Integer({ minimum: 0, maximum: LARGE_SHEET_HEIGHT - 1 }),
  /** A block with a width: how many bits, when not its usual width. */
  bits: Type.Optional(Type.Integer({ minimum: 1, maximum: 8 })),
  /** A RAM: how many address bits, when not 4 (5 for 32 words, 6 for 64). */
  addr: Type.Optional(
    Type.Integer({ minimum: RAM_ADDRESS_BITS.min, maximum: RAM_ADDRESS_BITS.max }),
  ),
  /** A ROM: its 16 words, as the student typed them; a word not given is 0. */
  words: Type.Optional(
    Type.Array(Type.Integer({ minimum: 0, maximum: 255 }), { maxItems: ROM_WORDS }),
  ),
  /**
   * A switch: whether it is on (HIGH); a constant: whether it is 1. A push
   * button is never saved as held: the view presses it while it is held.
   */
  on: Type.Optional(Type.Boolean()),
  /** A gate: how many inputs it has, 2 (the default) to 4. */
  inputs: Type.Optional(Type.Integer({ minimum: 2, maximum: 4 })),
  /**
   * A flip-flop: true when it has PRE and CLR pins, which (HIGH) set or clear
   * it at once, whatever the clock does.
   */
  preset: Type.Optional(Type.Literal(true)),
  /**
   * A gate, a switch, a lamp or a clock: the way its output points, when not
   * to the right (east).
   */
  facing: Type.Optional(
    Type.Union([Type.Literal('south'), Type.Literal('west'), Type.Literal('north')]),
  ),
  /** A clock: how many times a second it ticks. */
  hz: Type.Optional(Type.Number({ minimum: 0.2, maximum: MAX_HZ })),
  /** A name the student gives it ("A", "Sum"), shown instead of its id. */
  label: Type.Optional(Label),
  /** A block: which of the sheet's blocks it is, and how many inputs and outputs that has. */
  block: Type.Optional(BlockId),
  pins: Type.Optional(
    Type.Tuple([
      Type.Integer({ minimum: 1, maximum: MAX_PINS }),
      Type.Integer({ minimum: 1, maximum: MAX_PINS }),
    ]),
  ),
});
export type SheetElement = Static<typeof SheetElementSchema>;

export const SheetWireSchema = Type.Object({
  id: Type.String({ pattern: '^N[0-9]{1,3}$' }),
  /** An output port, "G1.y". */
  from: Port,
  /** An input port, "G2.a". */
  to: Port,
  /** Set on each wire of a bus: the wires of one bus share it and are drawn as one. */
  bus: Type.Optional(Type.String({ pattern: '^K[0-9]{1,3}$' })),
  /** Where the wire's upright run is, in grid steps, when the student has moved it. */
  mid: Type.Optional(Type.Integer({ minimum: 0, maximum: LARGE_SHEET_WIDTH })),
});
export type SheetWire = Static<typeof SheetWireSchema>;

/**
 * A block the student made from part of a sheet: its elements and wires, kept
 * as they were. Its switches, in order, are the block's inputs, and its lamps
 * its outputs. It may use blocks made before it, never itself or later ones.
 */
export const SheetBlockSchema = Type.Object({
  id: BlockId,
  name: Label,
  elements: Type.Array(SheetElementSchema, { maxItems: MAX_SHEET_ELEMENTS }),
  wires: Type.Array(SheetWireSchema, { maxItems: MAX_SHEET_WIRES }),
  /** The ids of the switches that are its inputs, and the lamps that are its outputs. */
  inputs: Type.Array(SheetId, { minItems: 1, maxItems: MAX_PINS }),
  outputs: Type.Array(SheetId, { minItems: 1, maxItems: MAX_PINS }),
});
export type SheetBlock = Static<typeof SheetBlockSchema>;

export const LogicSheetSchema = Type.Object({
  version: Type.Literal(1),
  elements: Type.Array(SheetElementSchema, { maxItems: MAX_SHEET_ELEMENTS }),
  wires: Type.Array(SheetWireSchema, { maxItems: MAX_SHEET_WIRES }),
  /** Blocks made on this sheet, which can be placed on it like any element. */
  blocks: Type.Optional(Type.Array(SheetBlockSchema, { maxItems: MAX_BLOCKS })),
  /** How long each gate takes to answer, in milliseconds; none (at once) when absent. */
  delayMs: Type.Optional(Type.Union([Type.Literal(10), Type.Literal(20), Type.Literal(50)])),
  /** True for a large sheet, 80 × 48 grid steps instead of 40 × 24. */
  large: Type.Optional(Type.Literal(true)),
  /**
   * True when the sheet shows unknown levels (D-142): an input joined to
   * nothing is floating (Z), not LOW, and what it reaches is unknown (X).
   */
  strict: Type.Optional(Type.Literal(true)),
  /**
   * Test vectors (D-139): the switches and lamps they name, in order, and each
   * row's levels for them, as 0 and 1 (an output may be x, for "either").
   */
  vectors: Type.Optional(
    Type.Object({
      inputs: Type.Array(SheetId, { minItems: 1, maxItems: MAX_PINS }),
      outputs: Type.Array(SheetId, { minItems: 1, maxItems: MAX_PINS }),
      rows: Type.Array(Type.String({ pattern: '^[01x]{2,16}$' }), { maxItems: MAX_VECTOR_ROWS }),
    }),
  ),
});
export type LogicSheet = Static<typeof LogicSheetSchema>;

export function emptySheet(): LogicSheet {
  return { version: 1, elements: [], wires: [] };
}

/** True when the value is a sheet the lab can open: valid, with every wire between real ports. */
export function isLogicSheet(value: unknown): value is LogicSheet {
  if (!Value.Check(LogicSheetSchema, value)) return false;
  return sheetProblem(value) === null;
}

/** What is wrong with a sheet's wiring, or null. */
function sheetProblem(sheet: LogicSheet): string | null {
  const blocks = sheet.blocks ?? [];
  const blockIds = new Set<string>();
  for (const [index, block] of blocks.entries()) {
    if (blockIds.has(block.id)) return 'same-block';
    blockIds.add(block.id);
    // A block may use only blocks made before it.
    const inner = wiringProblem(block, blocks.slice(0, index));
    if (inner) return `block-${inner}`;
    const kindOf = (id: string) => block.elements.find((e) => e.id === id)?.kind;
    if (!block.inputs.every((id) => kindOf(id) === 'input')) return 'bad-pin';
    if (!block.outputs.every((id) => kindOf(id) === 'output')) return 'bad-pin';
  }
  return wiringProblem(sheet, blocks);
}

/** What is wrong with these elements and wires, using these blocks, or null. */
function wiringProblem(
  sheet: Pick<LogicSheet, 'elements' | 'wires'>,
  blocks: readonly SheetBlock[],
): string | null {
  const ids = new Set<string>();
  for (const element of sheet.elements) {
    if (ids.has(element.id)) return 'same-id';
    ids.add(element.id);
    if (element.kind === 'SUB') {
      const block = blocks.find((b) => b.id === element.block);
      if (!block) return 'no-block';
      const [ins, outs] = element.pins ?? [];
      if (ins !== block.inputs.length || outs !== block.outputs.length) return 'bad-pins';
    }
  }
  const fed = new Map<string, string>();
  for (const wire of sheet.wires) {
    if (portOf(sheet, wire.from)?.side !== 'output') return 'bad-from';
    if (portOf(sheet, wire.to)?.side !== 'input') return 'bad-to';
    // An input may take several wires only from outputs that share a line.
    const before = fed.get(wire.to);
    if (before && !(sharesLine(sheet, before) && sharesLine(sheet, wire.from)))
      return 'input-taken';
    fed.set(wire.to, wire.from);
  }
  return null;
}

const SHARED: readonly SheetKind[] = SHEET_SHARED_DRIVERS;
/** Whether an output may share a line with others: a controlled buffer's, or a pull resistor's. */
export function sharesLine(sheet: Pick<LogicSheet, 'elements'>, port: string): boolean {
  const kind = sheet.elements.find((e) => e.id === port.split('.')[0])?.kind;
  return kind !== undefined && SHARED.includes(kind);
}

/** The element and side of a port, or null when there is no such port. */
export function portOf(
  sheet: Pick<LogicSheet, 'elements'>,
  port: string,
): { element: SheetElement; side: 'input' | 'output' } | null {
  const [id, name] = port.split('.');
  const element = sheet.elements.find((e) => e.id === id);
  if (!element || !name) return null;
  const ports = sheetPorts(element);
  if (ports.inputs.includes(name)) return { element, side: 'input' };
  if (ports.outputs.includes(name)) return { element, side: 'output' };
  return null;
}

/** The letter an element's id starts with. */
const PREFIX: Record<SheetKind, string> = {
  input: 'IN',
  button: 'BTN',
  const: 'C',
  output: 'OUT',
  clock: 'CLK',
  AND: 'G',
  OR: 'G',
  NOT: 'G',
  NAND: 'G',
  NOR: 'G',
  XOR: 'G',
  XNOR: 'G',
  BUF: 'G',
  MUX: 'MX',
  FA: 'FA',
  DFF: 'FF',
  JKFF: 'FF',
  TFF: 'FF',
  SRFF: 'FF',
  SRL: 'L',
  DL: 'L',
  MUX4: 'MX',
  MUX8: 'MX',
  DMX4: 'DMX',
  ENC4: 'ENC',
  PENC: 'ENC',
  ADD4: 'ADD',
  SUB4: 'SB',
  CMP4: 'CMP',
  HEX: 'HEX',
  SEG7: 'SEG',
  BCD7: 'BCD',
  DEC: 'DEC',
  CNT: 'CNT',
  REG: 'REG',
  RAM: 'RAM',
  SUB: 'U',
  SPLIT: 'SP',
  PROBE: 'P',
  TX: 'TX',
  RX: 'RX',
  SHIFT: 'SR',
  ROM: 'ROM',
  MUL: 'MUL',
  DIV: 'DIV',
  SHL: 'SH',
  NEG: 'NEG',
  BITC: 'BC',
  TRI: 'T',
  PULLU: 'PU',
  PULLD: 'PD',
};

export type SheetEdit =
  { ok: true; sheet: LogicSheet; id?: string; ids?: string[] } | { ok: false; error: SheetError };
export type SheetError =
  | 'full'
  | 'taken'
  | 'not-output'
  | 'not-input'
  | 'input-taken'
  | 'missing'
  | 'no-pins'
  | 'in-use'
  | 'not-bus'
  /** A ROM's words, as typed, are not hex numbers of one or two digits. */
  | 'rom';

function nextId(sheet: LogicSheet, prefix: string): string {
  const used = new Set(sheet.elements.map((e) => e.id));
  for (let n = 1; ; n++) if (!used.has(`${prefix}${n}`)) return `${prefix}${n}`;
}

type Placed = Pick<SheetElement, 'kind' | 'x' | 'y' | 'pins' | 'preset' | 'bits' | 'addr'>;
/** True when two elements' blocks of the grid share any square. */
const overlaps = (a: Placed, b: Placed) => {
  const [sa, sb] = [sheetSize(a), sheetSize(b)];
  return a.x < b.x + sb.w && b.x < a.x + sa.w && a.y < b.y + sb.h && b.y < a.y + sa.h;
};
/** The nearest place to (x, y) where the element lies wholly on the sheet. */
const onSheet = (
  sheet: Pick<LogicSheet, 'large'>,
  element: Pick<SheetElement, 'kind' | 'pins' | 'preset' | 'bits' | 'addr'>,
  x: number,
  y: number,
) => {
  const { w, h } = sheetSize(element);
  const bounds = sheetBounds(sheet);
  return {
    x: Math.max(0, Math.min(bounds.w - w, Math.round(x))),
    y: Math.max(0, Math.min(bounds.h - h, Math.round(y))),
  };
};

/** Puts a new element with its top-left corner at (x, y). */
export function addSheetElement(
  sheet: LogicSheet,
  kind: SheetKind,
  x: number,
  y: number,
  /** For a block: which of the sheet's blocks. */
  blockId?: string,
): SheetEdit {
  if (sheet.elements.length >= MAX_SHEET_ELEMENTS) return { ok: false, error: 'full' };
  const block = kind === 'SUB' ? sheet.blocks?.find((b) => b.id === blockId) : undefined;
  if (kind === 'SUB' && !block) return { ok: false, error: 'missing' };
  const extra = block
    ? { block: block.id, pins: [block.inputs.length, block.outputs.length] as [number, number] }
    : {};
  const at = onSheet(sheet, { kind, pins: extra.pins }, x, y);
  if (sheet.elements.some((e) => overlaps(e, { kind, ...at, ...extra })))
    return { ok: false, error: 'taken' };
  const id = nextId(sheet, PREFIX[kind]);
  const element: SheetElement = {
    id,
    kind,
    ...at,
    ...extra,
    ...(kind === 'input' ? { on: false } : {}),
    // A constant starts as 1, as one is most often wanted.
    ...(kind === 'const' ? { on: true } : {}),
    ...(kind === 'clock' ? { hz: 1 } : {}),
    ...(kind === 'TX' || kind === 'RX' ? { label: tunnelName(sheet, kind) } : {}),
  };
  return { ok: true, id, sheet: { ...sheet, elements: [...sheet.elements, element] } };
}

/**
 * A new tunnel's name: a sending end takes the first letter no other sending
 * end has; a receiving end, the name of the last sending end placed, ready to
 * receive from it.
 */
function tunnelName(sheet: LogicSheet, kind: 'TX' | 'RX'): string {
  const sending = sheet.elements.filter((e) => e.kind === 'TX').map(sheetName);
  if (kind === 'RX') return sending.at(-1) ?? 'A';
  return [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find((letter) => !sending.includes(letter)) ?? 'T';
}

/** Moves an element, keeping it on the sheet and off the others. */
export function moveSheetElement(sheet: LogicSheet, id: string, x: number, y: number): SheetEdit {
  const element = sheet.elements.find((e) => e.id === id);
  if (!element) return { ok: false, error: 'missing' };
  const at = onSheet(sheet, element, x, y);
  if (sheet.elements.some((e) => e.id !== id && overlaps(e, { ...element, ...at })))
    return { ok: false, error: 'taken' };
  return {
    ok: true,
    id,
    sheet: { ...sheet, elements: sheet.elements.map((e) => (e.id === id ? { ...e, ...at } : e)) },
  };
}

/** What an element is called on the sheet: the name it was given, or its id. */
export const sheetName = (element: Pick<SheetElement, 'id' | 'label'>) =>
  element.label ?? element.id;

/** Elements that may be turned to face another way: their pins go round with them. */
export const SHEET_TURNING_KINDS = [
  'input',
  'button',
  'const',
  'output',
  'clock',
  ...SHEET_GATES,
] as const;
const TURNING_KINDS: readonly SheetKind[] = SHEET_TURNING_KINDS;
export type SheetFacing = 'east' | 'south' | 'west' | 'north';
/** The way an element faces next, turned a quarter clockwise. */
export const nextFacing = (facing: SheetFacing = 'east'): SheetFacing =>
  (({ east: 'south', south: 'west', west: 'north', north: 'east' }) as const)[facing];

/**
 * Changes a switch's position or a constant's value, a clock's speed, a gate's inputs, the name
 * shown (an empty name takes it away), whether a flip-flop has PRE and CLR, or the way it faces.
 */
export function setSheetElement(
  sheet: LogicSheet,
  id: string,
  change: {
    on?: boolean;
    hz?: number;
    inputs?: number;
    label?: string;
    preset?: boolean;
    facing?: SheetFacing;
    /** A block with a width: how many bits. */
    bits?: number;
    /** A RAM: how many address bits. */
    addr?: number;
    /** A ROM: its words. */
    words?: number[];
  },
): SheetEdit {
  const element = sheet.elements.find((e) => e.id === id);
  if (!element) return { ok: false, error: 'missing' };
  const next = { ...element };
  if (change.label !== undefined) {
    const label = change.label.replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL).trim();
    if (label) next.label = label;
    else delete next.label;
  }
  if (change.on !== undefined && (element.kind === 'input' || element.kind === 'const'))
    next.on = change.on;
  if (change.hz !== undefined && element.kind === 'clock')
    next.hz = Math.max(0.2, Math.min(MAX_HZ, change.hz));
  if (change.facing !== undefined && TURNING_KINDS.includes(element.kind)) {
    if (change.facing === 'east') delete next.facing;
    else next.facing = change.facing;
  }
  let wires = sheet.wires;
  const width = SHEET_WIDTHS[element.kind];
  if (change.words !== undefined && element.kind === 'ROM') {
    const top = (1 << (element.bits ?? width!.usual)) - 1;
    const words = change.words
      .slice(0, ROM_WORDS)
      .map((w) => Math.max(0, Math.min(top, Math.round(w) || 0)));
    while (words.length > 0 && words.at(-1) === 0) words.pop();
    if (words.length > 0) next.words = words;
    else delete next.words;
  }
  if (
    (change.bits !== undefined && width) ||
    (change.addr !== undefined && element.kind === 'RAM')
  ) {
    if (change.bits !== undefined && width) {
      const bits = Math.max(width.min, Math.min(width.max, Math.round(change.bits)));
      if (bits === width.usual) delete next.bits;
      else next.bits = bits;
      // A ROM's words are cut to the new width.
      if (next.words) next.words = next.words.map((w) => w & ((1 << bits) - 1));
    }
    if (change.addr !== undefined) {
      const addr = Math.max(
        RAM_ADDRESS_BITS.min,
        Math.min(RAM_ADDRESS_BITS.max, Math.round(change.addr)),
      );
      if (addr === 4) delete next.addr;
      else next.addr = addr;
    }
    // Wires to pins it no longer has go; it must still fit where it is.
    const ports = sheetPorts(next);
    const kept = new Set([...ports.inputs, ...ports.outputs].map((port) => `${id}.${port}`));
    const mine = (port: string) => port.startsWith(`${id}.`);
    wires = wires.filter(
      (w) => (!mine(w.to) || kept.has(w.to)) && (!mine(w.from) || kept.has(w.from)),
    );
    // A bus with a wire gone is no bus: its other wires go too.
    const broken = new Set(
      sheet.wires.filter((w) => w.bus && !wires.includes(w)).map((w) => w.bus!),
    );
    wires = wires.filter((w) => !w.bus || !broken.has(w.bus));
    const others = sheet.elements.filter((e) => e.id !== id);
    if (!inside(sheet, next) || others.some((e) => overlaps(e, next)))
      return { ok: false, error: 'taken' };
  }
  if (change.preset !== undefined && PRESET_KINDS.includes(element.kind)) {
    if (change.preset) next.preset = true;
    else {
      delete next.preset;
      wires = wires.filter((w) => w.to !== `${id}.pre` && w.to !== `${id}.clr`);
    }
    // Grown taller, it must still fit where it is.
    const others = sheet.elements.filter((e) => e.id !== id);
    if (!inside(sheet, next) || others.some((e) => overlaps(e, next)))
      return { ok: false, error: 'taken' };
  }
  if (change.inputs !== undefined && WIDE_GATES.includes(element.kind)) {
    next.inputs = Math.max(2, Math.min(4, Math.round(change.inputs)));
    // Wires to inputs the gate no longer has go with them.
    const kept = new Set(sheetPorts(next).inputs.map((port) => `${id}.${port}`));
    wires = wires.filter((w) => !w.to.startsWith(`${id}.`) || kept.has(w.to));
  }
  return {
    ok: true,
    id,
    sheet: { ...sheet, elements: sheet.elements.map((e) => (e.id === id ? next : e)), wires },
  };
}

/** Takes away an element and every wire to or from it, a wire by its id, or a whole bus by its id. */
export function removeFromSheet(sheet: LogicSheet, id: string): SheetEdit {
  if (sheet.wires.some((w) => w.id === id || w.bus === id)) {
    return {
      ok: true,
      sheet: { ...sheet, wires: sheet.wires.filter((w) => w.id !== id && w.bus !== id) },
    };
  }
  if (!sheet.elements.some((e) => e.id === id)) return { ok: false, error: 'missing' };
  const owner = (port: string) => port.split('.')[0];
  return {
    ok: true,
    sheet: {
      ...sheet,
      elements: sheet.elements.filter((e) => e.id !== id),
      wires: sheet.wires.filter((w) => owner(w.from) !== id && owner(w.to) !== id),
    },
  };
}

/**
 * Joins two ports by a wire, from an output to an input (either may be given
 * first). An input takes only one wire; an output may feed any number, its own
 * element's inputs among them (a flip-flop's Q̄ back to its D).
 */
export function connectSheet(sheet: LogicSheet, a: string, b: string): SheetEdit {
  const first = portOf(sheet, a);
  const second = portOf(sheet, b);
  if (!first || !second) return { ok: false, error: 'missing' };
  const [from, to] = first.side === 'output' ? [a, b] : [b, a];
  if (portOf(sheet, from)!.side !== 'output') return { ok: false, error: 'not-output' };
  if (portOf(sheet, to)!.side !== 'input') return { ok: false, error: 'not-input' };
  // An input takes one wire, or several from outputs that share a line (controlled buffers, pulls).
  const feeding = sheet.wires.filter((w) => w.to === to);
  if (
    feeding.length > 0 &&
    !(sharesLine(sheet, from) && feeding.every((w) => sharesLine(sheet, w.from)))
  )
    return { ok: false, error: 'input-taken' };
  if (feeding.some((w) => w.from === from)) return { ok: false, error: 'input-taken' };
  if (sheet.wires.length >= MAX_SHEET_WIRES) return { ok: false, error: 'full' };
  const used = new Set(sheet.wires.map((w) => w.id));
  let n = 1;
  while (used.has(`N${n}`)) n++;
  return { ok: true, sheet: { ...sheet, wires: [...sheet.wires, { id: `N${n}`, from, to }] } };
}

/** What a gate on the sheet gives for its inputs. */
export function sheetGateOutput(kind: (typeof SHEET_GATES)[number], inputs: readonly boolean[]) {
  // XNOR is HIGH when an even number of inputs are; the breadboard has no XNOR chip.
  if (kind === 'XNOR') return !gateOutput('XOR', inputs);
  if (kind === 'BUF') return inputs[0] === true;
  return gateOutput(kind as GateKind, inputs);
}

/** Elements copied from a sheet, with the wires between them. */
export interface SheetClip {
  elements: SheetElement[];
  wires: SheetWire[];
  /** The blocks the copied elements are made with, and those they are made with, in order. */
  blocks?: SheetBlock[];
}

/** The elements with these ids, and the wires that join them to each other. */
export function copyFromSheet(sheet: LogicSheet, ids: readonly string[]): SheetClip {
  const chosen = new Set(ids);
  const owner = (port: string) => port.split('.')[0]!;
  const elements = sheet.elements.filter((e) => chosen.has(e.id));
  // Every block these use, directly or inside another block.
  const all = sheet.blocks ?? [];
  const needed = new Set<string>();
  const need = (list: readonly SheetElement[]) => {
    for (const e of list) {
      if (e.kind !== 'SUB' || !e.block || needed.has(e.block)) continue;
      needed.add(e.block);
      need(all.find((b) => b.id === e.block)?.elements ?? []);
    }
  };
  need(elements);
  return {
    elements,
    wires: sheet.wires.filter((w) => chosen.has(owner(w.from)) && chosen.has(owner(w.to))),
    ...(needed.size > 0 ? { blocks: all.filter((b) => needed.has(b.id)) } : {}),
  };
}

/**
 * Brings copied blocks into a sheet: one the sheet already has, the same in
 * every way, is used as it is; any other is added under a new id. Returns the
 * sheet and how the ids changed, or null when there is no room.
 */
function bringBlocks(
  sheet: LogicSheet,
  blocks: readonly SheetBlock[],
): { sheet: LogicSheet; ids: Map<string, string> } | null {
  const ids = new Map<string, string>();
  let have = [...(sheet.blocks ?? [])];
  const retarget = (elements: readonly SheetElement[]) =>
    elements.map((e) =>
      e.kind === 'SUB' && e.block && ids.has(e.block) ? { ...e, block: ids.get(e.block)! } : e,
    );
  const sameAs = (a: SheetBlock, b: SheetBlock) =>
    JSON.stringify({ ...a, id: '' }) === JSON.stringify({ ...b, id: '' });
  for (const block of blocks) {
    const moved = { ...block, elements: retarget(block.elements) };
    const match = have.find((b) => sameAs(b, moved));
    if (match) {
      ids.set(block.id, match.id);
      continue;
    }
    if (have.length >= MAX_BLOCKS) return null;
    const used = new Set(have.map((b) => b.id));
    let n = 1;
    while (used.has(`B${n}`)) n++;
    ids.set(block.id, `B${n}`);
    have = [...have, { ...moved, id: `B${n}` }];
  }
  return { sheet: have.length > 0 ? { ...sheet, blocks: have } : sheet, ids };
}

function inside(sheet: Pick<LogicSheet, 'large'>, e: Placed): boolean {
  const { w, h } = sheetSize(e);
  const bounds = sheetBounds(sheet);
  return e.x >= 0 && e.y >= 0 && e.x + w <= bounds.w && e.y + h <= bounds.h;
}

/**
 * Puts a copy of copied elements on the sheet, with new ids and the wires
 * between them, moved by (dx, dy). If that place is taken it tries further
 * along, step by step down and to the right. Returns the new elements' ids.
 */
export function pasteIntoSheet(sheet: LogicSheet, clip: SheetClip, dx = 2, dy = 2): SheetEdit {
  if (clip.elements.length === 0) return { ok: false, error: 'missing' };
  const brought = bringBlocks(sheet, clip.blocks ?? []);
  if (!brought) return { ok: false, error: 'full' };
  const blockIds = brought.ids;
  sheet = brought.sheet;
  clip = {
    ...clip,
    elements: clip.elements.map((e) =>
      e.kind === 'SUB' && e.block && blockIds.has(e.block)
        ? { ...e, block: blockIds.get(e.block)! }
        : e,
    ),
  };
  if (sheet.elements.length + clip.elements.length > MAX_SHEET_ELEMENTS)
    return { ok: false, error: 'full' };
  if (sheet.wires.length + clip.wires.length > MAX_SHEET_WIRES) return { ok: false, error: 'full' };
  for (let attempt = 0; attempt < 12; attempt++) {
    const ox = dx + attempt;
    const oy = dy + attempt;
    const placed = clip.elements.map((e) => ({ ...e, x: e.x + ox, y: e.y + oy }));
    if (!placed.every((e) => inside(sheet, e))) continue;
    if (placed.some((p) => sheet.elements.some((e) => overlaps(e, p)))) continue;
    // New ids, kind by kind, after those already on the sheet.
    let working: LogicSheet = sheet;
    const rename = new Map<string, string>();
    for (const element of placed) {
      const id = nextId(working, PREFIX[element.kind]);
      rename.set(element.id, id);
      working = { ...working, elements: [...working.elements, { ...element, id }] };
    }
    const used = new Set(working.wires.map((w) => w.id));
    // The pasted buses get numbers of their own.
    const takenBuses = new Set(working.wires.flatMap((w) => (w.bus ? [w.bus] : [])));
    const busIds = new Map<string, string>();
    let k = 1;
    for (const bus of new Set(clip.wires.flatMap((w) => (w.bus ? [w.bus] : [])))) {
      while (takenBuses.has(`K${k}`)) k++;
      takenBuses.add(`K${k}`);
      busIds.set(bus, `K${k}`);
    }
    let n = 1;
    const wires = clip.wires.map((wire) => {
      while (used.has(`N${n}`)) n++;
      used.add(`N${n}`);
      const port = (p: string) => {
        const [id, name] = p.split('.');
        return `${rename.get(id!)}.${name}`;
      };
      return {
        id: `N${n}`,
        from: port(wire.from),
        to: port(wire.to),
        ...(wire.bus ? { bus: busIds.get(wire.bus)! } : {}),
      };
    });
    return {
      ok: true,
      ids: [...rename.values()],
      sheet: { ...working, wires: [...working.wires, ...wires] },
    };
  }
  return { ok: false, error: 'taken' };
}

/** Takes away these elements, and every wire to or from them. */
export function removeManyFromSheet(sheet: LogicSheet, ids: readonly string[]): SheetEdit {
  const gone = new Set(ids);
  if (!sheet.elements.some((e) => gone.has(e.id))) return { ok: false, error: 'missing' };
  const owner = (port: string) => port.split('.')[0]!;
  return {
    ok: true,
    sheet: {
      ...sheet,
      elements: sheet.elements.filter((e) => !gone.has(e.id)),
      wires: sheet.wires.filter((w) => !gone.has(owner(w.from)) && !gone.has(owner(w.to))),
    },
  };
}

/** Moves these elements together by (dx, dy), if all of them still fit. */
export function moveSheetElements(
  sheet: LogicSheet,
  ids: readonly string[],
  dx: number,
  dy: number,
): SheetEdit {
  const moving = new Set(ids);
  const moved = sheet.elements
    .filter((e) => moving.has(e.id))
    .map((e) => ({ ...e, x: e.x + Math.round(dx), y: e.y + Math.round(dy) }));
  if (moved.length === 0) return { ok: false, error: 'missing' };
  if (!moved.every((e) => inside(sheet, e))) return { ok: false, error: 'taken' };
  const staying = sheet.elements.filter((e) => !moving.has(e.id));
  if (moved.some((m) => staying.some((e) => overlaps(e, m)))) return { ok: false, error: 'taken' };
  const byId = new Map(moved.map((e) => [e.id, e]));
  return {
    ok: true,
    sheet: { ...sheet, elements: sheet.elements.map((e) => byId.get(e.id) ?? e) },
  };
}

/**
 * Makes a block from these elements: its switches (top to bottom) become its
 * inputs and its lamps its outputs, under their names; the elements and the
 * wires between them are kept inside it. The sheet's own elements stay as they
 * are, so the circuit can still be tried there. Returns the new block's id.
 */
export function makeBlock(sheet: LogicSheet, ids: readonly string[], name: string): SheetEdit {
  const blocks = sheet.blocks ?? [];
  if (blocks.length >= MAX_BLOCKS) return { ok: false, error: 'full' };
  const clip = copyFromSheet(sheet, ids);
  const order = (a: SheetElement, b: SheetElement) => a.y - b.y || a.x - b.x;
  const inputs = clip.elements.filter((e) => e.kind === 'input').sort(order);
  const outputs = clip.elements.filter((e) => e.kind === 'output').sort(order);
  if (inputs.length === 0 || outputs.length === 0) return { ok: false, error: 'no-pins' };
  if (inputs.length > MAX_PINS || outputs.length > MAX_PINS) return { ok: false, error: 'full' };
  const used = new Set(blocks.map((b) => b.id));
  let n = 1;
  while (used.has(`B${n}`)) n++;
  const id = `B${n}`;
  const label = name.replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL).trim() || id;
  const block: SheetBlock = {
    id,
    name: label,
    // Switches inside a block are driven from outside; their own position does not matter.
    elements: clip.elements.map((e) => (e.kind === 'input' ? { ...e, on: false } : e)),
    wires: clip.wires,
    inputs: inputs.map((e) => e.id),
    outputs: outputs.map((e) => e.id),
  };
  return { ok: true, id, sheet: { ...sheet, blocks: [...blocks, block] } };
}

/** Forgets a block, if nothing on the sheet or in a later block is made with it. */
export function removeBlock(sheet: LogicSheet, blockId: string): SheetEdit {
  const blocks = sheet.blocks ?? [];
  if (!blocks.some((b) => b.id === blockId)) return { ok: false, error: 'missing' };
  const uses = (elements: readonly SheetElement[]) =>
    elements.some((e) => e.kind === 'SUB' && e.block === blockId);
  if (uses(sheet.elements) || blocks.some((b) => uses(b.elements)))
    return { ok: false, error: 'in-use' };
  const rest = blocks.filter((b) => b.id !== blockId);
  const without: LogicSheet = { ...sheet };
  delete without.blocks;
  return { ok: true, sheet: rest.length > 0 ? { ...without, blocks: rest } : without };
}

/** The names of a block's inputs and outputs, in port order. */
export function blockPinNames(block: SheetBlock): { inputs: string[]; outputs: string[] } {
  const nameOf = (id: string) => {
    const element = block.elements.find((e) => e.id === id);
    return element ? sheetName(element) : id;
  };
  return { inputs: block.inputs.map(nameOf), outputs: block.outputs.map(nameOf) };
}

/** A group of an element's pins that a bus can join, D0 to D3 say, the smallest bit first. */
export interface SheetPinGroup {
  /** "CNT1.q" */
  name: string;
  ports: string[];
  side: 'input' | 'output';
}

/**
 * Which pins of each kind form groups: those named by a letter and a number
 * ("d0" to "d3"), or, for a display's segments, the pins listed.
 */
const GROUPS: Partial<
  Record<SheetKind, { letter: string; side: 'input' | 'output'; pins?: readonly string[] }[]>
> = {
  CNT: [{ letter: 'q', side: 'output' }],
  REG: [
    { letter: 'd', side: 'input' },
    { letter: 'q', side: 'output' },
  ],
  RAM: [
    { letter: 'a', side: 'input' },
    { letter: 'd', side: 'input' },
    { letter: 'q', side: 'output' },
  ],
  HEX: [{ letter: 'd', side: 'input' }],
  // The segments a to g, the dot left out: a decoder's seven outputs join them in one bus.
  SEG7: [{ letter: 's', side: 'input', pins: SEGMENT_PINS }],
  BCD7: [
    { letter: 'd', side: 'input' },
    { letter: 's', side: 'output', pins: SEGMENT_PINS },
  ],
  DEC: [
    { letter: 'a', side: 'input' },
    { letter: 'y', side: 'output' },
  ],
  MUX4: [
    { letter: 'd', side: 'input' },
    { letter: 's', side: 'input' },
  ],
  MUX8: [
    { letter: 'd', side: 'input' },
    { letter: 's', side: 'input' },
  ],
  DMX4: [
    { letter: 's', side: 'input' },
    { letter: 'y', side: 'output' },
  ],
  ENC4: [
    { letter: 'd', side: 'input' },
    { letter: 'a', side: 'output' },
  ],
  PENC: [
    { letter: 'd', side: 'input' },
    { letter: 'a', side: 'output' },
  ],
  ADD4: [
    { letter: 'a', side: 'input' },
    { letter: 'b', side: 'input' },
    { letter: 's', side: 'output' },
  ],
  SUB4: [
    { letter: 'a', side: 'input' },
    { letter: 'b', side: 'input' },
    { letter: 'd', side: 'output' },
  ],
  CMP4: [
    { letter: 'a', side: 'input' },
    { letter: 'b', side: 'input' },
  ],
  SPLIT: [
    { letter: 'd', side: 'input' },
    { letter: 'q', side: 'output' },
  ],
  PROBE: [{ letter: 'd', side: 'input' }],
  SHIFT: [{ letter: 'q', side: 'output' }],
  ROM: [
    { letter: 'a', side: 'input' },
    { letter: 'q', side: 'output' },
  ],
  MUL: [
    { letter: 'a', side: 'input' },
    { letter: 'b', side: 'input' },
    { letter: 'p', side: 'output' },
  ],
  DIV: [
    { letter: 'a', side: 'input' },
    { letter: 'b', side: 'input' },
    { letter: 'q', side: 'output' },
    { letter: 'r', side: 'output' },
  ],
  SHL: [
    { letter: 'a', side: 'input' },
    { letter: 's', side: 'input' },
    { letter: 'y', side: 'output' },
  ],
  NEG: [
    { letter: 'a', side: 'input' },
    { letter: 'y', side: 'output' },
  ],
  BITC: [
    { letter: 'd', side: 'input' },
    { letter: 'c', side: 'output' },
  ],
};

/** The element's pin groups that a bus can join. */
export function sheetPinGroups(element: SheetElement): SheetPinGroup[] {
  const ports = sheetPorts(element);
  // A block's inputs, in order, are one group, and its outputs another, when there are two or more.
  if (element.kind === 'SUB') {
    const group = (letter: 'i' | 'o', list: readonly string[], side: 'input' | 'output') =>
      list.length >= 2
        ? [{ name: `${element.id}.${letter}`, ports: list.map((p) => `${element.id}.${p}`), side }]
        : [];
    return [...group('i', ports.inputs, 'input'), ...group('o', ports.outputs, 'output')];
  }
  return (GROUPS[element.kind] ?? [])
    .flatMap(({ letter, side, pins }) => ({
      name: `${element.id}.${letter}`,
      ports: (side === 'input' ? ports.inputs : ports.outputs)
        .filter((port) => (pins ? pins.includes(port) : new RegExp(`^${letter}[0-9]$`).test(port)))
        .map((port) => `${element.id}.${port}`),
      side,
    }))
    .filter((group) => group.ports.length >= 2);
}

/** The group with this name ("CNT1.q"), or null. */
export function pinGroupOf(
  sheet: Pick<LogicSheet, 'elements'>,
  name: string,
): SheetPinGroup | null {
  const [id] = name.split('.');
  const element = sheet.elements.find((e) => e.id === id);
  return (element && sheetPinGroups(element).find((g) => g.name === name)) ?? null;
}

/**
 * Joins two pin groups of the same width with a bus: one wire for each bit,
 * the smallest to the smallest, from the outputs to the inputs (either group
 * may be given first). None of the inputs may have a wire already.
 */
export function connectBus(sheet: LogicSheet, a: string, b: string): SheetEdit {
  const first = pinGroupOf(sheet, a);
  const second = pinGroupOf(sheet, b);
  if (!first || !second) return { ok: false, error: 'missing' };
  if (first.side === second.side || first.ports.length !== second.ports.length)
    return { ok: false, error: 'not-bus' };
  const [from, to] = first.side === 'output' ? [first, second] : [second, first];
  if (to.ports.some((port) => sheet.wires.some((w) => w.to === port)))
    return { ok: false, error: 'input-taken' };
  if (sheet.wires.length + from.ports.length > MAX_SHEET_WIRES) return { ok: false, error: 'full' };
  const buses = new Set(sheet.wires.flatMap((w) => (w.bus ? [w.bus] : [])));
  let k = 1;
  while (buses.has(`K${k}`)) k++;
  const used = new Set(sheet.wires.map((w) => w.id));
  let n = 1;
  const wires = from.ports.map((port, bit) => {
    while (used.has(`N${n}`)) n++;
    used.add(`N${n}`);
    return { id: `N${n}`, from: port, to: to.ports[bit]!, bus: `K${k}` };
  });
  return { ok: true, id: `K${k}`, sheet: { ...sheet, wires: [...sheet.wires, ...wires] } };
}

/**
 * A block's inside as a sheet of its own, to look at or change, with the blocks
 * it may use (those made before it). Null when there is no such block.
 */
export function blockAsSheet(sheet: LogicSheet, blockId: string): LogicSheet | null {
  const blocks = sheet.blocks ?? [];
  const index = blocks.findIndex((b) => b.id === blockId);
  if (index < 0) return null;
  const block = blocks[index]!;
  const earlier = blocks.slice(0, index);
  return {
    version: 1,
    elements: block.elements,
    wires: block.wires,
    ...(earlier.length > 0 ? { blocks: earlier } : {}),
    // A block made on a large sheet opens as large as it was made.
    ...(sheet.large ? { large: true as const } : {}),
  };
}

/**
 * Puts a changed inside back into a block. Its switches and lamps (top to
 * bottom) are its pins again; every copy of the block, on the sheet and inside
 * later blocks, takes the new number of pins, and wires to pins that are gone go.
 */
export function updateBlock(
  sheet: LogicSheet,
  blockId: string,
  inner: Pick<LogicSheet, 'elements' | 'wires'>,
): SheetEdit {
  const blocks = sheet.blocks ?? [];
  const index = blocks.findIndex((b) => b.id === blockId);
  if (index < 0) return { ok: false, error: 'missing' };
  const order = (a: SheetElement, b: SheetElement) => a.y - b.y || a.x - b.x;
  const inputs = inner.elements.filter((e) => e.kind === 'input').sort(order);
  const outputs = inner.elements.filter((e) => e.kind === 'output').sort(order);
  if (inputs.length === 0 || outputs.length === 0) return { ok: false, error: 'no-pins' };
  if (inputs.length > MAX_PINS || outputs.length > MAX_PINS) return { ok: false, error: 'full' };
  const pins: [number, number] = [inputs.length, outputs.length];
  // Every copy takes the new pins; wires to pins it no longer has go.
  const refit = (part: Pick<LogicSheet, 'elements' | 'wires'>) => {
    const copies = new Set(
      part.elements.filter((e) => e.kind === 'SUB' && e.block === blockId).map((e) => e.id),
    );
    if (copies.size === 0) return part;
    const kept = (port: string) => {
      const [id, name] = port.split('.');
      if (!copies.has(id!)) return true;
      const n = Number(name!.slice(1));
      return name!.startsWith('i') ? n <= pins[0] : n <= pins[1];
    };
    return {
      elements: part.elements.map((e) => (copies.has(e.id) ? { ...e, pins } : e)),
      wires: part.wires.filter((w) => kept(w.from) && kept(w.to)),
    };
  };
  const block: SheetBlock = {
    ...blocks[index]!,
    elements: inner.elements,
    wires: inner.wires,
    inputs: inputs.map((e) => e.id),
    outputs: outputs.map((e) => e.id),
  };
  const nextBlocks = blocks.map((b, i) =>
    i === index ? block : i > index ? { ...b, ...refit(b) } : b,
  );
  return { ok: true, id: blockId, sheet: { ...sheet, ...refit(sheet), blocks: nextBlocks } };
}

/**
 * The digit a seven-segment display shows, from the segments lit ("abcdefg"
 * in any order), or null when they make no digit. Both ways of drawing 6, 7
 * and 9 are read, with or without the extra bar.
 */
export function sevenSegmentDigit(lit: string): number | null {
  const key = [...lit].sort().join('');
  return SEGMENT_DIGITS.get(key) ?? null;
}
const SEGMENT_DIGITS = new Map<string, number>(
  (
    [
      ['abcdef', 0],
      ['bc', 1],
      ['abdeg', 2],
      ['abcdg', 3],
      ['bcfg', 4],
      ['acdfg', 5],
      ['cdefg', 6],
      ['acdefg', 6],
      ['abc', 7],
      ['abcf', 7],
      ['abcdefg', 8],
      ['abcfg', 9],
      ['abcdfg', 9],
    ] as const
  ).map(([segments, digit]) => [segments, digit]),
);

/** Makes the sheet large (80 × 48) or normal (40 × 24); it cannot shrink past what is on it. */
export function setSheetLarge(sheet: LogicSheet, large: boolean): SheetEdit {
  const next: LogicSheet = { ...sheet };
  if (large) next.large = true;
  else {
    delete next.large;
    if (!sheet.elements.every((e) => inside(next, e))) return { ok: false, error: 'taken' };
  }
  return { ok: true, sheet: next };
}

/** Whether the sheet shows unknown levels (X and Z) instead of reading a loose input as LOW. */
export function setSheetStrict(sheet: LogicSheet, strict: boolean): SheetEdit {
  const next: LogicSheet = { ...sheet };
  if (strict) next.strict = true;
  else delete next.strict;
  return { ok: true, sheet: next };
}

/** A sheet's test vectors, or none. Rows of the wrong length, or naming a level not 0, 1 or x, are left out. */
export function setSheetVectors(
  sheet: LogicSheet,
  vectors: LogicSheet['vectors'] | null,
): SheetEdit {
  const next: LogicSheet = { ...sheet };
  if (!vectors) {
    delete next.vectors;
    return { ok: true, sheet: next };
  }
  const width = vectors.inputs.length + vectors.outputs.length;
  const known = new Set(sheet.elements.map((e) => e.id));
  if (![...vectors.inputs, ...vectors.outputs].every((id) => known.has(id)))
    return { ok: false, error: 'missing' };
  next.vectors = {
    ...vectors,
    rows: vectors.rows
      .filter((row) => row.length === width && /^[01]*$/.test(row.slice(0, vectors.inputs.length)))
      .slice(0, MAX_VECTOR_ROWS),
  };
  return { ok: true, sheet: next };
}

/** Moves a wire's upright run to grid x, or back to where it is drawn by itself (null). */
export function setWireRoute(sheet: LogicSheet, wireId: string, mid: number | null): SheetEdit {
  const wire = sheet.wires.find((w) => w.id === wireId);
  if (!wire) return { ok: false, error: 'missing' };
  const bounds = sheetBounds(sheet);
  const next = { ...wire };
  if (mid === null) delete next.mid;
  else next.mid = Math.max(0, Math.min(bounds.w, Math.round(mid)));
  return {
    ok: true,
    sheet: { ...sheet, wires: sheet.wires.map((w) => (w.id === wireId ? next : w)) },
  };
}
