import {
  LARGE_SHEET_HEIGHT,
  SHEET_HEIGHT,
  addSheetElement,
  connectSheet,
  emptySheet,
  setSheetElement,
  type LogicSheet,
  type SheetEdit,
  type SheetGate,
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

/** An expression as it was written: what each part of it does to what. */
export type ExpressionTree =
  | { op: 'in'; index: number }
  | { op: 'const'; value: boolean }
  | { op: 'not'; of: ExpressionTree }
  | { op: 'and' | 'or' | 'xor'; of: ExpressionTree[] };

/**
 * Reads an expression into its tree, or null when it cannot be read. The
 * letters are A to F. OR is "+" (or "|"); XOR is "⊕" or "^"; AND is "·", "*",
 * "&", "." or nothing between; NOT is "'" or a bar after, or "!", "~" or "¬"
 * before; brackets group; 0 and 1 are themselves. AND binds tightest, then
 * XOR, then OR. A name and "=" in front ("Y = …") is left out. `inputs` is as
 * many as the last letter used needs.
 */
export function parseExpression(text: string): { tree: ExpressionTree; inputs: number } | null {
  type Tree = ExpressionTree;
  // "Y = A'B + AB'": the name of the output is not part of the expression.
  const written = text.includes('=') ? text.slice(text.indexOf('=') + 1) : text;
  const source = written.normalize('NFD').replace(/\s+/g, '');
  if (source.length === 0 || source.length > 200) return null;
  let at = 0;
  let last = -1;
  const peek = () => source[at];
  const startsFactor = (c: string | undefined) => c !== undefined && /[A-Fa-f01(!~¬]/.test(c);

  const sum = (): Tree | null => {
    const terms = [parity()];
    while (peek() === '+' || peek() === '|' || peek() === '∨') {
      at++;
      terms.push(parity());
    }
    if (terms.some((t) => t === null)) return null;
    return terms.length === 1 ? terms[0]! : { op: 'or', of: terms as Tree[] };
  };
  const parity = (): Tree | null => {
    const terms = [product()];
    while (peek() === '⊕' || peek() === '^') {
      at++;
      terms.push(product());
    }
    if (terms.some((t) => t === null)) return null;
    return terms.length === 1 ? terms[0]! : { op: 'xor', of: terms as Tree[] };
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
  return { tree, inputs: Math.max(1, last + 1) };
}

/** The value of an expression's tree on one row of its truth table (A is the highest bit). */
export function expressionValue(tree: ExpressionTree, inputs: number, row: number): boolean {
  switch (tree.op) {
    case 'in':
      return ((row >> (inputs - 1 - tree.index)) & 1) === 1;
    case 'const':
      return tree.value;
    case 'not':
      return !expressionValue(tree.of, inputs, row);
    case 'and':
      return tree.of.every((x) => expressionValue(x, inputs, row));
    case 'or':
      return tree.of.some((x) => expressionValue(x, inputs, row));
    case 'xor':
      return tree.of.filter((x) => expressionValue(x, inputs, row)).length % 2 === 1;
  }
}

/**
 * Reads an expression into its truth table, or null when it cannot be read
 * (see parseExpression for what it reads).
 */
export function readExpression(text: string): OneOutputTable | null {
  const parsed = parseExpression(text);
  if (!parsed) return null;
  const { tree, inputs } = parsed;
  return {
    inputs,
    outputs: Array.from({ length: 1 << inputs }, (_, row) => expressionValue(tree, inputs, row)),
  };
}

/** One element of the circuit before it is placed: a switch, a constant, or a gate and what feeds it. */
type Node =
  { op: 'in'; index: number } | { op: 'const'; value: boolean } | { op: SheetGate; of: Node[] };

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
function widest(op: 'OR' | 'AND' | 'XOR', of: Node[]): Node {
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

/**
 * The circuit of an expression exactly as it was written, for the logic lab
 * (D-147): a gate for each operation in it, in the order written, rather than
 * the simplest circuit for its table. The same input inverted twice shares
 * one NOT, as on paper. Null when it cannot be read or would not fit.
 */
export function circuitFromExpression(text: string): LogicSheet | null {
  const parsed = parseExpression(text);
  if (!parsed || parsed.inputs > LETTERS.length) return null;
  const switches: Node[] = Array.from({ length: parsed.inputs }, (_, index) => ({
    op: 'in',
    index,
  }));
  const inverted = new Map<number, Node>();
  const constants = new Map<boolean, Node>();
  const build = (tree: ExpressionTree): Node => {
    switch (tree.op) {
      case 'in':
        return switches[tree.index]!;
      case 'const':
        if (!constants.has(tree.value))
          constants.set(tree.value, { op: 'const', value: tree.value });
        return constants.get(tree.value)!;
      case 'not':
        if (tree.of.op === 'in') {
          const index = tree.of.index;
          if (!inverted.has(index)) inverted.set(index, { op: 'NOT', of: [switches[index]!] });
          return inverted.get(index)!;
        }
        return { op: 'NOT', of: [build(tree.of)] };
      case 'and':
        return widest('AND', tree.of.map(build));
      case 'or':
        return widest('OR', tree.of.map(build));
      case 'xor':
        return widest('XOR', tree.of.map(build));
    }
  };
  const root = build(parsed.tree);
  return place(parsed.inputs, [root], false) ?? place(parsed.inputs, [root], true);
}

/** One gate with its switches and a lamp (D-162). */
export function gateAlone(kind: SheetGate, inputs: number): LogicSheet {
  const of = inputNodes(gateInputs(kind, inputs));
  return place(of.length, [{ op: kind, of }], false)!;
}

/**
 * The same gate from NAND gates only, as few as it takes (D-162): two for AND,
 * three for OR, four for XOR. Of more than two inputs, NAND gates as wide do;
 * an XOR is taken two at a time.
 */
export function gateFromNands(kind: SheetGate, inputs: number): LogicSheet {
  const of = inputNodes(gateInputs(kind, inputs));
  const nand = (...from: Node[]): Node => ({ op: 'NAND', of: from });
  const turn = (n: Node) => nand(n, n);
  const xor = (a: Node, b: Node) => {
    const both = nand(a, b);
    return nand(nand(a, both), nand(b, both));
  };
  const parity = (nodes: Node[]): Node => {
    if (nodes.length === 1) return nodes[0]!;
    const half = Math.ceil(nodes.length / 2);
    return xor(parity(nodes.slice(0, half)), parity(nodes.slice(half)));
  };
  const made: Record<SheetGate, () => Node> = {
    BUF: () => turn(turn(of[0]!)),
    NOT: () => turn(of[0]!),
    NAND: () => nand(...of),
    AND: () => turn(nand(...of)),
    OR: () => nand(...of.map(turn)),
    NOR: () => turn(nand(...of.map(turn))),
    XOR: () => parity(of),
    XNOR: () => turn(parity(of)),
  };
  const root = made[kind]();
  return (place(of.length, [root], false) ?? place(of.length, [root], true))!;
}

/** How a puzzle's gates are joined: one; one into another with C; or two into a third. */
export type GateShape = 'one' | 'two' | 'three';

/** Gates of two inputs joined in a shape, with switches and a lamp (D-166). */
export function circuitFromGates(shape: GateShape, gates: readonly SheetGate[]): LogicSheet {
  const of = inputNodes(shape === 'one' ? 2 : shape === 'two' ? 3 : 4);
  const first: Node = { op: gates[0]!, of: [of[0]!, of[1]!] };
  const root: Node =
    shape === 'one'
      ? first
      : shape === 'two'
        ? { op: gates[1]!, of: [first, of[2]!] }
        : { op: gates[2]!, of: [first, { op: gates[1]!, of: [of[2]!, of[3]!] }] };
  return place(of.length, [root], false)!;
}

/** How many inputs a gate has when this many are asked for: one, or two to four. */
export const gateInputs = (kind: SheetGate, asked: number) =>
  kind === 'NOT' || kind === 'BUF' ? 1 : Math.max(2, Math.min(4, Math.round(asked)));

const inputNodes = (count: number): Node[] =>
  Array.from({ length: count }, (_, index) => ({ op: 'in', index }));

/** How many gates a circuit uses: everything but its switches, constants and lamps. */
export function gateCount(sheet: LogicSheet): number {
  return sheet.elements.filter(
    (e) => e.kind !== 'input' && e.kind !== 'output' && e.kind !== 'const',
  ).length;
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
