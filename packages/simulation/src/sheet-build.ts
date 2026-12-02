import {
  LARGE_SHEET_HEIGHT,
  SHEET_HEIGHT,
  addSheetElement,
  connectSheet,
  emptySheet,
  setSheetElement,
  type LogicSheet,
  type SheetEdit,
  type SheetKind,
} from '@banglalab/shared';
import { simplestTerms } from './sheet';

/**
 * A circuit from a truth table (D-130): the simplest sum of products, built
 * from switches A to D, NOT, AND and OR gates and a lamp Y, laid out in columns
 * from left to right; or, if asked, from NAND gates only. An expression typed
 * by the student is read into a truth table first, so both ways give the same
 * simplest circuit.
 */

/** A truth table of one output: row r has input A as its highest bit. */
export interface OneOutputTable {
  inputs: number;
  outputs: boolean[];
}

/**
 * Reads an expression in A to D into its truth table, or null when it cannot
 * be read. The letters are A to F. OR is "+" (or "|"); AND is "·", "*", "&", "." or nothing between;
 * NOT is "'" or a bar after, or "!", "~" or "¬" before; brackets group; 0 and 1
 * are themselves. The table has as many inputs as the last letter used needs.
 */
export function readExpression(text: string): OneOutputTable | null {
  type Tree =
    | { op: 'in'; index: number }
    | { op: 'const'; value: boolean }
    | { op: 'not'; of: Tree }
    | { op: 'and' | 'or'; of: Tree[] };
  const source = text.normalize('NFD').replace(/\s+/g, '');
  if (source.length === 0 || source.length > 200) return null;
  let at = 0;
  let last = -1;
  const peek = () => source[at];
  const startsFactor = (c: string | undefined) => c !== undefined && /[A-Fa-f01(!~¬]/.test(c);

  const sum = (): Tree | null => {
    const terms = [product()];
    while (peek() === '+' || peek() === '|' || peek() === '∨') {
      at++;
      terms.push(product());
    }
    if (terms.some((t) => t === null)) return null;
    return terms.length === 1 ? terms[0]! : { op: 'or', of: terms as Tree[] };
  };
  const product = (): Tree | null => {
    const factors = [factor()];
    for (;;) {
      if ('·*&.∧'.includes(peek() ?? '+') && peek() !== undefined) {
        at++;
        factors.push(factor());
      } else if (startsFactor(peek())) factors.push(factor());
      else break;
    }
    if (factors.some((f) => f === null)) return null;
    return factors.length === 1 ? factors[0]! : { op: 'and', of: factors as Tree[] };
  };
  const factor = (): Tree | null => {
    const c = peek();
    let tree: Tree | null;
    if (c === '!' || c === '~' || c === '¬') {
      at++;
      const inner = factor();
      return inner && { op: 'not', of: inner };
    }
    if (c === '(') {
      at++;
      tree = sum();
      if (peek() !== ')') return null;
      at++;
    } else if (c === '0' || c === '1') {
      at++;
      tree = { op: 'const', value: c === '1' };
    } else if (c && /[A-Fa-f]/.test(c)) {
      at++;
      const index = c.toUpperCase().charCodeAt(0) - 65;
      last = Math.max(last, index);
      tree = { op: 'in', index };
    } else return null;
    // A bar over it (a combining overline or macron) or a ' after it: NOT.
    while (peek() === "'" || peek() === '’' || peek() === '̅' || peek() === '̄') {
      at++;
      tree = { op: 'not', of: tree! };
    }
    return tree;
  };

  const tree = sum();
  if (!tree || at !== source.length) return null;
  const inputs = Math.max(1, last + 1);
  const value = (t: Tree, row: number): boolean => {
    switch (t.op) {
      case 'in':
        return ((row >> (inputs - 1 - t.index)) & 1) === 1;
      case 'const':
        return t.value;
      case 'not':
        return !value(t.of, row);
      case 'and':
        return t.of.every((x) => value(x, row));
      case 'or':
        return t.of.some((x) => value(x, row));
    }
  };
  return { inputs, outputs: Array.from({ length: 1 << inputs }, (_, row) => value(tree, row)) };
}

/** One element of the circuit before it is placed: a switch, a constant, or a gate and what feeds it. */
type Node =
  | { op: 'in'; index: number }
  | { op: 'const'; value: boolean }
  | { op: 'NOT' | 'AND' | 'OR' | 'NAND'; of: Node[] };

/** The most inputs a gate on the sheet takes. */
const WIDEST = 4;

/** The gates of the circuit, shared between outputs: one NOT per input, one AND per term. */
class Gates {
  private readonly inverted = new Map<number, Node>();
  private readonly products = new Map<string, Node>();
  private readonly constants = new Map<boolean, Node>();
  readonly switches: Node[];
  constructor(private readonly inputs: number) {
    this.switches = Array.from({ length: inputs }, (_, index) => ({ op: 'in', index }));
  }
  constant(value: boolean): Node {
    if (!this.constants.has(value)) this.constants.set(value, { op: 'const', value });
    return this.constants.get(value)!;
  }
  /** One output's simplest sum of products as gates. */
  sum(outputs: readonly boolean[]): Node {
    const terms = simplestTerms(this.inputs, outputs);
    if (terms.length === 0) return this.constant(false);
    if (terms[0]!.mask === 0) return this.constant(true);
    return widest(
      'OR',
      terms.map((term) => {
        const key = `${term.mask}:${term.value}`;
        if (this.products.has(key)) return this.products.get(key)!;
        const literals: Node[] = [];
        for (let i = 0; i < this.inputs; i++) {
          const bit = 1 << (this.inputs - 1 - i);
          if (!(term.mask & bit)) continue;
          if (term.value & bit) literals.push(this.switches[i]!);
          else {
            if (!this.inverted.has(i)) this.inverted.set(i, { op: 'NOT', of: [this.switches[i]!] });
            literals.push(this.inverted.get(i)!);
          }
        }
        const product = widest('AND', literals);
        this.products.set(key, product);
        return product;
      }),
    );
  }
}

/** One gate over all of these, or a gate over gates when there are more than one may take. */
function widest(op: 'OR' | 'AND', of: Node[]): Node {
  if (of.length === 1) return of[0]!;
  if (of.length <= WIDEST) return { op, of };
  const groups: Node[] = [];
  for (let i = 0; i < of.length; i += WIDEST) groups.push(widest(op, of.slice(i, i + WIDEST)));
  return widest(op, groups);
}

/**
 * The same circuit from NAND gates only: NOT x is x NAND x, AND is a NAND
 * turned over, OR is a NAND of the inputs turned over, and two turns over in a
 * row cancel; so a sum of products becomes NAND gates feeding a NAND.
 */
function nandOnly(roots: Node[]): Node[] {
  const done = new Map<Node, Node>();
  const turned = new Map<Node, Node>();
  const turn = (n: Node): Node => {
    // An inverter's input, turned over twice, is itself.
    if (n.op === 'NAND' && n.of.length === 2 && n.of[0] === n.of[1]) return n.of[0]!;
    if (!turned.has(n)) turned.set(n, { op: 'NAND', of: [n, n] });
    return turned.get(n)!;
  };
  const convert = (n: Node): Node => {
    if (n.op === 'in' || n.op === 'const') return n;
    const known = done.get(n);
    if (known) return known;
    const of = n.of.map(convert);
    const result =
      n.op === 'NOT'
        ? turn(of[0]!)
        : n.op === 'AND'
          ? turn({ op: 'NAND', of })
          : n.op === 'OR'
            ? { op: 'NAND' as const, of: of.map(turn) }
            : { op: 'NAND' as const, of };
    done.set(n, result);
    return result;
  };
  return roots.map(convert);
}

/** Columns: switches at the left, each gate one column right of what feeds it, the lamps last. */
const COLUMN_GAP = 6;
const FIRST_COLUMN = 5;
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
/** The most outputs a circuit is built with. */
export const MAX_BUILD_OUTPUTS = 4;

/**
 * The circuit for a truth table of one to six inputs and one output, on a
 * sheet of its own: switches named A to F, a lamp named Y. Null when it would
 * not fit even on a large sheet.
 */
export function circuitFromTable(
  table: OneOutputTable,
  options: { nand?: boolean } = {},
): LogicSheet | null {
  return circuitFromColumns(table.inputs, [table.outputs], options);
}

/**
 * The circuit for a truth table with several outputs (D-140), each its own
 * simplest sum of products, sharing NOT and AND gates where outputs use the
 * same term: lamps Y1, Y2… (or Y alone). Built on a normal sheet when it fits,
 * on a large one when it does not; null when it fits on neither.
 */
export function circuitFromColumns(
  inputs: number,
  columns: readonly (readonly boolean[])[],
  options: { nand?: boolean } = {},
): LogicSheet | null {
  if (inputs < 1 || inputs > LETTERS.length) return null;
  if (columns.length < 1 || columns.length > MAX_BUILD_OUTPUTS) return null;
  if (columns.some((column) => column.length !== 1 << inputs)) return null;
  const gates = new Gates(inputs);
  let roots = columns.map((column) => gates.sum(column));
  if (options.nand) roots = nandOnly(roots);
  return place(inputs, roots, false) ?? place(inputs, roots, true);
}

/** Lays the gates out in columns on a sheet, normal or large; null when they do not fit. */
function place(inputs: number, roots: Node[], large: boolean): LogicSheet | null {
  // Every gate, by how far it is from the switches.
  const depth = new Map<Node, number>();
  const gates: Node[] = [];
  const visit = (n: Node): number => {
    if (n.op === 'in') return 0;
    if (depth.has(n)) return depth.get(n)!;
    const d = n.op === 'const' ? 1 : 1 + Math.max(...n.of.map(visit));
    depth.set(n, d);
    gates.push(n);
    return d;
  };
  const deepest = Math.max(0, ...roots.map(visit));
  const height = large ? LARGE_SHEET_HEIGHT : SHEET_HEIGHT;
  // Down each column in the order the gates were reached, so wires cross as little as they can.
  const column = (d: number) => gates.filter((g) => depth.get(g) === d);
  const rows = (count: number, tall: number) => {
    const step = count > 1 ? Math.min(6, Math.floor((height - tall) / (count - 1))) : 0;
    const top = Math.floor((height - ((count - 1) * step + tall)) / 2);
    return Array.from({ length: count }, (_, i) => top + i * step);
  };

  let sheet: LogicSheet = large ? { ...emptySheet(), large: true } : emptySheet();
  const ids = new Map<Node, string>();
  const must = (edit: SheetEdit): boolean => {
    if (!edit.ok) return false;
    sheet = edit.sheet;
    return true;
  };
  const switchIds: string[] = [];
  for (const [i, y] of rows(inputs, 3).entries()) {
    if (!must(addSheetElement(sheet, 'input', 0, y))) return null;
    const id = sheet.elements.at(-1)!.id;
    switchIds.push(id);
    must(setSheetElement(sheet, id, { label: LETTERS[i]! }));
  }
  for (let d = 1; d <= deepest; d++) {
    const list = column(d);
    const spots = rows(list.length, 3);
    // Too many for one column: they would overlap.
    if (list.length > 1 && spots[1]! - spots[0]! < 3) return null;
    for (const [i, y] of spots.entries()) {
      const gate = list[i]!;
      const kind: SheetKind = gate.op === 'const' ? 'const' : gate.op === 'in' ? 'input' : gate.op;
      if (!must(addSheetElement(sheet, kind, FIRST_COLUMN + (d - 1) * COLUMN_GAP, y))) return null;
      const id = sheet.elements.at(-1)!.id;
      ids.set(gate, id);
      if (gate.op === 'const' && !gate.value) must(setSheetElement(sheet, id, { on: false }));
      if (gate.op !== 'const' && gate.op !== 'in' && gate.of.length > 2)
        must(setSheetElement(sheet, id, { inputs: gate.of.length }));
    }
  }
  const output = (n: Node) =>
    n.op === 'in' ? `${switchIds[n.index]}.q` : `${ids.get(n)}.${n.op === 'const' ? 'q' : 'y'}`;
  for (const gate of gates) {
    if (gate.op === 'const' || gate.op === 'in') continue;
    const ports = ['a', 'b', 'c', 'd'];
    for (const [i, from] of gate.of.entries())
      if (!must(connectSheet(sheet, output(from), `${ids.get(gate)}.${ports[i]}`))) return null;
  }
  // The lamps in the last column, one under another.
  const lampColumn = FIRST_COLUMN + deepest * COLUMN_GAP;
  for (const [o, y] of rows(roots.length, 3).entries()) {
    const root = roots[o]!;
    const rootY =
      roots.length === 1
        ? sheet.elements.find(
            (e) => e.id === (root.op === 'in' ? switchIds[root.index] : ids.get(root)),
          )!.y
        : y;
    if (!must(addSheetElement(sheet, 'output', lampColumn, rootY))) return null;
    const lamp = sheet.elements.at(-1)!.id;
    must(setSheetElement(sheet, lamp, { label: roots.length === 1 ? 'Y' : `Y${o + 1}` }));
    if (!must(connectSheet(sheet, output(root), `${lamp}.a`))) return null;
  }
  return sheet;
}
