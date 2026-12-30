import { simplestTerms, type SumTerm } from './sheet';
import { expressionValue, parseExpression, type ExpressionTree } from './sheet-build';

/**
 * Simplifying a Boolean expression the way it is done on paper (D-163): one
 * law at a time, each step saying which. First to a sum of products (constants
 * out, ⊕ written out, De Morgan, brackets multiplied out), then the sum made
 * smaller. The laws alone do not always reach the smallest form; when they
 * stop short, the last step is the K-map's answer, and says so.
 */
export type Law =
  | 'constants' // X·1 = X, X·0 = 0, X + 0 = X, X + 1 = 1
  | 'xor' // X ⊕ Y = X'Y + XY'
  | 'demorgan' // (XY)' = X' + Y', (X + Y)' = X'Y', X'' = X
  | 'distribute' // X(Y + Z) = XY + XZ
  | 'repeat' // XX = X, XX' = 0, X + X = X
  | 'absorb' // X + XY = X
  | 'merge' // XY + XY' = X
  | 'whole' // X + X' = 1
  | 'shorten' // X + X'Y = X + Y
  | 'consensus' // XY + X'Z + YZ = XY + X'Z
  | 'extra' // XY + X'Z = XY + X'Z + YZ: put in, so that others can go
  | 'kmap';

export interface SimplifyStep {
  law: Law;
  /** The whole expression after the step, without "Y =". */
  text: string;
  /** What the law was used on, for laws used in one place: "A'B + AB = B". */
  used?: string;
}

/** A product: `mask` the letters it has, `value` those not turned over (as a K-map's term). */
type Term = Pick<SumTerm, 'mask' | 'value'>;
type Literal = { index: number; not: boolean };
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
/** More products than this are not written out by hand; the K-map answers instead. */
const MOST_PRODUCTS = 24;
/** Nor is a step longer than this, in characters. */
const LONGEST = 160;

/** An expression as it is written on paper, with ' for NOT and no more brackets than it needs. */
export function writeExpression(tree: ExpressionTree): string {
  const strength = { or: 0, xor: 1, and: 2, not: 3, in: 4, const: 4 } as const;
  const inside = (child: ExpressionTree, than: number) => {
    const text = writeExpression(child);
    return strength[child.op] <= than ? `(${text})` : text;
  };
  switch (tree.op) {
    case 'in':
      return LETTERS[tree.index]!;
    case 'const':
      return tree.value ? '1' : '0';
    case 'not':
      return `${tree.of.op === 'not' ? writeExpression(tree.of) : inside(tree.of, 2)}'`;
    case 'and':
      // Figures side by side would read as one number.
      return tree.of
        .map((x) => inside(x, 2))
        .join(tree.of.some((x) => x.op === 'const') ? '·' : '');
    case 'xor':
      return tree.of.map((x) => inside(x, 1)).join(' ⊕ ');
    case 'or':
      return tree.of.map((x) => inside(x, 0)).join(' + ');
  }
}

const ZERO: ExpressionTree = { op: 'const', value: false };
const ONE: ExpressionTree = { op: 'const', value: true };
const not = (of: ExpressionTree): ExpressionTree => ({ op: 'not', of });

/** Rebuilds a tree from the leaves up. */
function rebuild(
  tree: ExpressionTree,
  change: (node: ExpressionTree) => ExpressionTree,
): ExpressionTree {
  if (tree.op === 'not') return change({ op: 'not', of: rebuild(tree.of, change) });
  if (tree.op === 'and' || tree.op === 'or' || tree.op === 'xor')
    return change({ op: tree.op, of: tree.of.map((x) => rebuild(x, change)) });
  return change(tree);
}

const withoutConstants = (tree: ExpressionTree) =>
  rebuild(tree, (node) => {
    if (node.op === 'not' && node.of.op === 'const') return node.of.value ? ZERO : ONE;
    if (node.op !== 'and' && node.op !== 'or' && node.op !== 'xor') return node;
    const rest = node.of.filter((x) => x.op !== 'const');
    const ones = node.of.filter((x) => x.op === 'const' && x.value).length;
    if (rest.length === node.of.length) return node;
    if (node.op === 'and' && ones < node.of.length - rest.length) return ZERO;
    if (node.op === 'or' && ones > 0) return ONE;
    const kept: ExpressionTree =
      rest.length === 0
        ? node.op === 'and'
          ? ONE
          : ZERO
        : rest.length === 1
          ? rest[0]!
          : { op: node.op, of: rest };
    if (node.op !== 'xor' || ones % 2 === 0) return kept;
    return kept.op === 'const' ? ONE : not(kept);
  });

const withoutXor = (tree: ExpressionTree) =>
  rebuild(tree, (node) =>
    node.op !== 'xor'
      ? node
      : node.of.reduce((x, y) => ({
          op: 'or',
          of: [
            { op: 'and', of: [not(x), y] },
            { op: 'and', of: [x, not(y)] },
          ],
        })),
  );

/** Brackets that change nothing left out: (X + Y) + Z is X + Y + Z. */
const flat = (tree: ExpressionTree) =>
  rebuild(tree, (node) =>
    node.op === 'and' || node.op === 'or'
      ? { op: node.op, of: node.of.flatMap((x) => (x.op === node.op ? x.of : [x])) }
      : node,
  );

/** NOT only on single letters. */
function inward(tree: ExpressionTree, turned = false): ExpressionTree {
  if (tree.op === 'not') return inward(tree.of, !turned);
  if (tree.op === 'and' || tree.op === 'or') {
    const op = turned ? (tree.op === 'and' ? 'or' : 'and') : tree.op;
    return { op, of: tree.of.map((x) => inward(x, turned)) };
  }
  return turned ? not(tree) : tree;
}

/** The products a tree of letters, AND and OR multiplies out to; null when there are too many. */
function products(tree: ExpressionTree): Literal[][] | null {
  if (tree.op === 'in') return [[{ index: tree.index, not: false }]];
  if (tree.op === 'not' && tree.of.op === 'in') return [[{ index: tree.of.index, not: true }]];
  if (tree.op !== 'and' && tree.op !== 'or') return null;
  let all: Literal[][] | null = tree.op === 'and' ? [[]] : [];
  for (const child of tree.of) {
    const more = products(child);
    if (!more || !all) return null;
    all = tree.op === 'or' ? [...all, ...more] : all.flatMap((a) => more.map((b) => [...a, ...b]));
    if (all.length > MOST_PRODUCTS) return null;
  }
  return all.map((product) =>
    [...product].sort((a, b) => a.index - b.index || Number(a.not) - Number(b.not)),
  );
}
const writeProducts = (all: Literal[][]) =>
  all.map((p) => p.map((l) => LETTERS[l.index]! + (l.not ? "'" : '')).join('')).join(' + ');

/** A sum of products as terms: those that are never 1 and those said twice left out. */
function toTerms(all: Literal[][], inputs: number): Term[] {
  const terms: Term[] = [];
  for (const product of all) {
    let mask = 0;
    let value = 0;
    let never = false;
    for (const literal of product) {
      const bit = 1 << (inputs - 1 - literal.index);
      if (mask & bit && Boolean(value & bit) === literal.not) never = true;
      mask |= bit;
      if (!literal.not) value |= bit;
    }
    if (!never && !terms.some((t) => t.mask === mask && t.value === value))
      terms.push({ mask, value });
  }
  return terms;
}

function writeTerm({ mask, value }: Term, inputs: number): string {
  let text = '';
  for (let i = 0; i < inputs; i++) {
    const bit = 1 << (inputs - 1 - i);
    if (mask & bit) text += LETTERS[i]! + (value & bit ? '' : "'");
  }
  return text || '1';
}
const writeTerms = (terms: readonly Term[], inputs: number) =>
  terms.map((term) => writeTerm(term, inputs)).join(' + ') || '0';

const bitCount = (n: number) => n.toString(2).replaceAll('0', '').length;
/** True when every row of `small` is one of `big`'s. */
const covers = (big: Term, small: Term) =>
  (big.mask & small.mask) === big.mask && (small.value & big.mask) === big.value;
const cost = (terms: readonly Term[]) =>
  terms.length * 100 + terms.reduce((sum, term) => sum + bitCount(term.mask), 0);

/** The product two others make between them, where one has a letter and the other its opposite. */
function between(a: Term, b: Term): Term | null {
  const differ = a.mask & b.mask & (a.value ^ b.value);
  if (bitCount(differ) !== 1) return null;
  return { mask: (a.mask | b.mask) & ~differ, value: (a.value | b.value) & ~differ };
}
const same = (a: Term, b: Term) => a.mask === b.mask && a.value === b.value;

/** One law used in one place of a sum of products, the one that helps most; null when none does. */
function shorten(
  terms: readonly Term[],
  inputs: number,
  /** The simplest form's products: never taken out as said already by two others. */
  wanted: readonly Term[],
): { terms: Term[]; law: Law; used: string } | null {
  const write = (list: readonly Term[]) => writeTerms(list, inputs);
  for (const big of terms) {
    const inside = terms.filter((t) => t !== big && covers(big, t));
    if (inside.length > 0) {
      const taken = terms.filter((t) => t === big || inside.includes(t));
      return {
        terms: terms.filter((t) => !inside.includes(t)),
        law: big.mask === 0 ? 'constants' : 'absorb',
        used: `${write(taken)} = ${write([big])}`,
      };
    }
  }
  let best: { terms: Term[]; law: Law; used: string } | null = null;
  const offer = (next: Term[], law: Law, used: string) => {
    if (!best || cost(next) < cost(best.terms)) best = { terms: next, law, used };
  };
  for (const [i, a] of terms.entries())
    for (const [j, b] of terms.entries()) {
      if (i === j) continue;
      // A letter that a has one way up and b the other, b having nothing else that a lacks.
      const differ = a.mask & b.mask & (a.value ^ b.value);
      if (bitCount(differ) !== 1 || (b.mask & a.mask) !== b.mask) continue;
      const shorter = { mask: a.mask & ~differ, value: a.value & ~differ };
      if (a.mask === b.mask) {
        if (i > j) continue;
        const next = terms.flatMap((t) => (t === a ? [shorter] : t === b ? [] : [t]));
        offer(
          next,
          shorter.mask === 0 ? 'whole' : 'merge',
          `${write([a, b])} = ${write([shorter])}`,
        );
      } else {
        const pair = i < j ? [a, b] : [b, a];
        offer(
          terms.map((t) => (t === a ? shorter : t)),
          'shorten',
          `${write(pair)} = ${write(pair.map((t) => (t === a ? shorter : t)))}`,
        );
      }
    }
  if (best) return best;
  // A term that two others already make between them.
  for (const extra of terms) {
    if (wanted.some((t) => same(t, extra))) continue;
    for (const a of terms)
      for (const b of terms) {
        if (a === extra || b === extra) continue;
        const middle = between(a, b);
        if (!middle || !covers(middle, extra)) continue;
        const three = terms.filter((t) => t === a || t === b || t === extra);
        return {
          terms: terms.filter((t) => t !== extra),
          law: 'consensus',
          used: `${write(three)} = ${write(three.filter((t) => t !== extra))}`,
        };
      }
  }
  return null;
}

/**
 * When no law makes a sum smaller by itself: a product that two others make
 * between them, put in because with it the laws do get further. The one that
 * gets furthest; null when none does.
 */
function putIn(
  terms: readonly Term[],
  inputs: number,
  wanted: readonly Term[],
): { terms: Term[]; law: Law; used: string } | null {
  let best: { terms: Term[]; law: Law; used: string } | null = null;
  let least = cost(terms);
  for (const [i, a] of terms.entries())
    for (const b of terms.slice(i + 1)) {
      const middle = between(a, b);
      if (!middle || terms.some((t) => covers(t, middle))) continue;
      let after: Term[] = [...terms, middle];
      for (let next; (next = shorten(after, inputs, wanted));) after = next.terms;
      if (cost(after) >= least) continue;
      least = cost(after);
      best = {
        terms: [...terms, middle],
        law: 'extra',
        used: `${writeTerms([a, b], inputs)} = ${writeTerms([a, b, middle], inputs)}`,
      };
    }
  return best;
}

/**
 * The steps from an expression to its simplest sum of products; none when it is
 * that already, null when it cannot be read. Every step is checked against the
 * truth table before it is given. Where writing it out would be longer than
 * anyone would follow, the K-map's answer comes at once.
 */
export function simplifySteps(text: string): SimplifyStep[] | null {
  const parsed = parseExpression(text);
  if (!parsed) return null;
  const { inputs } = parsed;
  const rows = Array.from({ length: 1 << inputs }, (_, row) => row);
  const outputs = rows.map((row) => expressionValue(parsed.tree, inputs, row));
  const best = simplestTerms(inputs, outputs);
  const steps: SimplifyStep[] = [];
  let shown = writeExpression(flat(parsed.tree));
  /** False when the step is not one to show: too long, or (never, it is hoped) wrong. */
  const say = (law: Law, next: string, used?: string): boolean => {
    if (next === shown) return true;
    const read = next.length <= LONGEST ? parseExpression(next) : null;
    if (!read || rows.some((row) => expressionValue(read.tree, inputs, row) !== outputs[row]))
      return false;
    shown = next;
    steps.push({ law, text: next, ...(used ? { used } : {}) });
    return true;
  };
  const byKmap = () => {
    const next = writeTerms(best, inputs);
    if (next !== shown) steps.push({ law: 'kmap', text: next });
    return steps;
  };

  let tree = flat(withoutConstants(parsed.tree));
  if (!say('constants', writeExpression(tree))) return byKmap();
  if (tree.op === 'const') return steps;
  tree = flat(withoutXor(tree));
  if (!say('xor', writeExpression(tree))) return byKmap();
  tree = flat(inward(tree));
  if (!say('demorgan', writeExpression(tree))) return byKmap();
  const all = products(tree);
  if (!all || !say('distribute', writeProducts(all))) return byKmap();
  let terms = toTerms(all, inputs);
  if (!say('repeat', writeTerms(terms, inputs))) return byKmap();
  while (cost(terms) > cost(best)) {
    const next = shorten(terms, inputs, best) ?? putIn(terms, inputs, best);
    if (!next || !say(next.law, writeTerms(next.terms, inputs), next.used)) return byKmap();
    terms = next.terms;
  }
  return steps;
}
