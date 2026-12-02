import {
  CD4511_DIGITS,
  SHEET_GATES,
  SHEET_LATCH_KINDS,
  SHEET_MEMORY_KINDS,
  SHEET_STORE_KINDS,
  SHEET_WIDTHS,
  sheetGateOutput,
  sheetName,
  sevenSegmentDigit,
  sheetPorts,
  type LogicSheet,
  type SheetBlock,
  type SheetElement,
  type SheetWire,
} from '@banglalab/shared';

/**
 * Works out a logic sheet: every port's level, and what its flip-flops hold.
 * The gates answer at once, as on the breadboard. Flip-flops change only on
 * their clock's rising edge, seen by comparing with the clock level they saw
 * last; one flip-flop may clock another (a ripple counter), so edges are taken
 * in passes until nothing more changes.
 */
export interface SheetState {
  /** Every port's level, by "element.port". */
  levels: Record<string, boolean>;
  /** Each flip-flop's Q, by element id. */
  memory: Record<string, boolean>;
  /**
   * What each counter, register and RAM holds, by element id: a counter's
   * count and a register's value as one number, a RAM's sixteen words.
   */
  store: Record<string, number[]>;
  /** The clock level each flip-flop saw last. */
  clocks: Record<string, boolean>;
  /** Inputs of elements joined to nothing; they are read as LOW, or as floating (Z). */
  floating: string[];
  /**
   * Ports whose level is not HIGH or LOW (D-142): X unknown, Z floating. Only
   * a sheet that shows unknown levels has them, besides a controlled buffer's
   * output while it is off.
   */
  unknown: Record<string, 'x' | 'z'>;
  /** Flip-flops and latches that hold an unknown level. */
  memoryX: Record<string, true>;
  /** Inputs on a line where outputs that share it disagree. */
  clashes: string[];
  /** True when the gates never settled: a loop that keeps changing by itself. */
  unsettled: boolean;
}

const isGate = (kind: string): kind is (typeof SHEET_GATES)[number] =>
  (SHEET_GATES as readonly string[]).includes(kind);
const remembers = (kind: string) => (SHEET_MEMORY_KINDS as readonly string[]).includes(kind);
const stores = (kind: string) => (SHEET_STORE_KINDS as readonly string[]).includes(kind);
const isLatch = (kind: string) => (SHEET_LATCH_KINDS as readonly string[]).includes(kind);
/** The number on ports named with a letter and 0 up, the 0 port the smallest bit. */
const bits = (bit: (port: string) => boolean, letter: string, count: number) =>
  Array.from({ length: count }, (_, i) => i).reduce(
    (sum, i) => sum + (bit(`${letter}${i}`) ? 1 << i : 0),
    0,
  );
/** The number on four ports named with a letter and 0 to 3, the 0 port the smallest bit. */
const nibble = (bit: (port: string) => boolean, letter: string) =>
  [0, 1, 2, 3].reduce((sum, i) => sum + (bit(`${letter}${i}`) ? 1 << i : 0), 0);

/** A clock is LOW for the first half of each period and HIGH for the second. */
export function sheetClockLevel(element: SheetElement, timeMs: number): boolean {
  const hz = element.hz ?? 1;
  return Math.floor((timeMs * 2 * hz) / 1000 + 1e-9) % 2 === 1;
}

/** How deep blocks may sit inside blocks. */
const MAX_DEPTH = 6;

/**
 * A sheet with its blocks taken apart: each block's elements are put in its
 * place, named after it ("U1_G1"), and the wires to its ports are joined
 * straight through to what is inside. `alias` gives, for each block port, the
 * port whose level it has.
 */
export interface FlatSheet {
  sheet: LogicSheet;
  alias: Map<string, string>;
}
const flattened = new WeakMap<LogicSheet, FlatSheet>();

export function flattenSheet(sheet: LogicSheet): FlatSheet {
  const known = flattened.get(sheet);
  if (known) return known;
  const blocks = sheet.blocks ?? [];
  const alias = new Map<string, string>();
  const expand = (
    elements: readonly SheetElement[],
    wires: readonly SheetWire[],
    prefix: string,
    depth: number,
  ): { elements: SheetElement[]; wires: SheetWire[] } => {
    let els = elements.map((e) => (prefix ? { ...e, id: prefix + e.id } : e));
    let ws = wires.map((w) =>
      prefix ? { id: prefix + w.id, from: prefix + w.from, to: prefix + w.to } : w,
    );
    for (const sub of els.filter((e) => e.kind === 'SUB')) {
      els = els.filter((e) => e !== sub);
      const block: SheetBlock | undefined = blocks.find((b) => b.id === sub.block);
      const outside = (w: SheetWire) => !w.to.startsWith(`${sub.id}.`);
      if (!block || depth >= MAX_DEPTH) {
        ws = ws.filter((w) => outside(w) && !w.from.startsWith(`${sub.id}.`));
        continue;
      }
      const inner = expand(block.elements, block.wires, `${sub.id}_`, depth + 1);
      const pinIn = block.inputs.map((id) => `${sub.id}_${id}`);
      const pinOut = block.outputs.map((id) => `${sub.id}_${id}`);
      let innerWires = inner.wires;
      // What feeds each input port now feeds what its switch fed inside.
      pinIn.forEach((pin, k) => {
        const port = `${sub.id}.i${k + 1}`;
        const feed = ws.find((w) => w.to === port)?.from;
        if (feed) alias.set(port, feed);
        innerWires = innerWires.flatMap((w) =>
          w.from === `${pin}.q` ? (feed ? [{ ...w, from: feed }] : []) : [w],
        );
      });
      // What fed each output's lamp inside now feeds what the output port fed.
      pinOut.forEach((pin, k) => {
        const port = `${sub.id}.o${k + 1}`;
        const source = innerWires.find((w) => w.to === `${pin}.a`)?.from;
        if (source) alias.set(port, source);
        const rewire = (w: SheetWire) =>
          w.from === port ? (source ? [{ ...w, from: source }] : []) : [w];
        ws = ws.flatMap(rewire);
        innerWires = innerWires.flatMap(rewire);
      });
      const pins = new Set([...pinIn, ...pinOut]);
      ws = [...ws.filter(outside), ...innerWires.filter((w) => !pins.has(w.to.split('.')[0]!))];
      els = [...els, ...inner.elements.filter((e) => !pins.has(e.id))];
    }
    return { elements: els, wires: ws };
  };
  const flat = expand(sheet.elements, sheet.wires, '', 0);
  // A port may take its level from another block's port: follow it to a real one.
  for (const [port, source] of alias) {
    let end = source;
    for (let hops = 0; alias.has(end) && hops < 64; hops++) end = alias.get(end)!;
    alias.set(port, end);
  }
  const result = { sheet: { version: 1 as const, ...flat }, alias };
  flattened.set(sheet, result);
  return result;
}

const hasBlocks = (sheet: LogicSheet) => sheet.elements.some((e) => e.kind === 'SUB');

/** The next moment any clock on the sheet changes, after `timeMs`, or Infinity. */
export function nextSheetClockChange(sheet: LogicSheet, timeMs: number): number {
  if (hasBlocks(sheet)) sheet = flattenSheet(sheet).sheet;
  let soonest = Infinity;
  for (const element of sheet.elements) {
    if (element.kind !== 'clock') continue;
    const half = 1000 / (2 * (element.hz ?? 1));
    soonest = Math.min(soonest, (Math.floor(timeMs / half + 1e-9) + 1) * half);
  }
  return soonest;
}

/**
 * How to work a sheet out. `oneStep`: move on by one gate delay only, every
 * element answering what its inputs were a step ago, instead of settling at
 * once; stepped again and again, changes ripple through and glitches show.
 */
export interface SheetOptions {
  oneStep?: boolean;
}

export function evaluateSheet(
  sheet: LogicSheet,
  timeMs: number,
  before?: SheetState,
  options: SheetOptions = {},
): SheetState {
  if (!hasBlocks(sheet)) return evaluateFlat(sheet, timeMs, before, options);
  const flat = flattenSheet(sheet);
  const state = evaluateFlat(flat.sheet, timeMs, before, options);
  // Each block port shows the level of what drives it.
  for (const element of sheet.elements) {
    if (element.kind !== 'SUB') continue;
    const ports = sheetPorts(element);
    for (const port of [...ports.inputs, ...ports.outputs]) {
      const name = `${element.id}.${port}`;
      const source = flat.alias.get(name);
      state.levels[name] = source ? (state.levels[source] ?? false) : false;
    }
  }
  // Inputs inside blocks are the blocks' business; a block's own unjoined inputs are not.
  state.floating = state.floating.filter((port) => !port.split('.')[0]!.includes('_'));
  for (const element of sheet.elements) {
    if (element.kind !== 'SUB') continue;
    for (const port of sheetPorts(element).inputs) {
      const name = `${element.id}.${port}`;
      if (!sheet.wires.some((w) => w.to === name)) state.floating.push(name);
    }
  }
  return state;
}

/** A level as the sheet may know it: LOW, HIGH, unknown (X) or floating (Z). */
type Level = boolean | 'x' | 'z';
const known = (level: Level): level is boolean => level === true || level === false;

/** What a gate gives when some of its inputs are unknown: decided if a known input decides it. */
function gateWithUnknowns(kind: (typeof SHEET_GATES)[number], ins: readonly Level[]): Level {
  if (ins.every(known)) return sheetGateOutput(kind, ins as boolean[]);
  const turned = kind === 'NAND' || kind === 'NOR' || kind === 'NOT' || kind === 'XNOR';
  const flip = (level: Level): Level => (known(level) ? !level : 'x');
  let result: Level = 'x';
  if (kind === 'AND' || kind === 'NAND') result = ins.includes(false) ? false : 'x';
  if (kind === 'OR' || kind === 'NOR') result = ins.includes(true) ? true : 'x';
  return turned ? flip(result) : result;
}

function evaluateFlat(
  sheet: LogicSheet,
  timeMs: number,
  before?: SheetState,
  options: SheetOptions = {},
): SheetState {
  const strict = sheet.strict === true;
  // What feeds each input: one output, or several that share a line.
  const sources = new Map<string, string[]>();
  for (const wire of sheet.wires)
    sources.set(wire.to, [...(sources.get(wire.to) ?? []), wire.from]);
  const kindOf = new Map(sheet.elements.map((e) => [e.id, e.kind]));
  const levels: Record<string, boolean> = { ...(before?.levels ?? {}) };
  const unknown: Record<string, 'x' | 'z'> = { ...(before?.unknown ?? {}) };
  // With a gate delay, every element reads what the wires carried a step ago.
  let reading: Record<string, boolean> = levels;
  let readingUnknown: Record<string, 'x' | 'z'> = unknown;
  const memory: Record<string, boolean> = {};
  const memoryX: Record<string, true> = {};
  const store: Record<string, number[]> = {};
  const clocks: Record<string, boolean> = {};
  const floating: string[] = [];
  const clashes = new Set<string>();
  // Tunnels: each sending end by its name, within its block (a copy's elements share a prefix).
  const scope = (id: string) => id.slice(0, id.lastIndexOf('_') + 1);
  const senders = new Map<string, SheetElement>();
  for (const element of sheet.elements) {
    if (element.kind !== 'TX') continue;
    const key = scope(element.id) + sheetName(element);
    if (!senders.has(key)) senders.set(key, element);
  }
  for (const element of sheet.elements) {
    if (remembers(element.kind) || stores(element.kind)) {
      if (remembers(element.kind)) {
        memory[element.id] = before?.memory[element.id] ?? false;
        if (strict && before?.memoryX?.[element.id]) memoryX[element.id] = true;
      } else {
        const size = element.kind === 'RAM' ? 1 << (element.addr ?? 4) : 1;
        const kept = before?.store?.[element.id];
        store[element.id] = kept?.length === size ? [...kept] : new Array<number>(size).fill(0);
      }
      // At power-on it has seen no clock yet, so it waits for a LOW before an edge.
      clocks[element.id] = before?.clocks[element.id] ?? true;
    }
    for (const port of sheetPorts(element).inputs) {
      // A display's dot is most often left unjoined, and dark is what is meant.
      if (element.kind === 'SEG7' && port === 'dp') continue;
      if (!sources.has(`${element.id}.${port}`)) floating.push(`${element.id}.${port}`);
    }
  }
  const levelOf = (port: string): Level => readingUnknown[port] ?? reading[port] ?? false;
  /** An input's level: from its one source, or from the line its sources share. */
  const input3 = (element: SheetElement, port: string): Level => {
    const name = `${element.id}.${port}`;
    const from = sources.get(name);
    if (!from) return strict ? 'z' : false;
    if (from.length === 1 && !sharesLine(from[0]!)) return levelOf(from[0]!);
    // A line: the outputs driving it agree, or it is a clash; with none driving, a pull decides.
    let pull: Level = 'z';
    const driven: Level[] = [];
    for (const source of from) {
      const kind = kindOf.get(source.split('.')[0]!);
      if (kind === 'PULLU' || kind === 'PULLD') pull = kind === 'PULLU';
      else if (levelOf(source) !== 'z') driven.push(levelOf(source));
    }
    if (driven.length === 0) return pull;
    if (driven.some((level) => level !== driven[0])) {
      clashes.add(name);
      return 'x';
    }
    return driven[0]!;
  };
  /** An input as HIGH or LOW: without unknown levels shown, an unknown one is read as LOW. */
  const input = (element: SheetElement, port: string): boolean => input3(element, port) === true;
  const anyUnknown = (element: SheetElement) =>
    strict && sheetPorts(element).inputs.some((port) => !known(input3(element, port)));

  /** Settles the gates with the flip-flops holding what they hold; false if it never settles. */
  const settle = (): boolean => {
    const rounds = options.oneStep ? 1 : sheet.elements.length + 2;
    for (let round = 0; round < rounds; round++) {
      if (options.oneStep) {
        reading = { ...levels };
        readingUnknown = { ...unknown };
      }
      let changed = false;
      const put = (port: string, level: Level) => {
        const high = level === true;
        const odd = known(level) ? undefined : level;
        if (levels[port] !== high || unknown[port] !== odd) changed = true;
        levels[port] = high;
        if (odd) unknown[port] = odd;
        else delete unknown[port];
      };
      /** Every output of the element unknown. */
      const allUnknown = (element: SheetElement) => {
        for (const port of sheetPorts(element).outputs) put(`${element.id}.${port}`, 'x');
      };
      for (const element of sheet.elements) {
        for (const port of sheetPorts(element).inputs) {
          const level = input3(element, port);
          // Without unknown levels shown, an input shows what it is read as.
          put(`${element.id}.${port}`, strict ? level : level === true);
        }
        const { id, kind } = element;
        const width = element.bits ?? SHEET_WIDTHS[kind]?.usual ?? 4;
        const mask = (1 << width) - 1;
        const read = (port: string) => input(element, port);
        const word = (letter: string, count = width) => bits(read, letter, count);
        const putWord = (letter: string, value: number, count = width) => {
          for (let bit = 0; bit < count; bit++)
            put(`${id}.${letter}${bit}`, ((value >> bit) & 1) === 1);
        };
        // A switch, a constant, and a push button while it is held.
        if (kind === 'input' || kind === 'const' || kind === 'button')
          put(`${id}.q`, element.on === true);
        else if (kind === 'clock') put(`${id}.q`, sheetClockLevel(element, timeMs));
        else if (kind === 'PULLU' || kind === 'PULLD') put(`${id}.q`, kind === 'PULLU');
        else if (kind === 'RX') {
          const sender = senders.get(scope(id) + sheetName(element));
          put(`${id}.q`, sender ? input3(sender, 'a') : strict ? 'z' : false);
        } else if (kind === 'TRI') {
          const enable = input3(element, 'en');
          const a = input3(element, 'a');
          // Off, it lets go of its line (Z); an unknown enable makes the line unknown.
          put(
            `${id}.y`,
            enable === true ? (strict || known(a) ? a : false) : enable === false ? 'z' : 'x',
          );
        } else if (kind === 'SPLIT') {
          // Bit by bit, unknown levels and all.
          for (let bit = 0; bit < width; bit++) {
            const level = input3(element, `d${bit}`);
            put(`${id}.q${bit}`, strict ? level : level === true);
          }
        } else if (remembers(kind)) {
          // Both outputs LOW (a latch's S and R) or both HIGH (PRE and CLR): a state not allowed.
          let both: boolean | null = null;
          const unsure = (...ports: string[]) =>
            strict && ports.some((port) => !known(input3(element, port)));
          if (kind === 'SRL') {
            // Two NOR gates: S sets it and R clears it at once; with both HIGH, Q and Q̅ are LOW.
            if (unsure('s', 'r')) memoryX[id] = true;
            else if (read('s') && read('r')) both = false;
            else if (read('s')) [memory[id], memoryX[id]] = [true, undefined!];
            else if (read('r')) [memory[id], memoryX[id]] = [false, undefined!];
          } else if (kind === 'DL') {
            if (unsure('en') || (read('en') && unsure('d'))) memoryX[id] = true;
            else if (read('en')) [memory[id], memoryX[id]] = [read('d'), undefined!];
          } else if (element.preset) {
            // PRE and CLR work at once, whatever the clock does; both HIGH, Q and Q̅ are both HIGH.
            if (read('pre') && read('clr')) both = true;
            else if (read('pre')) [memory[id], memoryX[id]] = [true, undefined!];
            else if (read('clr')) [memory[id], memoryX[id]] = [false, undefined!];
          }
          if (memoryX[id] === undefined) delete memoryX[id];
          if (both === null && memoryX[id]) {
            put(`${id}.q`, 'x');
            put(`${id}.nq`, 'x');
          } else {
            put(`${id}.q`, both ?? memory[id]!);
            put(`${id}.nq`, both ?? !memory[id]!);
          }
        } else if (stores(kind)) {
          const words = store[id]!;
          const value =
            kind === 'RAM' ? (words[word('a', element.addr ?? 4)] ?? 0) : (words[0] ?? 0);
          putWord('q', value);
          if (kind === 'CNT') put(`${id}.co`, value === mask);
        } else if (isGate(kind)) {
          const ins = sheetPorts(element).inputs.map((port) => input3(element, port));
          put(
            `${id}.y`,
            strict
              ? gateWithUnknowns(kind, ins)
              : sheetGateOutput(
                  kind,
                  ins.map((l) => l === true),
                ),
          );
        } else if (anyUnknown(element)) {
          // A block with an unknown input: what it gives is unknown too.
          allUnknown(element);
        } else if (kind === 'MUX4' || kind === 'MUX8') {
          put(`${id}.y`, read(`d${word('s', kind === 'MUX4' ? 2 : 3)}`));
        } else if (kind === 'DMX4') {
          const choice = word('s', 2);
          for (let n = 0; n < 4; n++) put(`${id}.y${n}`, choice === n && read('d'));
        } else if (kind === 'ENC4' || kind === 'PENC') {
          const d = [0, 1, 2, 3].map((n) => read(`d${n}`));
          if (kind === 'ENC4') {
            // Two OR gates, as one is built: right while only one input is HIGH.
            put(`${id}.a0`, d[1]! || d[3]!);
            put(`${id}.a1`, d[2]! || d[3]!);
          } else {
            // The highest input that is HIGH wins.
            const top = d.lastIndexOf(true);
            put(`${id}.a0`, top >= 0 && (top & 1) === 1);
            put(`${id}.a1`, top >= 2);
            put(`${id}.v`, top >= 0);
          }
        } else if (kind === 'ADD4' || kind === 'SUB4' || kind === 'CMP4') {
          const [a, b] = [word('a'), word('b')];
          if (kind === 'CMP4') {
            put(`${id}.lt`, a < b);
            put(`${id}.eq`, a === b);
            put(`${id}.gt`, a > b);
          } else {
            const result =
              kind === 'ADD4' ? a + b + (read('cin') ? 1 : 0) : a - b - (read('bin') ? 1 : 0);
            putWord(kind === 'ADD4' ? 's' : 'd', result & mask);
            if (kind === 'ADD4') put(`${id}.cout`, result > mask);
            else put(`${id}.bout`, result < 0);
          }
        } else if (kind === 'MUL') {
          putWord('p', word('a') * word('b'), 2 * width);
        } else if (kind === 'DIV') {
          const [a, b] = [word('a'), word('b')];
          // Divided by 0: DZ says so, Q is 0 and R is A.
          putWord('q', b === 0 ? 0 : Math.floor(a / b));
          putWord('r', b === 0 ? a : a % b);
          put(`${id}.dz`, b === 0);
        } else if (kind === 'SHL') {
          const places = word('s', Math.max(1, Math.ceil(Math.log2(width))));
          const a = word('a');
          putWord('y', (read('dir') ? a >> places : a << places) & mask);
        } else if (kind === 'NEG') {
          putWord('y', -word('a') & mask);
        } else if (kind === 'BITC') {
          const ones = [...word('d').toString(2)].filter((c) => c === '1').length;
          putWord('c', ones, sheetPorts(element).outputs.length);
        } else if (kind === 'ROM') {
          putWord('q', (element.words?.[word('a', 4)] ?? 0) & mask);
        } else if (kind === 'DEC') {
          const address = word('a', 2);
          for (let n = 0; n < 4; n++) put(`${id}.y${n}`, address === n);
        } else if (kind === 'BCD7') {
          // The segments of the digit, as the CD4511 lights them; 10 to 15 light none.
          const lit = CD4511_DIGITS[nibble(read, 'd')] ?? '';
          for (const segment of sheetPorts(element).outputs)
            put(`${id}.${segment}`, lit.includes(segment));
        } else if (kind === 'MUX') {
          put(`${id}.y`, read('sel') ? read('b') : read('a'));
        } else if (kind === 'FA') {
          const [a, b, c] = ['a', 'b', 'cin'].map(read);
          put(`${id}.s`, (a !== b) !== c);
          put(`${id}.cout`, (a && b) || (a && c) || (b && c));
        }
      }
      if (!changed) return true;
    }
    return false;
  };
  const sharesLine = (port: string) => {
    const kind = kindOf.get(port.split('.')[0]!);
    return kind === 'TRI' || kind === 'PULLU' || kind === 'PULLD';
  };

  let settled = settle();
  // Latches have no clock: they changed as the gates settled.
  const flipFlops = sheet.elements.filter(
    (e) => (remembers(e.kind) && !isLatch(e.kind)) || stores(e.kind),
  );
  // With a gate delay, an edge is taken once a step; what it changes shows at the next.
  for (let pass = 0; pass <= (options.oneStep ? 0 : flipFlops.length); pass++) {
    let changed = false;
    for (const element of flipFlops) {
      // An unknown clock is read as LOW: it gives no edge.
      const clock = input(element, 'clk');
      const read = (port: string) => input(element, port);
      const width = element.bits ?? SHEET_WIDTHS[element.kind]?.usual ?? 4;
      const mask = (1 << width) - 1;
      if (!clocks[element.id] && clock && stores(element.kind)) {
        const words = store[element.id]!;
        let at = 0;
        let next = words[0]!;
        if (element.kind === 'CNT') {
          // CLR HIGH at the edge starts the count again (a synchronous clear).
          next = read('clr') ? 0 : (words[0]! + 1) & mask;
        } else if (element.kind === 'REG') {
          next = bits(read, 'd', width);
        } else if (element.kind === 'SHIFT') {
          // Every bit moves up one; Q0 takes D.
          next = ((words[0]! << 1) | (read('d') ? 1 : 0)) & mask;
        } else if (read('we')) {
          at = bits(read, 'a', element.addr ?? 4);
          next = bits(read, 'd', width);
        }
        if (next !== words[at]) changed = true;
        words[at] = next;
      } else if (
        !clocks[element.id] &&
        clock &&
        // While PRE or CLR holds it, the clock is not heeded.
        !(element.preset && (read('pre') || read('clr')))
      ) {
        const q = memory[element.id]!;
        const unsure = (...ports: string[]) =>
          strict && ports.some((port) => !known(input3(element, port)));
        let next: boolean;
        let x: boolean;
        if (element.kind === 'DFF') {
          next = read('d');
          x = unsure('d');
        } else if (element.kind === 'TFF') {
          next = read('t') ? !q : q;
          x = unsure('t') || (memoryX[element.id] === true && read('t'));
        } else if (element.kind === 'SRFF') {
          // S sets, R clears, neither keeps it; both is not allowed, and it keeps what it held.
          const [set, reset] = [read('s'), read('r')];
          next = set && !reset ? true : reset && !set ? false : q;
          x = unsure('s', 'r');
        } else {
          // JK: J sets, K clears, both turn it over, neither keeps it.
          const [j, k] = [read('j'), read('k')];
          next = j && k ? !q : j ? true : k ? false : q;
          x = unsure('j', 'k');
        }
        // What it takes in is unknown, so what it holds is unknown too, until it takes a known level.
        const wasX = memoryX[element.id] === true;
        if (next !== q || x !== wasX) changed = true;
        memory[element.id] = next;
        if (x) memoryX[element.id] = true;
        else if (element.kind !== 'TFF' || !wasX || read('t') === false) delete memoryX[element.id];
      }
      clocks[element.id] = clock;
    }
    if (!changed) break;
    if (options.oneStep) break;
    settled = settle() && settled;
  }
  // Stepping one gate delay at a time, a circuit is not expected to settle in one step.
  return {
    levels,
    unknown,
    memory,
    memoryX,
    store,
    clocks,
    floating,
    clashes: [...clashes],
    unsettled: options.oneStep ? false : !settled,
  };
}

/** The most switches a truth table takes: 6, for 64 rows (D-140). A K-map is drawn for up to 4. */
export const MAX_TABLE_INPUTS = 6;

export interface SheetTruthTable {
  inputs: string[];
  outputs: string[];
  rows: { inputs: boolean[]; outputs: boolean[] }[];
}

/**
 * The sheet's truth table: every combination of its switches and push buttons
 * (at most four in all), and each lamp. Null when there are no switches or lamps, too many switches,
 * or the sheet has flip-flops or clocks, whose outputs depend on what came before.
 */
export function sheetTruthTable(sheet: LogicSheet): SheetTruthTable | null {
  const isInput = (e: SheetElement) => e.kind === 'input' || e.kind === 'button';
  const inputs = sheet.elements.filter(isInput).map((e) => e.id);
  const outputs = sheet.elements.filter((e) => e.kind === 'output').map((e) => e.id);
  if (inputs.length === 0 || outputs.length === 0 || inputs.length > MAX_TABLE_INPUTS) return null;
  const parts = hasBlocks(sheet) ? flattenSheet(sheet).sheet.elements : sheet.elements;
  if (parts.some((e) => remembers(e.kind) || stores(e.kind) || e.kind === 'clock')) return null;
  const rows = Array.from({ length: 1 << inputs.length }, (_, row) => {
    const levels = inputs.map((_, i) => ((row >> (inputs.length - 1 - i)) & 1) === 1);
    const set: LogicSheet = {
      ...sheet,
      elements: sheet.elements.map((e) =>
        isInput(e) ? { ...e, on: levels[inputs.indexOf(e.id)] } : e,
      ),
    };
    const state = evaluateSheet(set, 0);
    return { inputs: levels, outputs: outputs.map((id) => state.levels[`${id}.a`] ?? false) };
  });
  return { inputs, outputs, rows };
}

/**
 * The simplest sum of products for one output of a truth table with up to four
 * inputs: the prime implicants (Quine–McCluskey), then the smallest set of them
 * that covers every row where the output is 1, found by trying every set (few
 * enough with four inputs). Terms are written with the inputs called A, B, C, D
 * in order, a bar over an input that is LOW: "A·B̄ + C". "0" and "1" when the
 * output never or always is.
 */
export function simplestSum(inputs: number, outputs: readonly boolean[]): string {
  const terms = simplestTerms(inputs, outputs);
  if (terms.length === 0) return '0';
  if (terms.length === 1 && terms[0]!.mask === 0) return '1';
  return terms.map((term) => term.text).join(' + ');
}

/**
 * One term of a sum of products: the inputs it fixes (`mask`, A the highest
 * bit) and their values. It covers the truth-table rows where
 * `(row & mask) === value`: on a K-map, one group.
 */
export interface SumTerm {
  mask: number;
  value: number;
  /** As written, "A·B̄". */
  text: string;
}

/**
 * The terms of the simplest sum of products (see simplestSum): none when the
 * output is never HIGH, one that fixes nothing when it always is.
 */
export function simplestTerms(inputs: number, outputs: readonly boolean[]): SumTerm[] {
  return simplestCover(inputs, outputs).terms;
}

/**
 * The simplest sum of products, and whether it is certainly the simplest. Up to
 * 16 prime implicants every set of them is tried. With more (five or six
 * inputs), the primes that alone cover a row are taken first, then the fewest
 * others that cover the rest, tried in growing sets; if that search would be
 * too long, the prime covering most rows left is taken each time, and the
 * answer is marked as maybe not the simplest.
 */
export function simplestCover(
  inputs: number,
  outputs: readonly boolean[],
): { terms: SumTerm[]; exact: boolean } {
  const names = ['A', 'B', 'C', 'D', 'E', 'F'].slice(0, inputs);
  const ones = outputs.flatMap((high, row) => (high ? [row] : []));
  if (ones.length === 0) return { terms: [], exact: true };
  if (ones.length === outputs.length)
    return { terms: [{ mask: 0, value: 0, text: '1' }], exact: true };
  // An implicant: the bits it fixes (mask) and their values.
  type Term = { mask: number; value: number };
  const full = (1 << inputs) - 1;
  let terms: Term[] = ones.map((row) => ({ mask: full, value: row }));
  const primes: Term[] = [];
  while (terms.length > 0) {
    const used = new Set<number>();
    const next = new Map<string, Term>();
    terms.forEach((a, i) =>
      terms.forEach((b, j) => {
        if (j <= i || a.mask !== b.mask) return;
        const differ = (a.value ^ b.value) & a.mask;
        if (differ !== 0 && (differ & (differ - 1)) === 0) {
          const term = { mask: a.mask & ~differ, value: a.value & ~differ };
          next.set(`${term.mask}:${term.value}`, term);
          used.add(i).add(j);
        }
      }),
    );
    terms.forEach((term, i) => {
      if (!used.has(i) && !primes.some((p) => p.mask === term.mask && p.value === term.value))
        primes.push(term);
    });
    terms = [...next.values()];
  }
  const covers = (term: Term, row: number) => (row & term.mask) === term.value;
  const literals = (term: Term) =>
    names.filter((_, i) => term.mask & (1 << (inputs - 1 - i))).length;
  const cost = (list: Term[]) => list.length * 100 + list.reduce((sum, t) => sum + literals(t), 0);
  let best: Term[] | null = null;
  let exact = true;
  if (primes.length <= 16) {
    for (let set = 1; set < 1 << primes.length; set++) {
      const chosen = primes.filter((_, i) => set & (1 << i));
      if (best && chosen.length > best.length) continue;
      if (!ones.every((row) => chosen.some((term) => covers(term, row)))) continue;
      if (!best || cost(chosen) < cost(best)) best = chosen;
    }
  } else {
    // The primes that are the only cover of some row must be in every answer.
    const essential = primes.filter((p) =>
      ones.some((row) => covers(p, row) && primes.filter((q) => covers(q, row)).length === 1),
    );
    const left = ones.filter((row) => !essential.some((p) => covers(p, row)));
    const others = primes.filter(
      (p) => !essential.includes(p) && left.some((row) => covers(p, row)),
    );
    let extra: Term[] | null = left.length === 0 ? [] : null;
    let tried = 0;
    const LIMIT = 200_000;
    // Sets of growing size, so the first size that covers is the fewest terms.
    for (let size = 1; extra === null && size <= others.length && tried < LIMIT; size++) {
      const pick = (start: number, chosen: Term[]): void => {
        if (tried >= LIMIT) return;
        if (chosen.length === size) {
          tried++;
          if (
            left.every((row) => chosen.some((t) => covers(t, row))) &&
            (!extra || cost(chosen) < cost(extra))
          )
            extra = [...chosen];
          return;
        }
        for (let i = start; i < others.length; i++) pick(i + 1, [...chosen, others[i]!]);
      };
      pick(0, []);
    }
    if (extra === null) {
      exact = false;
      extra = [];
      let rest = left;
      while (rest.length > 0) {
        const next = others.reduce((a, b) => {
          const gain = (t: Term) => rest.filter((row) => covers(t, row)).length;
          return gain(b) > gain(a) || (gain(b) === gain(a) && literals(b) < literals(a)) ? b : a;
        });
        extra.push(next);
        rest = rest.filter((row) => !covers(next, row));
      }
    }
    best = primes.filter((p) => essential.includes(p) || extra!.includes(p));
  }
  const chosen: SumTerm[] = best!.map((term) => ({
    ...term,
    text: names
      .map((name, i) => {
        const bit = 1 << (inputs - 1 - i);
        if (!(term.mask & bit)) return '';
        return term.value & bit ? name : `${name}\u0305`;
      })
      .filter(Boolean)
      .join('·'),
  }));
  return { terms: chosen, exact };
}

/**
 * The simplest product of sums for one output (D-140): the simplest sum of
 * products of where it is 0, turned over by De Morgan's law, "(A + B̄)·C".
 * "0" and "1" when the output never or always is.
 */
export function simplestProduct(inputs: number, outputs: readonly boolean[]): string {
  const zeros = simplestTerms(
    inputs,
    outputs.map((high) => !high),
  );
  if (zeros.length === 0) return '1';
  if (zeros.length === 1 && zeros[0]!.mask === 0) return '0';
  const names = ['A', 'B', 'C', 'D', 'E', 'F'].slice(0, inputs);
  const clauses = zeros.map((term) => {
    const literals = names.flatMap((name, i) => {
      const bit = 1 << (inputs - 1 - i);
      if (!(term.mask & bit)) return [];
      // A 1 in the term of the zeros is a NOT in the clause, and a 0 is the letter.
      return [term.value & bit ? `${name}\u0305` : name];
    });
    return literals.length > 1 && zeros.length > 1
      ? `(${literals.join(' + ')})`
      : literals.join(' + ');
  });
  return clauses.join('·');
}

/**
 * What the sheet's lamps, displays and number blocks show, for a lesson's
 * checks: a lamp 1 when lit; a hex digit its value; a seven-segment display its
 * digit, or -1 when its segments make none; a counter's count and a register's
 * value; an adder's sum with its carry (9 + 9 is 18), a subtractor's answer
 * with its borrow (4 − 9 is −5).
 */
export function sheetShownValues(
  sheet: LogicSheet,
  state: SheetState,
): { type: string; value: number }[] {
  return sheet.elements.flatMap((e): { type: string; value: number }[] => {
    const level = (port: string) => state.levels[`${e.id}.${port}`] === true;
    const width = e.bits ?? SHEET_WIDTHS[e.kind]?.usual ?? 4;
    const word = (letter: string, count = width) => bits(level, letter, count);
    switch (e.kind) {
      case 'output':
        return [{ type: e.kind, value: level('a') ? 1 : 0 }];
      case 'HEX':
        return [{ type: e.kind, value: word('d', 4) }];
      case 'SEG7': {
        const lit = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].filter((segment) => level(segment));
        return [{ type: e.kind, value: sevenSegmentDigit(lit.join('')) ?? -1 }];
      }
      case 'CNT':
      case 'REG':
      case 'SHIFT':
        return [{ type: e.kind, value: state.store[e.id]?.[0] ?? 0 }];
      case 'ADD4':
        return [{ type: e.kind, value: word('s') + (level('cout') ? 1 << width : 0) }];
      case 'SUB4':
        return [{ type: e.kind, value: word('d') - (level('bout') ? 1 << width : 0) }];
      case 'PROBE':
        return [{ type: e.kind, value: width === 1 ? (level('a') ? 1 : 0) : word('d') }];
      default:
        return [];
    }
  });
}

/** How one row of a sheet's test vectors came out: what the lamps showed, and whether it was right. */
export interface VectorResult {
  /** Each lamp's level, 0 or 1, or x or z when it was unknown. */
  actual: string;
  ok: boolean;
}

/**
 * Runs a sheet's test vectors (D-139): each row sets the switches it names and
 * reads the lamps, in order, keeping what flip-flops and counters hold from
 * one row to the next, so a row can clock a circuit by turning a switch on.
 * An x expected takes any level.
 */
export function runTestVectors(sheet: LogicSheet): VectorResult[] {
  const vectors = sheet.vectors;
  if (!vectors) return [];
  let state: SheetState | undefined;
  return vectors.rows.map((row) => {
    const set: LogicSheet = {
      ...sheet,
      elements: sheet.elements.map((e) => {
        const i = vectors.inputs.indexOf(e.id);
        return i >= 0 ? { ...e, on: row[i] === '1' } : e;
      }),
    };
    state = evaluateSheet(set, 0, state);
    const actual = vectors.outputs
      .map((id) => state!.unknown[`${id}.a`] ?? (state!.levels[`${id}.a`] ? '1' : '0'))
      .join('');
    const expected = row.slice(vectors.inputs.length);
    return { actual, ok: [...expected].every((c, i) => c === 'x' || c === actual[i]) };
  });
}
