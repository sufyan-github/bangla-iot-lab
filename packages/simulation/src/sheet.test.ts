import {
  addSheetElement,
  connectBus,
  connectSheet,
  copyFromSheet,
  emptySheet,
  isLogicSheet,
  blockAsSheet,
  makeBlock,
  moveSheetElement,
  moveSheetElements,
  pasteIntoSheet,
  removeFromSheet,
  removeBlock,
  removeManyFromSheet,
  setSheetDelay,
  setSheetElement,
  sheetName,
  updateBlock,
  CD4511_DIGITS,
  pinGroupOf,
  setSheetLarge,
  setSheetStrict,
  setSheetVectors,
  sevenSegmentDigit,
  sheetPorts,
  type LogicSheet,
  type SheetEdit,
  type SheetKind,
} from '@banglalab/shared';
import { describe, expect, it } from 'vitest';
import {
  evaluateSheet,
  runTestVectors,
  sheetShownValues,
  sheetTruthTable,
  simplestCover,
  simplestProduct,
  simplestSum,
  simplestTerms,
  type SheetState,
} from './sheet';

/** Applies edits that must succeed. */
const ok = (edit: SheetEdit): LogicSheet => {
  if (!edit.ok) throw new Error(edit.error);
  return edit.sheet;
};
/** A sheet with these elements in a row, and these wires. */
function build(kinds: SheetKind[], wires: [string, string][]): LogicSheet {
  let sheet = emptySheet();
  kinds.forEach((kind, i) => (sheet = ok(addSheetElement(sheet, kind, 4 * i, 0))));
  for (const [a, b] of wires) sheet = ok(connectSheet(sheet, a, b));
  return sheet;
}

describe('editing a logic sheet', () => {
  it('names elements by kind, and keeps them apart', () => {
    let sheet = ok(addSheetElement(emptySheet(), 'input', 0, 0));
    sheet = ok(addSheetElement(sheet, 'AND', 5, 0));
    sheet = ok(addSheetElement(sheet, 'output', 10, 0));
    expect(sheet.elements.map((e) => e.id)).toEqual(['IN1', 'G1', 'OUT1']);
    expect(addSheetElement(sheet, 'OR', 6, 1)).toEqual({ ok: false, error: 'taken' });
    expect(moveSheetElement(sheet, 'G1', 1, 1)).toEqual({ ok: false, error: 'taken' });
    expect(isLogicSheet(sheet)).toBe(true);
  });

  it('wires an output to an input, whichever is given first, and only once to an input', () => {
    let sheet = build(['input', 'input', 'AND'], []);
    sheet = ok(connectSheet(sheet, 'G1.a', 'IN1.q'));
    expect(sheet.wires).toEqual([{ id: 'N1', from: 'IN1.q', to: 'G1.a' }]);
    expect(connectSheet(sheet, 'IN2.q', 'G1.a')).toEqual({ ok: false, error: 'input-taken' });
    expect(connectSheet(sheet, 'IN1.q', 'IN2.q')).toEqual({ ok: false, error: 'not-input' });
    // Taking an element away takes its wires too.
    sheet = ok(removeFromSheet(sheet, 'IN1'));
    expect(sheet.wires).toEqual([]);
    expect(isLogicSheet({ ...sheet, wires: [{ id: 'N1', from: 'G1.a', to: 'G1.y' }] })).toBe(false);
  });
});

describe('working out a logic sheet', () => {
  it('every gate follows its truth table', () => {
    const expected: Record<string, boolean[]> = {
      AND: [false, false, false, true],
      OR: [false, true, true, true],
      NAND: [true, true, true, false],
      NOR: [true, false, false, false],
      XOR: [false, true, true, false],
    };
    for (const [gate, outputs] of Object.entries(expected)) {
      const sheet = build(
        ['input', 'input', gate as SheetKind, 'output'],
        [
          ['IN1.q', 'G1.a'],
          ['IN2.q', 'G1.b'],
          ['G1.y', 'OUT1.a'],
        ],
      );
      expect(
        sheetTruthTable(sheet)!.rows.map((row) => row.outputs[0]),
        gate,
      ).toEqual(outputs);
    }
    const not = build(
      ['input', 'NOT', 'output'],
      [
        ['IN1.q', 'G1.a'],
        ['G1.y', 'OUT1.a'],
      ],
    );
    expect(sheetTruthTable(not)!.rows.map((row) => row.outputs[0])).toEqual([true, false]);
  });

  it('reads an input joined to nothing as LOW, and says so', () => {
    const sheet = build(
      ['input', 'OR', 'output'],
      [
        ['IN1.q', 'G1.a'],
        ['G1.y', 'OUT1.a'],
      ],
    );
    const state = evaluateSheet(sheet, 0);
    expect(state.floating).toEqual(['G1.b']);
    expect(state.levels['OUT1.a']).toBe(false);
  });

  it('a NOT gate on its own output never settles', () => {
    expect(evaluateSheet(build(['NOT'], [['G1.y', 'G1.a']]), 0).unsettled).toBe(true);
  });

  it('two NOR gates make a latch that remembers', () => {
    // Set (IN1) and reset (IN2) into a ring of two NOR gates; Q is G2's output.
    let sheet = build(
      ['input', 'input', 'NOR', 'NOR', 'output'],
      [
        ['IN2.q', 'G1.a'],
        ['G2.y', 'G1.b'],
        ['IN1.q', 'G2.a'],
        ['G1.y', 'G2.b'],
        ['G1.y', 'OUT1.a'],
      ],
    );
    const q = (state: SheetState) => state.levels['G1.y'];
    let state = evaluateSheet(ok(setSheetElement(sheet, 'IN1', { on: true })), 0);
    expect(q(state)).toBe(true);
    // Set let go: Q stays.
    state = evaluateSheet(sheet, 0, state);
    expect(q(state)).toBe(true);
    sheet = ok(setSheetElement(sheet, 'IN2', { on: true }));
    state = evaluateSheet(sheet, 0, state);
    expect(q(state)).toBe(false);
  });

  it('a clock and two flip-flops make a ripple counter, 0 to 3', () => {
    // Each flip-flop's Q̄ to its own D; the clock to FF1, FF1's Q̄ to FF2's clock.
    const sheet = build(
      ['clock', 'DFF', 'DFF'],
      [
        ['CLK1.q', 'FF1.clk'],
        ['FF1.nq', 'FF1.d'],
        ['FF1.nq', 'FF2.clk'],
        ['FF2.nq', 'FF2.d'],
      ],
    );
    let state: SheetState | undefined;
    const counts: number[] = [];
    // 1 Hz: LOW for the first half second, HIGH for the second; look every half second.
    for (let t = 0; t <= 4000; t += 250) {
      state = evaluateSheet(sheet, t, state);
      if (t % 1000 === 750) {
        counts.push((state.memory.FF1 ? 1 : 0) + (state.memory.FF2 ? 2 : 0));
      }
    }
    expect(counts).toEqual([1, 2, 3, 0]);
  });

  it('has no truth table while it has flip-flops or a clock', () => {
    expect(sheetTruthTable(build(['input', 'DFF', 'output'], [['IN1.q', 'FF1.d']]))).toBeNull();
  });
});

describe('logic sheet, part 2', () => {
  const outputsOf = (sheet: LogicSheet) => sheetTruthTable(sheet)!.rows.map((row) => row.outputs);

  it('a gate takes three or four inputs, and its spare wires go when it takes fewer', () => {
    let sheet = build(['input', 'input', 'input', 'AND', 'output'], []);
    sheet = ok(setSheetElement(sheet, 'G1', { inputs: 3 }));
    for (const [a, b] of [
      ['IN1.q', 'G1.a'],
      ['IN2.q', 'G1.b'],
      ['IN3.q', 'G1.c'],
      ['G1.y', 'OUT1.a'],
    ] as const)
      sheet = ok(connectSheet(sheet, a, b));
    expect(outputsOf(sheet).map(([y]) => y)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      true,
    ]);
    sheet = ok(setSheetElement(sheet, 'G1', { inputs: 2 }));
    expect(sheet.wires.some((w) => w.to === 'G1.c')).toBe(false);
  });

  it('a multiplexer passes A, or B when SEL is HIGH; a full adder adds three bits', () => {
    const mux = build(
      ['input', 'input', 'input', 'MUX', 'output'],
      [
        ['IN1.q', 'MX1.a'],
        ['IN2.q', 'MX1.b'],
        ['IN3.q', 'MX1.sel'],
        ['MX1.y', 'OUT1.a'],
      ],
    );
    // Rows are A, B, SEL from the most significant.
    expect(outputsOf(mux).map(([y]) => y)).toEqual([
      false,
      false,
      false,
      true,
      true,
      false,
      true,
      true,
    ]);
    const adder = build(
      ['input', 'input', 'input', 'FA', 'output', 'output'],
      [
        ['IN1.q', 'FA1.a'],
        ['IN2.q', 'FA1.b'],
        ['IN3.q', 'FA1.cin'],
        ['FA1.s', 'OUT1.a'],
        ['FA1.cout', 'OUT2.a'],
      ],
    );
    outputsOf(adder).forEach(([sum, carry], row) => {
      const total = (row & 1) + ((row >> 1) & 1) + ((row >> 2) & 1);
      expect([sum, carry]).toEqual([total % 2 === 1, total >= 2]);
    });
  });

  it('JK and T flip-flops follow their function tables', () => {
    // J and K from switches; the clock from a third switch, turned on and off by hand.
    let sheet = build(
      ['input', 'input', 'input', 'JKFF'],
      [
        ['IN1.q', 'FF1.j'],
        ['IN2.q', 'FF1.clk'],
        ['IN3.q', 'FF1.k'],
      ],
    );
    let state = evaluateSheet(sheet, 0);
    const pulse = (j: boolean, k: boolean) => {
      sheet = ok(setSheetElement(sheet, 'IN1', { on: j }));
      sheet = ok(setSheetElement(sheet, 'IN3', { on: k }));
      state = evaluateSheet(ok(setSheetElement(sheet, 'IN2', { on: true })), 0, state);
      state = evaluateSheet(ok(setSheetElement(sheet, 'IN2', { on: false })), 0, state);
      return state.memory.FF1;
    };
    expect(pulse(true, false)).toBe(true); // set
    expect(pulse(false, false)).toBe(true); // keep
    expect(pulse(true, true)).toBe(false); // turn over
    expect(pulse(true, true)).toBe(true);
    expect(pulse(false, true)).toBe(false); // clear

    let t = build(
      ['input', 'input', 'TFF'],
      [
        ['IN1.q', 'FF1.t'],
        ['IN2.q', 'FF1.clk'],
      ],
    );
    let tState = evaluateSheet(t, 0);
    const tick = () => {
      tState = evaluateSheet(ok(setSheetElement(t, 'IN2', { on: true })), 0, tState);
      tState = evaluateSheet(ok(setSheetElement(t, 'IN2', { on: false })), 0, tState);
      return tState.memory.FF1;
    };
    expect(tick()).toBe(false); // T LOW: keeps
    t = ok(setSheetElement(t, 'IN1', { on: true }));
    expect(tick()).toBe(true);
    expect(tick()).toBe(false);
  });

  it('an element can be given a name, which can be taken away again', () => {
    let sheet = build(['input'], []);
    sheet = ok(setSheetElement(sheet, 'IN1', { label: '  Carry   in ' }));
    expect(sheet.elements[0]!.label).toBe('Carry in');
    expect(sheetName(sheet.elements[0]!)).toBe('Carry in');
    expect(isLogicSheet(sheet)).toBe(true);
    // Long names are cut to twelve characters.
    sheet = ok(setSheetElement(sheet, 'IN1', { label: 'a very long name indeed' }));
    expect(sheet.elements[0]!.label).toBe('a very long');
    sheet = ok(setSheetElement(sheet, 'IN1', { label: ' ' }));
    expect(sheet.elements[0]!.label).toBeUndefined();
    expect(sheetName(sheet.elements[0]!)).toBe('IN1');
  });

  it('a sheet whose hex digit is wired can be kept and opened again', () => {
    // Its ports are d0 to d3: a port name may end in a number.
    const sheet = build(['input', 'HEX'], [['IN1.q', 'HEX1.d0']]);
    expect(isLogicSheet(sheet)).toBe(true);
    expect(isLogicSheet(JSON.parse(JSON.stringify(sheet)))).toBe(true);
  });

  it('finds the simplest sum of products', () => {
    const table = (f: (a: boolean, b: boolean, c: boolean) => boolean) =>
      Array.from({ length: 8 }, (_, row) => f((row & 4) > 0, (row & 2) > 0, (row & 1) > 0));
    expect(simplestSum(2, [false, false, false, true])).toBe('A·B');
    expect(simplestSum(2, [false, true, true, true])).toMatch(/^(A \+ B|B \+ A)$/);
    expect(simplestSum(2, [false, true, true, false])).toMatch(/A̅·B|A·B̅/);
    expect(simplestSum(2, [false, false, false, false])).toBe('0');
    expect(simplestSum(2, [true, true, true, true])).toBe('1');
    // The full adder's carry: the majority of three.
    const carry = simplestSum(
      3,
      table((a, b, c) => (a && b) || (a && c) || (b && c)),
    );
    expect(carry.split(' + ').sort()).toEqual(['A·B', 'A·C', 'B·C']);
    // A·B + A·B̄ is just A.
    expect(
      simplestSum(
        3,
        table((a) => a),
      ),
    ).toBe('A');
  });
});

describe('logic sheet, part 3: several at once', () => {
  // A half adder: A and B into an XOR (sum) and an AND (carry).
  const halfAdder = () =>
    build(
      ['input', 'input', 'XOR', 'AND', 'output', 'output'],
      [
        ['IN1.q', 'G1.a'],
        ['IN2.q', 'G1.b'],
        ['IN1.q', 'G2.a'],
        ['IN2.q', 'G2.b'],
        ['G1.y', 'OUT1.a'],
        ['G2.y', 'OUT2.a'],
      ],
    );

  it('copies elements with the wires between them, and pastes them with new ids', () => {
    const sheet = halfAdder();
    const clip = copyFromSheet(sheet, ['G1', 'G2', 'OUT1']);
    // Wires from the switches are left behind; the one from G1 to OUT1 comes.
    expect(clip.wires.map((w) => `${w.from}>${w.to}`)).toEqual(['G1.y>OUT1.a']);
    const pasted = pasteIntoSheet(sheet, clip, 0, 4);
    if (!pasted.ok) throw new Error(pasted.error);
    expect(pasted.ids).toEqual(['G3', 'G4', 'OUT3']);
    expect(pasted.sheet.wires.at(-1)).toMatchObject({ from: 'G3.y', to: 'OUT3.a' });
    expect(pasted.sheet.elements.find((e) => e.id === 'G3')).toMatchObject({ kind: 'XOR', y: 4 });
    expect(isLogicSheet(pasted.sheet)).toBe(true);
  });

  it('pastes further along when the place is taken, and refuses when nothing fits', () => {
    const sheet = halfAdder();
    // Straight on top of the originals is taken, so it goes one step further each time.
    const pasted = ok(pasteIntoSheet(sheet, copyFromSheet(sheet, ['IN1']), 0, 0));
    const copy = pasted.elements.at(-1)!;
    expect(copy.id).toBe('IN3');
    expect(copy.x).toBeGreaterThan(0);
    const all = copyFromSheet(
      sheet,
      sheet.elements.map((e) => e.id),
    );
    expect(pasteIntoSheet(sheet, all, 40, 0)).toEqual({ ok: false, error: 'taken' });
  });

  it('takes several away with their wires, and moves several together', () => {
    const sheet = halfAdder();
    const fewer = ok(removeManyFromSheet(sheet, ['G1', 'OUT1']));
    expect(fewer.elements.map((e) => e.id)).toEqual(['IN1', 'IN2', 'G2', 'OUT2']);
    expect(fewer.wires).toHaveLength(3);
    const moved = ok(moveSheetElements(sheet, ['IN1', 'IN2'], 0, 5));
    expect(moved.elements.filter((e) => e.kind === 'input').map((e) => e.y)).toEqual([5, 5]);
    // Not onto another element, and not off the sheet.
    expect(moveSheetElements(sheet, ['IN1'], 4, 0)).toEqual({ ok: false, error: 'taken' });
    expect(moveSheetElements(sheet, ['IN1'], -1, 0)).toEqual({ ok: false, error: 'taken' });
  });
});

describe('logic sheet, part 3: blocks that decode, count and store', () => {
  /** Turns switches on or off by id, then works the sheet out from the state before. */
  const step = (sheet: LogicSheet, before: SheetState | undefined, on: Record<string, boolean>) => {
    let next = sheet;
    for (const [id, value] of Object.entries(on))
      next = ok(setSheetElement(next, id, { on: value }));
    return { sheet: next, state: evaluateSheet(next, 0, before) };
  };
  /** A rising clock edge from switch `clk`: LOW, then HIGH. */
  const pulse = (
    sheet: LogicSheet,
    state: SheetState,
    clk: string,
    on: Record<string, boolean> = {},
  ) => {
    const low = step(sheet, state, { ...on, [clk]: false });
    return step(low.sheet, low.state, { [clk]: true });
  };
  const word = (state: SheetState, id: string) =>
    [0, 1, 2, 3].reduce((sum, bit) => sum + (state.levels[`${id}.q${bit}`] ? 1 << bit : 0), 0);

  it('a decoder lights the one output its address names, and has a truth table', () => {
    const sheet = build(
      ['input', 'input', 'DEC', 'output', 'output', 'output', 'output'],
      [
        ['IN1.q', 'DEC1.a0'],
        ['IN2.q', 'DEC1.a1'],
        ['DEC1.y0', 'OUT1.a'],
        ['DEC1.y1', 'OUT2.a'],
        ['DEC1.y2', 'OUT3.a'],
        ['DEC1.y3', 'OUT4.a'],
      ],
    );
    expect(isLogicSheet(sheet)).toBe(true);
    const table = sheetTruthTable(sheet)!;
    // Rows in the order IN1 IN2 = 00, 01, 10, 11; IN1 is A0, IN2 is A1.
    expect(table.rows.map((row) => row.outputs.map(Number).join(''))).toEqual([
      '1000',
      '0010',
      '0100',
      '0001',
    ]);
  });

  it('a counter counts rising edges, wraps after 15 with CO high at 15, and clears', () => {
    const sheet = build(
      ['input', 'input', 'CNT'],
      [
        ['IN1.q', 'CNT1.clk'],
        ['IN2.q', 'CNT1.clr'],
      ],
    );
    let { sheet: s, state } = step(sheet, undefined, {});
    for (let n = 1; n <= 15; n++) ({ sheet: s, state } = pulse(s, state, 'IN1'));
    expect(word(state, 'CNT1')).toBe(15);
    expect(state.levels['CNT1.co']).toBe(true);
    ({ sheet: s, state } = pulse(s, state, 'IN1'));
    expect(word(state, 'CNT1')).toBe(0);
    expect(state.levels['CNT1.co']).toBe(false);
    ({ sheet: s, state } = pulse(s, state, 'IN1'));
    ({ sheet: s, state } = pulse(s, state, 'IN1'));
    expect(word(state, 'CNT1')).toBe(2);
    // CLR is taken at the edge, not before.
    ({ sheet: s, state } = step(s, state, { IN2: true }));
    expect(word(state, 'CNT1')).toBe(2);
    ({ sheet: s, state } = pulse(s, state, 'IN1'));
    expect(word(state, 'CNT1')).toBe(0);
    // A sheet with a counter has no truth table: what it shows depends on before.
    expect(sheetTruthTable(s)).toBeNull();
  });

  it('a register takes its inputs on the edge and holds them after', () => {
    const sheet = build(
      ['input', 'input', 'input', 'REG'],
      [
        ['IN1.q', 'REG1.d0'],
        ['IN2.q', 'REG1.d2'],
        ['IN3.q', 'REG1.clk'],
      ],
    );
    let { sheet: s, state } = step(sheet, undefined, { IN1: true, IN2: true });
    expect(word(state, 'REG1')).toBe(0);
    ({ sheet: s, state } = pulse(s, state, 'IN3'));
    expect(word(state, 'REG1')).toBe(5);
    ({ state } = step(s, state, { IN1: false, IN2: false }));
    expect(word(state, 'REG1')).toBe(5);
  });

  it('a RAM shows the word at its address, and writes only with WE high on an edge', () => {
    // A0 from IN1, D1 from IN2, WE from IN3, the clock from IN4; the rest LOW.
    const sheet = build(
      ['input', 'input', 'input', 'input', 'RAM'],
      [
        ['IN1.q', 'RAM1.a0'],
        ['IN2.q', 'RAM1.d1'],
        ['IN3.q', 'RAM1.we'],
        ['IN4.q', 'RAM1.clk'],
      ],
    );
    let { sheet: s, state } = step(sheet, undefined, { IN2: true });
    // WE LOW: the edge writes nothing.
    ({ sheet: s, state } = pulse(s, state, 'IN4'));
    expect(state.store.RAM1).toEqual(new Array(16).fill(0));
    // WE HIGH at address 1: 2 is written there.
    ({ sheet: s, state } = pulse(s, state, 'IN4', { IN1: true, IN3: true }));
    expect(state.store.RAM1![1]).toBe(2);
    expect(word(state, 'RAM1')).toBe(2);
    // Address 0 still holds 0; back at 1 the word is still there.
    ({ sheet: s, state } = step(s, state, { IN1: false, IN3: false }));
    expect(word(state, 'RAM1')).toBe(0);
    ({ state } = step(s, state, { IN1: true }));
    expect(word(state, 'RAM1')).toBe(2);
  });

  it('blocks take more room than gates, and nothing may sit on them', () => {
    const sheet = ok(addSheetElement(emptySheet(), 'RAM', 0, 0));
    expect(sheet.elements[0]).toMatchObject({ id: 'RAM1', x: 0, y: 0 });
    // The RAM is 4 wide and 9 high: a gate at (2, 6) would sit on it, one at (4, 6) does not.
    expect(addSheetElement(sheet, 'AND', 2, 6)).toEqual({ ok: false, error: 'taken' });
    expect(ok(addSheetElement(sheet, 'AND', 4, 6)).elements).toHaveLength(2);
    // Near the bottom edge it is moved up to fit.
    const low = ok(addSheetElement(emptySheet(), 'RAM', 10, 23));
    expect(low.elements[0]!.y).toBe(15);
  });
});

describe('the groups behind the simplest sum', () => {
  it('gives each term with the inputs it fixes, as a K-map groups them', () => {
    // Majority of three: HIGH when at least two of A, B, C are.
    const majority = [0, 0, 0, 1, 0, 1, 1, 1].map(Boolean);
    const terms = simplestTerms(3, majority);
    expect(terms.map((t) => t.text).sort()).toEqual(['A·B', 'A·C', 'B·C']);
    // A·B fixes A (bit 2) and B (bit 1), both HIGH, and covers rows 6 and 7.
    const ab = terms.find((t) => t.text === 'A·B')!;
    expect(ab).toMatchObject({ mask: 0b110, value: 0b110 });
    expect([0, 1, 2, 3, 4, 5, 6, 7].filter((row) => (row & ab.mask) === ab.value)).toEqual([6, 7]);
    expect(simplestSum(3, majority)).toBe(terms.map((t) => t.text).join(' + '));
  });

  it('has no terms when the output is never HIGH, and one that fixes nothing when always', () => {
    expect(simplestTerms(2, [false, false, false, false])).toEqual([]);
    expect(simplestTerms(2, [true, true, true, true])).toEqual([{ mask: 0, value: 0, text: '1' }]);
  });
});

describe('logic sheet, part 3: blocks made from a sheet', () => {
  /** A half adder with named switches and lamps, made into block B1. */
  function withHalfAdder(): LogicSheet {
    let sheet = build(
      ['input', 'input', 'XOR', 'AND', 'output', 'output'],
      [
        ['IN1.q', 'G1.a'],
        ['IN2.q', 'G1.b'],
        ['IN1.q', 'G2.a'],
        ['IN2.q', 'G2.b'],
        ['G1.y', 'OUT1.a'],
        ['G2.y', 'OUT2.a'],
      ],
    );
    // Put B under A, and Carry under Sum, so the ports come in that order.
    sheet = ok(moveSheetElement(sheet, 'IN2', 0, 4));
    sheet = ok(moveSheetElement(sheet, 'OUT2', 20, 4));
    for (const [id, label] of [
      ['IN1', 'A'],
      ['IN2', 'B'],
      ['OUT1', 'Sum'],
      ['OUT2', 'Carry'],
    ])
      sheet = ok(setSheetElement(sheet, id!, { label }));
    return ok(
      makeBlock(
        sheet,
        sheet.elements.map((e) => e.id),
        'Half add',
      ),
    );
  }
  /** Truth-table rows as strings of their outputs. */
  const outputsOf = (sheet: LogicSheet) =>
    sheetTruthTable(sheet)!.rows.map((row) => row.outputs.map(Number).join(''));

  it('a block takes its inputs from its switches and its outputs from its lamps', () => {
    const sheet = withHalfAdder();
    const block = sheet.blocks![0]!;
    expect(block).toMatchObject({
      id: 'B1',
      name: 'Half add',
      inputs: ['IN1', 'IN2'],
      outputs: ['OUT1', 'OUT2'],
    });
    expect(isLogicSheet(sheet)).toBe(true);
    // The original circuit stays on the sheet.
    expect(sheet.elements).toHaveLength(6);
    // Without a switch or a lamp there is nothing to join it by.
    expect(makeBlock(sheet, ['G1', 'G2'], 'x')).toEqual({ ok: false, error: 'no-pins' });
  });

  it('two half adders and an OR gate make a full adder', () => {
    let sheet = withHalfAdder();
    sheet = { ...sheet, elements: [], wires: [] };
    sheet = ok(addSheetElement(sheet, 'input', 0, 0));
    sheet = ok(addSheetElement(sheet, 'input', 0, 4));
    sheet = ok(addSheetElement(sheet, 'input', 0, 8));
    sheet = ok(addSheetElement(sheet, 'SUB', 6, 0, 'B1'));
    sheet = ok(addSheetElement(sheet, 'SUB', 12, 4, 'B1'));
    sheet = ok(addSheetElement(sheet, 'OR', 18, 8));
    sheet = ok(addSheetElement(sheet, 'output', 24, 0));
    sheet = ok(addSheetElement(sheet, 'output', 24, 8));
    expect(sheet.elements.filter((e) => e.kind === 'SUB').map((e) => e.id)).toEqual(['U1', 'U2']);
    for (const [a, b] of [
      ['IN1.q', 'U1.i1'],
      ['IN2.q', 'U1.i2'],
      ['U1.o1', 'U2.i1'],
      ['IN3.q', 'U2.i2'],
      ['U2.o1', 'OUT1.a'],
      ['U1.o2', 'G1.a'],
      ['U2.o2', 'G1.b'],
      ['G1.y', 'OUT2.a'],
    ])
      sheet = ok(connectSheet(sheet, a!, b!));
    expect(isLogicSheet(sheet)).toBe(true);
    // Sum and carry of A + B + Cin, rows 000 to 111.
    expect(outputsOf(sheet)).toEqual(['00', '10', '10', '01', '10', '01', '01', '11']);
    // A block's ports show the levels inside it.
    const on = ok(
      setSheetElement(ok(setSheetElement(sheet, 'IN1', { on: true })), 'IN2', { on: true }),
    );
    const state = evaluateSheet(on, 0);
    expect(state.levels['U1.o2']).toBe(true);
    expect(state.levels['U1.i1']).toBe(true);
    expect(state.floating).toEqual([]);

    // The full adder becomes a block itself, made with the half adder's.
    const full = ok(
      makeBlock(
        on,
        on.elements.map((e) => e.id),
        'Full add',
      ),
    );
    expect(full.blocks!.map((b) => b.id)).toEqual(['B1', 'B2']);
    let user = { ...full, elements: [], wires: [] } as LogicSheet;
    for (let i = 0; i < 3; i++) user = ok(addSheetElement(user, 'input', 0, 4 * i));
    user = ok(addSheetElement(user, 'SUB', 8, 0, 'B2'));
    user = ok(addSheetElement(user, 'output', 16, 0));
    user = ok(addSheetElement(user, 'output', 16, 4));
    for (const [a, b] of [
      ['IN1.q', 'U1.i1'],
      ['IN2.q', 'U1.i2'],
      ['IN3.q', 'U1.i3'],
      ['U1.o1', 'OUT1.a'],
      ['U1.o2', 'OUT2.a'],
    ])
      user = ok(connectSheet(user, a!, b!));
    expect(isLogicSheet(user)).toBe(true);
    expect(outputsOf(user)).toEqual(['00', '10', '10', '01', '10', '01', '01', '11']);
    // A block in use cannot be forgotten; nor can one another block is made with.
    expect(removeBlock(user, 'B2')).toEqual({ ok: false, error: 'in-use' });
    expect(removeBlock(user, 'B1')).toEqual({ ok: false, error: 'in-use' });
    const cleared = { ...user, elements: [], wires: [] };
    expect(removeBlock(cleared, 'B1')).toEqual({ ok: false, error: 'in-use' });
    expect(ok(removeBlock(ok(removeBlock(cleared, 'B2')), 'B1')).blocks).toBeUndefined();
  });

  it('a block with a flip-flop inside keeps time, and its unjoined inputs are reported', () => {
    // A T flip-flop with T held HIGH by a switch inside: a divide-by-two block.
    let sheet = build(
      ['input', 'input', 'TFF', 'output'],
      [
        ['IN1.q', 'FF1.clk'],
        ['IN2.q', 'FF1.t'],
        ['FF1.q', 'OUT1.a'],
      ],
    );
    sheet = ok(
      makeBlock(
        sheet,
        sheet.elements.map((e) => e.id),
        'Divide',
      ),
    );
    let user = { ...sheet, elements: [], wires: [] } as LogicSheet;
    user = ok(addSheetElement(user, 'input', 0, 0));
    user = ok(addSheetElement(user, 'input', 0, 4));
    user = ok(addSheetElement(user, 'SUB', 6, 0, 'B1'));
    expect(evaluateSheet(user, 0).floating.sort()).toEqual(['U1.i1', 'U1.i2']);
    user = ok(connectSheet(user, 'IN1.q', 'U1.i1'));
    user = ok(connectSheet(user, 'IN2.q', 'U1.i2'));
    user = ok(setSheetElement(user, 'IN2', { on: true }));
    let state = evaluateSheet(user, 0);
    expect(state.floating).toEqual([]);
    for (let edge = 1; edge <= 3; edge++) {
      user = ok(setSheetElement(user, 'IN1', { on: false }));
      state = evaluateSheet(user, 0, state);
      user = ok(setSheetElement(user, 'IN1', { on: true }));
      state = evaluateSheet(user, 0, state);
      expect(state.levels['U1.o1']).toBe(edge % 2 === 1);
    }
    // With a flip-flop inside, the sheet has no truth table.
    expect(sheetTruthTable(user)).toBeNull();
  });

  it('copies a block with its making, into a sheet that does not have it', () => {
    const source = withHalfAdder();
    const placed = ok(addSheetElement(source, 'SUB', 30, 0, 'B1'));
    const clip = copyFromSheet(placed, ['U1']);
    expect(clip.blocks!.map((b) => b.id)).toEqual(['B1']);
    // Into a fresh sheet: the block comes too.
    const fresh = ok(pasteIntoSheet(emptySheet(), clip, 0, 0));
    expect(fresh.blocks!.map((b) => b.name)).toEqual(['Half add']);
    expect(isLogicSheet(fresh)).toBe(true);
    // Into its own sheet again: the same block is used, not a second one.
    const again = ok(pasteIntoSheet(placed, clip, 0, 6));
    expect(again.blocks).toHaveLength(1);
    expect(again.elements.at(-1)).toMatchObject({ kind: 'SUB', block: 'B1' });
  });
});

describe('logic sheet, part 3: buses', () => {
  it('joins a counter to a hex digit with one bus of four wires, smallest bit to smallest', () => {
    let sheet = build(['input', 'CNT', 'HEX'], [['IN1.q', 'CNT1.clk']]);
    // Either group may be given first.
    const joined = connectBus(sheet, 'HEX1.d', 'CNT1.q');
    if (!joined.ok) throw new Error(joined.error);
    sheet = joined.sheet;
    expect(joined.id).toBe('K1');
    expect(sheet.wires.filter((w) => w.bus === 'K1').map((w) => `${w.from}>${w.to}`)).toEqual([
      'CNT1.q0>HEX1.d0',
      'CNT1.q1>HEX1.d1',
      'CNT1.q2>HEX1.d2',
      'CNT1.q3>HEX1.d3',
    ]);
    expect(isLogicSheet(sheet)).toBe(true);
    // Its inputs are taken now; and the whole bus goes at once.
    expect(connectBus(sheet, 'CNT1.q', 'HEX1.d')).toEqual({ ok: false, error: 'input-taken' });
    expect(ok(removeFromSheet(sheet, 'K1')).wires).toHaveLength(1);
  });

  it('joins only groups of the same width, an output group to an input group', () => {
    const sheet = build(['DEC', 'CNT', 'REG'], []);
    // A decoder's two address pins do not fit a counter's four outputs.
    expect(connectBus(sheet, 'CNT1.q', 'DEC1.a')).toEqual({ ok: false, error: 'not-bus' });
    // Two output groups cannot be joined.
    expect(connectBus(sheet, 'CNT1.q', 'REG1.q')).toEqual({ ok: false, error: 'not-bus' });
    expect(ok(connectBus(sheet, 'DEC1.y', 'REG1.d')).wires).toHaveLength(4);
  });

  it('a pasted bus gets a number of its own', () => {
    const sheet = ok(connectBus(build(['CNT', 'HEX'], []), 'CNT1.q', 'HEX1.d'));
    const pasted = ok(pasteIntoSheet(sheet, copyFromSheet(sheet, ['CNT1', 'HEX1']), 0, 6));
    expect([...new Set(pasted.wires.map((w) => w.bus))]).toEqual(['K1', 'K2']);
    expect(isLogicSheet(pasted)).toBe(true);
  });
});

describe('logic sheet, part 4: buses on blocks', () => {
  it('a block with four inputs takes a counter’s four outputs by one bus', () => {
    // A block of four switches straight to four lamps: a 4-bit "buffer".
    let sheet = emptySheet();
    for (let i = 0; i < 4; i++) sheet = ok(addSheetElement(sheet, 'input', 0, 4 * i));
    for (let i = 0; i < 4; i++) sheet = ok(addSheetElement(sheet, 'output', 6, 4 * i));
    for (let i = 1; i <= 4; i++) sheet = ok(connectSheet(sheet, `IN${i}.q`, `OUT${i}.a`));
    sheet = ok(
      makeBlock(
        sheet,
        sheet.elements.map((e) => e.id),
        'Pass',
      ),
    );
    sheet = { ...sheet, elements: [], wires: [] };
    sheet = ok(addSheetElement(sheet, 'CNT', 0, 0));
    sheet = ok(addSheetElement(sheet, 'SUB', 8, 0, 'B1'));
    sheet = ok(addSheetElement(sheet, 'HEX', 16, 0));
    sheet = ok(connectBus(sheet, 'CNT1.q', 'U1.i'));
    sheet = ok(connectBus(sheet, 'U1.o', 'HEX1.d'));
    expect(sheet.wires.filter((w) => w.to.startsWith('U1.'))).toHaveLength(4);
    expect(isLogicSheet(sheet)).toBe(true);
    // A two-input group does not fit a four-pin one.
    const two = ok(addSheetElement(emptySheet(), 'DEC', 0, 0));
    expect(
      connectBus({ ...sheet, elements: [...sheet.elements, ...two.elements] }, 'U1.o', 'DEC1.a'),
    ).toEqual({
      ok: false,
      error: 'not-bus',
    });
  });
});

describe('logic sheet, part 4: changing a block', () => {
  it('a change inside a block reaches every copy, and its pins follow its switches and lamps', () => {
    // A block that is just a NOT gate: one switch in, one lamp out.
    let sheet = build(
      ['input', 'NOT', 'output'],
      [
        ['IN1.q', 'G1.a'],
        ['G1.y', 'OUT1.a'],
      ],
    );
    sheet = ok(
      makeBlock(
        sheet,
        sheet.elements.map((e) => e.id),
        'Invert',
      ),
    );
    sheet = { ...sheet, elements: [], wires: [] };
    sheet = ok(addSheetElement(sheet, 'input', 0, 0));
    sheet = ok(addSheetElement(sheet, 'SUB', 6, 0, 'B1'));
    sheet = ok(addSheetElement(sheet, 'output', 12, 0));
    sheet = ok(connectSheet(sheet, 'IN1.q', 'U1.i1'));
    sheet = ok(connectSheet(sheet, 'U1.o1', 'OUT1.a'));
    expect(evaluateSheet(sheet, 0).levels['OUT1.a']).toBe(true);

    // Opened, the NOT becomes a buffer: the copy follows at once.
    const inside = blockAsSheet(sheet, 'B1')!;
    let changed = ok(removeFromSheet(inside, 'G1'));
    changed = ok(connectSheet(changed, 'IN1.q', 'OUT1.a'));
    sheet = ok(updateBlock(sheet, 'B1', changed));
    expect(evaluateSheet(sheet, 0).levels['OUT1.a']).toBe(false);

    // A second lamp inside gives the block a second output; taking the first
    // switch's lamp away again keeps the wires to pins that are still there.
    changed = ok(addSheetElement(changed, 'output', 6, 6));
    sheet = ok(updateBlock(sheet, 'B1', changed));
    expect(sheet.elements.find((e) => e.id === 'U1')!.pins).toEqual([1, 2]);
    changed = ok(removeFromSheet(changed, 'OUT2'));
    sheet = ok(updateBlock(sheet, 'B1', changed));
    expect(sheet.elements.find((e) => e.id === 'U1')!.pins).toEqual([1, 1]);
    expect(sheet.wires).toHaveLength(2);
    expect(isLogicSheet(sheet)).toBe(true);

    // A block must keep a switch and a lamp.
    expect(updateBlock(sheet, 'B1', ok(removeFromSheet(changed, 'IN1')))).toEqual({
      ok: false,
      error: 'no-pins',
    });
  });
});

describe('logic sheet, part 4: a gate delay', () => {
  it('stepping one gate delay at a time, A AND (NOT A) gives a glitch when A rises', () => {
    let sheet = build(
      ['input', 'NOT', 'AND', 'output'],
      [
        ['IN1.q', 'G1.a'],
        ['IN1.q', 'G2.a'],
        ['G1.y', 'G2.b'],
        ['G2.y', 'OUT1.a'],
      ],
    );
    // Settled at once, the lamp is never lit: A and NOT A are never both HIGH.
    expect(sheetTruthTable(sheet)!.rows.map((row) => row.outputs[0])).toEqual([false, false]);
    let state = evaluateSheet(sheet, 0);
    sheet = ok(setSheetElement(sheet, 'IN1', { on: true }));
    const lamp: boolean[] = [];
    for (let step = 1; step <= 5; step++) {
      state = evaluateSheet(sheet, step * 10, state, { oneStep: true });
      lamp.push(state.levels['OUT1.a'] === true);
    }
    // For one step the AND sees the new A and the NOT's old answer: a glitch, then LOW again.
    expect(lamp).toContain(true);
    expect(lamp.at(-1)).toBe(false);
    expect(lamp.filter(Boolean)).toHaveLength(1);
  });

  it('the delay is kept with the sheet, from a few choices', () => {
    const sheet = build(['input'], []);
    const slow = ok(setSheetDelay(sheet, 20));
    expect(slow.delayMs).toBe(20);
    expect(isLogicSheet(slow)).toBe(true);
    expect(ok(setSheetDelay(slow, 0)).delayMs).toBeUndefined();
    expect(setSheetDelay(sheet, 33).ok).toBe(false);
  });
});

describe('logic sheet, small parts: XNOR, buffer, constant, push button', () => {
  const outputsOf = (sheet: LogicSheet) => sheetTruthTable(sheet)!.rows.map((row) => row.outputs);

  it('XNOR is HIGH when an even number of inputs are, with two to four inputs', () => {
    const two = build(
      ['input', 'input', 'XNOR', 'output'],
      [
        ['IN1.q', 'G1.a'],
        ['IN2.q', 'G1.b'],
        ['G1.y', 'OUT1.a'],
      ],
    );
    expect(outputsOf(two).map(([y]) => y)).toEqual([true, false, false, true]);

    let three = build(['input', 'input', 'input', 'XNOR', 'output'], []);
    three = ok(setSheetElement(three, 'G1', { inputs: 3 }));
    for (const [a, b] of [
      ['IN1.q', 'G1.a'],
      ['IN2.q', 'G1.b'],
      ['IN3.q', 'G1.c'],
      ['G1.y', 'OUT1.a'],
    ] as const)
      three = ok(connectSheet(three, a, b));
    outputsOf(three).forEach(([y], row) => {
      const ones = (row & 1) + ((row >> 1) & 1) + ((row >> 2) & 1);
      expect(y, `row ${row}`).toBe(ones % 2 === 0);
    });
  });

  it('a buffer passes its input on, and takes only one', () => {
    const sheet = build(
      ['input', 'BUF', 'output'],
      [
        ['IN1.q', 'G1.a'],
        ['G1.y', 'OUT1.a'],
      ],
    );
    expect(outputsOf(sheet).map(([y]) => y)).toEqual([false, true]);
    expect(setSheetElement(sheet, 'G1', { inputs: 3 })).toMatchObject({ ok: true });
    expect(ok(setSheetElement(sheet, 'G1', { inputs: 3 })).elements[1]!.inputs).toBeUndefined();
  });

  it('a constant starts as 1, can be changed to 0, and is not an input of the truth table', () => {
    let sheet = build(
      ['input', 'const', 'AND', 'output'],
      [
        ['IN1.q', 'G1.a'],
        ['C1.q', 'G1.b'],
        ['G1.y', 'OUT1.a'],
      ],
    );
    expect(sheet.elements[1]).toMatchObject({ id: 'C1', on: true });
    expect(sheetTruthTable(sheet)!.inputs).toEqual(['IN1']);
    expect(outputsOf(sheet).map(([y]) => y)).toEqual([false, true]);
    sheet = ok(setSheetElement(sheet, 'C1', { on: false }));
    expect(outputsOf(sheet).map(([y]) => y)).toEqual([false, false]);
    expect(isLogicSheet(sheet)).toBe(true);
  });

  it('a push button is LOW until held, starts up, and counts as an input of the truth table', () => {
    const sheet = build(
      ['button', 'input', 'OR', 'output'],
      [
        ['BTN1.q', 'G1.a'],
        ['IN1.q', 'G1.b'],
        ['G1.y', 'OUT1.a'],
      ],
    );
    expect(sheet.elements[0]).toEqual({ id: 'BTN1', kind: 'button', x: 0, y: 0 });
    expect(evaluateSheet(sheet, 0).levels['OUT1.a']).toBe(false);
    // Held: the view works the sheet out with the button's `on` set, never saving it.
    const held = {
      ...sheet,
      elements: sheet.elements.map((e) => (e.id === 'BTN1' ? { ...e, on: true } : e)),
    };
    expect(evaluateSheet(held, 0).levels['OUT1.a']).toBe(true);
    // A switch is not a button: setting `on` on a button through an edit does nothing.
    expect(ok(setSheetElement(sheet, 'BTN1', { on: true })).elements[0]!.on).toBeUndefined();
    expect(sheetTruthTable(sheet)!.inputs).toEqual(['BTN1', 'IN1']);
    expect(outputsOf(sheet).map(([y]) => y)).toEqual([false, true, true, true]);
  });

  it('a push button clocks a flip-flop once each time it is pressed', () => {
    const sheet = build(
      ['button', 'TFF', 'const', 'output'],
      [
        ['BTN1.q', 'FF1.clk'],
        ['C1.q', 'FF1.t'],
        ['FF1.q', 'OUT1.a'],
      ],
    );
    const press = (on: boolean) => ({
      ...sheet,
      elements: sheet.elements.map((e) => (e.id === 'BTN1' ? { ...e, on } : e)),
    });
    let state: SheetState = evaluateSheet(sheet, 0);
    const outs: boolean[] = [];
    for (const on of [true, false, true, false, true]) {
      state = evaluateSheet(press(on), 0, state);
      outs.push(state.levels['OUT1.a']!);
    }
    expect(outs).toEqual([true, true, false, false, true]);
  });
});

describe('logic sheet: the seven-segment display and its decoder', () => {
  /** A decoder fed by four switches (D0 first), its seven outputs bussed to a display. */
  function decoderToDisplay(): LogicSheet {
    let sheet = emptySheet();
    for (let i = 0; i < 4; i++) sheet = ok(addSheetElement(sheet, 'input', 0, i * 4));
    sheet = ok(addSheetElement(sheet, 'BCD7', 6, 0));
    sheet = ok(addSheetElement(sheet, 'SEG7', 14, 0));
    for (let i = 0; i < 4; i++) sheet = ok(connectSheet(sheet, `IN${i + 1}.q`, `BCD1.d${i}`));
    return ok(connectBus(sheet, 'BCD1.s', 'SEG1.s'));
  }
  const showing = (sheet: LogicSheet, code: number) => {
    const set = sheet.elements.reduce(
      (s, e, i) =>
        e.kind === 'input' ? ok(setSheetElement(s, e.id, { on: ((code >> i) & 1) === 1 })) : s,
      sheet,
    );
    const levels = evaluateSheet(set, 0).levels;
    return ['a', 'b', 'c', 'd', 'e', 'f', 'g']
      .filter((segment) => levels[`SEG1.${segment}`])
      .join('');
  };

  it('a decoder lights the digits 0 to 9 as the CD4511 does, and nothing for 10 to 15', () => {
    const sheet = decoderToDisplay();
    // One bus of seven wires, a to g, besides the four from the switches.
    expect(sheet.wires.filter((w) => w.bus)).toHaveLength(7);
    expect(sheet.wires.find((w) => w.to === 'SEG1.g')?.from).toBe('BCD1.g');
    const digits = Array.from({ length: 16 }, (_, code) => showing(sheet, code));
    expect(digits.slice(0, 10)).toEqual([...CD4511_DIGITS]);
    expect(digits.slice(10)).toEqual(['', '', '', '', '', '']);
    digits.slice(0, 10).forEach((lit, digit) => expect(sevenSegmentDigit(lit)).toBe(digit));
    expect(isLogicSheet(sheet)).toBe(true);
  });

  it('reads a display as a digit whichever way 6, 7 and 9 are drawn, and nothing else as one', () => {
    expect(sevenSegmentDigit('gfedca')).toBe(6);
    expect(sevenSegmentDigit('abcf')).toBe(7);
    expect(sevenSegmentDigit('abcdfg')).toBe(9);
    expect(sevenSegmentDigit('')).toBeNull();
    expect(sevenSegmentDigit('ag')).toBeNull();
  });

  it('a display lights each segment, and its dot, from its own input', () => {
    const sheet = build(
      ['input', 'input', 'SEG7'],
      [
        ['IN1.q', 'SEG1.b'],
        ['IN2.q', 'SEG1.dp'],
      ],
    );
    const on = ok(
      setSheetElement(ok(setSheetElement(sheet, 'IN1', { on: true })), 'IN2', { on: true }),
    );
    const levels = evaluateSheet(on, 0).levels;
    expect([levels['SEG1.b'], levels['SEG1.dp'], levels['SEG1.a']]).toEqual([true, true, false]);
    // The dot is not one of the segments a bus joins.
    expect(pinGroupOf(sheet, 'SEG1.s')!.ports).toHaveLength(7);
    // An unjoined segment is reported; the dot, so often unused, is not.
    const lone = evaluateSheet(build(['SEG7'], []), 0).floating;
    expect(lone).toHaveLength(7);
    expect(lone).not.toContain('SEG1.dp');
  });

  it('a counter, a decoder and a display count 0 to 9 and on, by two buses', () => {
    let sheet = emptySheet();
    sheet = ok(addSheetElement(sheet, 'input', 0, 0));
    sheet = ok(addSheetElement(sheet, 'CNT', 4, 0));
    sheet = ok(addSheetElement(sheet, 'BCD7', 10, 0));
    sheet = ok(addSheetElement(sheet, 'SEG7', 16, 0));
    sheet = ok(connectSheet(sheet, 'IN1.q', 'CNT1.clk'));
    sheet = ok(connectBus(sheet, 'CNT1.q', 'BCD1.d'));
    sheet = ok(connectBus(sheet, 'BCD1.s', 'SEG1.s'));
    let state = evaluateSheet(sheet, 0);
    const shown: (number | null)[] = [];
    for (let n = 0; n < 11; n++) {
      const lit = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].filter((s) => state.levels[`SEG1.${s}`]);
      shown.push(sevenSegmentDigit(lit.join('')));
      for (const on of [true, false])
        state = evaluateSheet(ok(setSheetElement(sheet, 'IN1', { on })), 0, state);
    }
    expect(shown).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, null]);
  });
});

/** Sets switches by id, and works the sheet out from where it was. */
function flip(
  sheet: LogicSheet,
  on: Record<string, boolean>,
  before?: SheetState,
): { sheet: LogicSheet; state: SheetState } {
  const set = Object.entries(on).reduce(
    (s, [id, level]) => ok(setSheetElement(s, id, { on: level })),
    sheet,
  );
  return { sheet: set, state: evaluateSheet(set, 0, before) };
}

describe('logic sheet: latches, the SR flip-flop, and PRE and CLR', () => {
  it('an SR latch sets, holds, clears and holds, with both outputs LOW while S and R are', () => {
    let sheet = build(
      ['input', 'input', 'SRL'],
      [
        ['IN1.q', 'L1.s'],
        ['IN2.q', 'L1.r'],
      ],
    );
    let state = evaluateSheet(sheet, 0);
    const seen: [boolean, boolean][] = [];
    for (const [s, r] of [
      [true, false],
      [false, false],
      [false, true],
      [false, false],
      [true, true],
    ] as const) {
      ({ sheet, state } = flip(sheet, { IN1: s, IN2: r }, state));
      seen.push([state.levels['L1.q']!, state.levels['L1.nq']!]);
    }
    expect(seen).toEqual([
      [true, false],
      [true, false],
      [false, true],
      [false, true],
      [false, false],
    ]);
    // It remembers, so the sheet has no truth table.
    expect(sheetTruthTable(build(['input', 'SRL', 'output'], [['L1.q', 'OUT1.a']]))).toBeNull();
  });

  it('a gated D latch follows D while EN is HIGH and holds while it is LOW', () => {
    let sheet = build(
      ['input', 'input', 'DL'],
      [
        ['IN1.q', 'L1.d'],
        ['IN2.q', 'L1.en'],
      ],
    );
    let state = evaluateSheet(sheet, 0);
    const q: boolean[] = [];
    for (const [d, en] of [
      [true, false],
      [true, true],
      [false, true],
      [true, true],
      [true, false],
      [false, false],
    ] as const) {
      ({ sheet, state } = flip(sheet, { IN1: d, IN2: en }, state));
      q.push(state.levels['L1.q']!);
    }
    expect(q).toEqual([false, true, false, true, true, true]);
  });

  it('a clocked SR flip-flop changes only on the rising edge, and keeps Q when S and R are both HIGH', () => {
    let sheet = build(
      ['input', 'input', 'input', 'SRFF'],
      [
        ['IN1.q', 'FF1.s'],
        ['IN2.q', 'FF1.clk'],
        ['IN3.q', 'FF1.r'],
      ],
    );
    let state = evaluateSheet(sheet, 0);
    const pulse = (s: boolean, r: boolean) => {
      ({ sheet, state } = flip(sheet, { IN1: s, IN3: r }, state));
      const before = state.levels['FF1.q']!;
      ({ sheet, state } = flip(sheet, { IN2: true }, state));
      ({ sheet, state } = flip(sheet, { IN2: false }, state));
      return [before, state.levels['FF1.q']!];
    };
    expect(pulse(true, false)).toEqual([false, true]);
    expect(pulse(false, false)).toEqual([true, true]);
    expect(pulse(true, true)).toEqual([true, true]);
    expect(pulse(false, true)).toEqual([true, false]);
  });

  it('PRE and CLR set and clear a flip-flop at once, and the clock is not heeded while they do', () => {
    let sheet = build(['input', 'input', 'input', 'input', 'DFF'], []);
    sheet = ok(setSheetElement(sheet, 'FF1', { preset: true }));
    // PRE on top, CLR at the bottom, and the flip-flop taller so each pin has its grid line.
    expect(sheet.elements[4]).toMatchObject({ preset: true });
    for (const [a, b] of [
      ['IN1.q', 'FF1.d'],
      ['IN2.q', 'FF1.clk'],
      ['IN3.q', 'FF1.pre'],
      ['IN4.q', 'FF1.clr'],
    ] as const)
      sheet = ok(connectSheet(sheet, a, b));
    let state = evaluateSheet(sheet, 0);
    ({ sheet, state } = flip(sheet, { IN3: true }, state));
    expect(state.levels['FF1.q']).toBe(true);
    ({ sheet, state } = flip(sheet, { IN3: false }, state));
    expect(state.levels['FF1.q']).toBe(true);
    // CLR held: a clock edge with D LOW... and with D HIGH, changes nothing.
    ({ sheet, state } = flip(sheet, { IN4: true, IN1: true }, state));
    expect(state.levels['FF1.q']).toBe(false);
    ({ sheet, state } = flip(sheet, { IN2: true }, state));
    expect(state.levels['FF1.q']).toBe(false);
    // Both HIGH: Q and Q̅ both HIGH, a state to stay away from.
    ({ sheet, state } = flip(sheet, { IN3: true }, state));
    expect([state.levels['FF1.q'], state.levels['FF1.nq']]).toEqual([true, true]);
    expect(isLogicSheet(sheet)).toBe(true);
    // Taking the pins away takes their wires with them.
    const plain = ok(setSheetElement(sheet, 'FF1', { preset: false }));
    expect(plain.wires.map((w) => w.to)).toEqual(['FF1.d', 'FF1.clk']);
    expect(plain.elements[4]!.preset).toBeUndefined();
    // Only flip-flops have them, and a taller one must still have room.
    expect(
      ok(setSheetElement(build(['AND'], []), 'G1', { preset: true })).elements[0]!.preset,
    ).toBeUndefined();
    let crowded = ok(addSheetElement(build(['JKFF'], []), 'AND', 0, 3));
    expect(setSheetElement(crowded, 'FF1', { preset: true })).toEqual({
      ok: false,
      error: 'taken',
    });
    crowded = ok(moveSheetElement(crowded, 'G1', 6, 3));
    expect(setSheetElement(crowded, 'FF1', { preset: true })).toMatchObject({ ok: true });
  });
});

describe('logic sheet: multiplexers, a demultiplexer and encoders', () => {
  /** Switches for each input of one block, in its port order, and its outputs read back. */
  function rig(kind: SheetKind, inputs: string[], outputs: string[]) {
    let sheet = emptySheet();
    inputs.forEach(
      (_, i) => (sheet = ok(addSheetElement(sheet, 'input', (i % 2) * 4, Math.floor(i / 2) * 3))),
    );
    sheet = ok(addSheetElement(sheet, kind, 10, 0));
    const id = sheet.elements.at(-1)!.id;
    inputs.forEach((port, i) => (sheet = ok(connectSheet(sheet, `IN${i + 1}.q`, `${id}.${port}`))));
    return (value: number) => {
      const set = inputs.reduce(
        (s, _, i) => ok(setSheetElement(s, `IN${i + 1}`, { on: ((value >> i) & 1) === 1 })),
        sheet,
      );
      const levels = evaluateSheet(set, 0).levels;
      return outputs.map((port) => levels[`${id}.${port}`] === true);
    };
  }

  it('a 4-to-1 and an 8-to-1 multiplexer give the data input their select chooses', () => {
    const four = rig('MUX4', ['d0', 'd1', 'd2', 'd3', 's0', 's1'], ['y']);
    for (let data = 0; data < 16; data++)
      for (let choice = 0; choice < 4; choice++)
        expect(four(data | (choice << 4))[0], `${data} ${choice}`).toBe(
          ((data >> choice) & 1) === 1,
        );
    const eight = rig(
      'MUX8',
      ['d0', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 's0', 's1', 's2'],
      ['y'],
    );
    for (const data of [0b10110010, 0b01001101])
      for (let choice = 0; choice < 8; choice++)
        expect(eight(data | (choice << 8))[0]).toBe(((data >> choice) & 1) === 1);
  });

  it('a demultiplexer sends D to the output its select chooses, the others LOW', () => {
    const demux = rig('DMX4', ['d', 's0', 's1'], ['y0', 'y1', 'y2', 'y3']);
    for (let choice = 0; choice < 4; choice++) {
      expect(demux(1 | (choice << 1))).toEqual([0, 1, 2, 3].map((n) => n === choice));
      expect(demux(choice << 1)).toEqual([false, false, false, false]);
    }
  });

  it('an encoder gives the number of the one input HIGH; a priority encoder, the highest, and V', () => {
    const encoder = rig('ENC4', ['d0', 'd1', 'd2', 'd3'], ['a0', 'a1']);
    expect([1, 2, 4, 8].map((one) => encoder(one))).toEqual([
      [false, false],
      [true, false],
      [false, true],
      [true, true],
    ]);
    const priority = rig('PENC', ['d0', 'd1', 'd2', 'd3'], ['a0', 'a1', 'v']);
    expect(priority(0)).toEqual([false, false, false]);
    expect(priority(0b0001)).toEqual([false, false, true]);
    expect(priority(0b0110)).toEqual([false, true, true]);
    expect(priority(0b1011)).toEqual([true, true, true]);
    expect(priority(0b0011)).toEqual([true, false, true]);
  });

  it('their inputs and outputs join other blocks by buses of the same width', () => {
    let sheet = ok(addSheetElement(emptySheet(), 'MUX8', 0, 0));
    sheet = ok(addSheetElement(sheet, 'DMX4', 6, 0));
    sheet = ok(addSheetElement(sheet, 'ENC4', 12, 0));
    expect(pinGroupOf(sheet, 'MX1.d')!.ports).toHaveLength(8);
    expect(pinGroupOf(sheet, 'MX1.s')!.ports).toHaveLength(3);
    // Four outputs into four inputs: a demultiplexer straight into an encoder.
    sheet = ok(connectBus(sheet, 'DMX1.y', 'ENC1.d'));
    expect(sheet.wires.map((w) => w.to)).toEqual(['ENC1.d0', 'ENC1.d1', 'ENC1.d2', 'ENC1.d3']);
    expect(connectBus(sheet, 'ENC1.a', 'MX1.s')).toEqual({ ok: false, error: 'not-bus' });
    expect(isLogicSheet(sheet)).toBe(true);
  });
});

describe('logic sheet: a 4-bit adder, subtractor and comparator', () => {
  /** Two 4-bit numbers from eight switches, by two buses, and a carry or borrow switch. */
  function arithmetic(kind: 'ADD4' | 'SUB4' | 'CMP4') {
    let sheet = emptySheet();
    sheet = ok(addSheetElement(sheet, 'REG', 0, 0));
    sheet = ok(addSheetElement(sheet, 'REG', 0, 6));
    sheet = ok(addSheetElement(sheet, kind, 8, 0));
    const id = sheet.elements[2]!.id;
    sheet = ok(connectBus(sheet, 'REG1.q', `${id}.a`));
    sheet = ok(connectBus(sheet, 'REG2.q', `${id}.b`));
    if (kind !== 'CMP4') {
      sheet = ok(addSheetElement(sheet, 'input', 0, 13));
      sheet = ok(connectSheet(sheet, 'IN1.q', `${id}.${kind === 'ADD4' ? 'cin' : 'bin'}`));
    }
    return (a: number, b: number, carry = false) => {
      const set = carry ? ok(setSheetElement(sheet, 'IN1', { on: true })) : sheet;
      // The registers hold the numbers, as if clocked in already.
      const before = evaluateSheet(set, 0);
      before.store = { REG1: [a], REG2: [b] };
      const levels = evaluateSheet(set, 0, before).levels;
      const word = (letter: string) =>
        [0, 1, 2, 3].reduce(
          (sum, bit) => sum + (levels[`${id}.${letter}${bit}`] ? 1 << bit : 0),
          0,
        );
      return { levels: (port: string) => levels[`${id}.${port}`] === true, word };
    };
  }

  it('adds two 4-bit numbers and a carry in, with the carry out above 15', () => {
    const add = arithmetic('ADD4');
    for (const [a, b, carry] of [
      [3, 4, false],
      [9, 9, false],
      [15, 0, true],
      [15, 15, true],
    ] as const) {
      const sum = a + b + (carry ? 1 : 0);
      const out = add(a, b, carry);
      expect(out.word('s'), `${a}+${b}`).toBe(sum & 15);
      expect(out.levels('cout')).toBe(sum > 15);
    }
  });

  it('subtracts, borrowing when B is the larger', () => {
    const sub = arithmetic('SUB4');
    expect(sub(9, 4).word('d')).toBe(5);
    expect(sub(9, 4).levels('bout')).toBe(false);
    expect(sub(4, 9).word('d')).toBe((4 - 9) & 15);
    expect(sub(4, 9).levels('bout')).toBe(true);
    expect(sub(4, 4, true).levels('bout')).toBe(true);
  });

  it('compares two 4-bit numbers, one of its three outputs HIGH', () => {
    const compare = arithmetic('CMP4');
    for (const [a, b] of [
      [2, 7],
      [7, 7],
      [12, 3],
    ] as const) {
      const out = compare(a, b);
      expect([out.levels('lt'), out.levels('eq'), out.levels('gt')]).toEqual([
        a < b,
        a === b,
        a > b,
      ]);
    }
  });
});

describe('logic sheet, group 2: larger sheets, widths and a splitter', () => {
  it('a large sheet is 80 × 48, takes elements far out, and will not shrink past them', () => {
    let sheet = ok(setSheetLarge(emptySheet(), true));
    sheet = ok(addSheetElement(sheet, 'AND', 75, 44));
    expect(sheet.elements[0]).toMatchObject({ x: 75, y: 44 });
    expect(isLogicSheet(sheet)).toBe(true);
    expect(setSheetLarge(sheet, false)).toEqual({ ok: false, error: 'taken' });
    // On a normal sheet the same place is pulled back onto it.
    expect(ok(addSheetElement(emptySheet(), 'AND', 75, 44)).elements[0]).toMatchObject({
      x: 37,
      y: 21,
    });
  });

  it('a counter of 6 bits counts to 63, with its carry out there; narrower again, its wires go', () => {
    let sheet = build(['input', 'CNT'], [['IN1.q', 'CNT1.clk']]);
    sheet = ok(setSheetElement(sheet, 'CNT1', { bits: 6 }));
    expect(sheetPorts(sheet.elements[1]!).outputs).toEqual([
      'q0',
      'q1',
      'q2',
      'q3',
      'q4',
      'q5',
      'co',
    ]);
    let state = evaluateSheet(sheet, 0);
    for (let n = 0; n < 63; n++)
      for (const on of [true, false]) ({ state } = flip(sheet, { IN1: on }, state));
    expect(state.store['CNT1']).toEqual([63]);
    expect(state.levels['CNT1.co']).toBe(true);
    sheet = ok(addSheetElement(sheet, 'output', 10, 0));
    sheet = ok(connectSheet(sheet, 'CNT1.q5', 'OUT1.a'));
    const narrow = ok(setSheetElement(sheet, 'CNT1', { bits: 4 }));
    expect(narrow.wires.map((w) => w.to)).toEqual(['CNT1.clk']);
    // The usual width is not stored.
    expect(narrow.elements[1]!.bits).toBeUndefined();
    expect(isLogicSheet(sheet)).toBe(true);
  });

  it('a RAM of 64 words of 8 bits keeps a word at address 63', () => {
    let sheet = ok(addSheetElement(emptySheet(), 'RAM', 10, 0));
    sheet = ok(setSheetElement(sheet, 'RAM1', { addr: 6, bits: 8 }));
    for (let i = 0; i < 6; i++) sheet = ok(addSheetElement(sheet, 'const', 0, i * 3));
    for (let i = 0; i < 6; i++) sheet = ok(connectSheet(sheet, `C${i + 1}.q`, `RAM1.a${i}`));
    sheet = ok(addSheetElement(sheet, 'const', 4, 0));
    sheet = ok(addSheetElement(sheet, 'input', 4, 4));
    sheet = ok(connectSheet(sheet, 'C7.q', 'RAM1.we'));
    sheet = ok(connectSheet(sheet, 'C7.q', 'RAM1.d7'));
    sheet = ok(connectSheet(sheet, 'IN1.q', 'RAM1.clk'));
    let state = evaluateSheet(sheet, 0);
    for (const on of [true, false]) ({ state } = flip(sheet, { IN1: on }, state));
    expect(state.store['RAM1']).toHaveLength(64);
    expect(state.store['RAM1']![63]).toBe(128);
    expect(state.levels['RAM1.q7']).toBe(true);
  });

  it('a splitter passes each bit through, so a bus can be taken apart and put together', () => {
    let sheet = ok(addSheetElement(emptySheet(), 'CNT', 0, 0));
    sheet = ok(addSheetElement(sheet, 'SPLIT', 6, 0));
    sheet = ok(addSheetElement(sheet, 'output', 12, 0));
    sheet = ok(addSheetElement(sheet, 'input', 0, 8));
    sheet = ok(connectSheet(sheet, 'IN1.q', 'CNT1.clk'));
    sheet = ok(connectBus(sheet, 'CNT1.q', 'SP1.d'));
    sheet = ok(connectSheet(sheet, 'SP1.q2', 'OUT1.a'));
    let state = evaluateSheet(sheet, 0);
    for (let n = 0; n < 4; n++)
      for (const on of [true, false]) ({ state } = flip(sheet, { IN1: on }, state));
    // 4 is 0100: bit 2 lit.
    expect(state.levels['OUT1.a']).toBe(true);
    expect(pinGroupOf(sheet, 'SP1.q')!.ports).toHaveLength(4);
  });
});

describe('logic sheet, group 2: probes and tunnels', () => {
  it('a probe shows a bus as a number', () => {
    let sheet = ok(addSheetElement(emptySheet(), 'REG', 0, 0));
    sheet = ok(addSheetElement(sheet, 'PROBE', 6, 0));
    sheet = ok(setSheetElement(sheet, 'P1', { bits: 4 }));
    sheet = ok(connectBus(sheet, 'REG1.q', 'P1.d'));
    const before = evaluateSheet(sheet, 0);
    before.store = { REG1: [11] };
    const state = evaluateSheet(sheet, 0, before);
    expect(sheetShownValues(sheet, state)).toContainEqual({ type: 'PROBE', value: 11 });
  });

  it('what reaches a sending tunnel comes out of each receiving one of its name, and no other', () => {
    let sheet = build(['input', 'TX', 'RX', 'output', 'RX', 'output'], []);
    // The receivers took the sender's name, A.
    expect(sheet.elements.map((e) => e.label)).toEqual([
      undefined,
      'A',
      'A',
      undefined,
      'A',
      undefined,
    ]);
    sheet = ok(setSheetElement(sheet, 'RX2', { label: 'B' }));
    for (const [a, b] of [
      ['IN1.q', 'TX1.a'],
      ['RX1.q', 'OUT1.a'],
      ['RX2.q', 'OUT2.a'],
    ] as const)
      sheet = ok(connectSheet(sheet, a, b));
    const { state } = flip(sheet, { IN1: true });
    expect([state.levels['OUT1.a'], state.levels['OUT2.a']]).toEqual([true, false]);
    // A second sending tunnel takes the next letter.
    expect(ok(addSheetElement(sheet, 'TX', 30, 10)).elements.at(-1)!.label).toBe('B');
  });
});

describe('logic sheet, group 2: memory and arithmetic parts', () => {
  it('a shift register moves each bit up on every rising edge, D coming in at Q0', () => {
    let sheet = build(
      ['input', 'input', 'SHIFT'],
      [
        ['IN1.q', 'SR1.d'],
        ['IN2.q', 'SR1.clk'],
      ],
    );
    let state = evaluateSheet(sheet, 0);
    for (const d of [true, false, true, true]) {
      ({ sheet, state } = flip(sheet, { IN1: d }, state));
      for (const on of [true, false]) ({ sheet, state } = flip(sheet, { IN2: on }, state));
    }
    // In order 1, 0, 1, 1: the first is now at Q3.
    expect(state.store['SR1']).toEqual([0b1011]);
    expect(state.levels['SR1.q3']).toBe(true);
  });

  it('a ROM gives the word typed in at each address, cut to its width', () => {
    let sheet = ok(addSheetElement(emptySheet(), 'ROM', 6, 0));
    sheet = ok(setSheetElement(sheet, 'ROM1', { words: [7, 300, 0, 9] }));
    expect(sheet.elements[0]!.words).toEqual([7, 15, 0, 9]);
    sheet = ok(addSheetElement(sheet, 'input', 0, 0));
    sheet = ok(addSheetElement(sheet, 'input', 0, 4));
    sheet = ok(connectSheet(sheet, 'IN1.q', 'ROM1.a0'));
    sheet = ok(connectSheet(sheet, 'IN2.q', 'ROM1.a1'));
    const word = (on: Record<string, boolean>) => {
      const { state } = flip(sheet, on);
      return [0, 1, 2, 3].reduce((sum, b) => sum + (state.levels[`ROM1.q${b}`] ? 1 << b : 0), 0);
    };
    expect([word({}), word({ IN1: true }), word({ IN1: true, IN2: true })]).toEqual([7, 15, 9]);
  });

  /** One block's outputs for numbers on its A and B groups, set by registers. */
  function arith(kind: SheetKind, a: number, b: number, extra: Record<string, number> = {}) {
    let sheet = ok(addSheetElement(emptySheet(), 'REG', 0, 0));
    sheet = ok(addSheetElement(sheet, 'REG', 0, 8));
    sheet = ok(addSheetElement(sheet, kind, 8, 0));
    const id = sheet.elements[2]!.id;
    sheet = ok(connectBus(sheet, 'REG1.q', `${id}.${kind === 'BITC' ? 'd' : 'a'}`));
    if (pinGroupOf(sheet, `${id}.b`)) sheet = ok(connectBus(sheet, 'REG2.q', `${id}.b`));
    for (const [port, level] of Object.entries(extra)) {
      sheet = ok(addSheetElement(sheet, 'const', 16, sheet.elements.length * 3));
      const c = sheet.elements.at(-1)!.id;
      if (!level) sheet = ok(setSheetElement(sheet, c, { on: false }));
      sheet = ok(connectSheet(sheet, `${c}.q`, `${id}.${port}`));
    }
    const before = evaluateSheet(sheet, 0);
    before.store = { REG1: [a], REG2: [b] };
    const levels = evaluateSheet(sheet, 0, before).levels;
    return (letter: string, count = 4) =>
      Array.from({ length: count }, (_, i) => i).reduce(
        (sum, i) => sum + (levels[`${id}.${letter}${i}`] ? 1 << i : 0),
        0,
      );
  }

  it('multiplies, divides (and says so when dividing by 0), negates and counts bits', () => {
    expect(arith('MUL', 13, 11)('p', 8)).toBe(143);
    const div = arith('DIV', 14, 4);
    expect([div('q'), div('r')]).toEqual([3, 2]);
    const byZero = arith('DIV', 9, 0);
    expect([byZero('q'), byZero('r')]).toEqual([0, 9]);
    expect(arith('NEG', 3, 0)('y')).toBe(13);
    expect(arith('BITC', 0b1011, 0)('c', 3)).toBe(3);
  });

  it('a shifter moves A left or right by S places, 0s coming in', () => {
    expect(arith('SHL', 0b0011, 0, { s0: 1, s1: 0, dir: 0 })('y')).toBe(0b0110);
    expect(arith('SHL', 0b1100, 0, { s0: 0, s1: 1, dir: 1 })('y')).toBe(0b0011);
    expect(arith('SHL', 0b1001, 0, { s0: 1, s1: 0, dir: 0 })('y')).toBe(0b0010);
  });

  it('an adder 8 bits wide carries past 255', () => {
    let sheet = ok(addSheetElement(emptySheet(), 'ADD4', 0, 0));
    sheet = ok(setSheetElement(sheet, 'ADD1', { bits: 8 }));
    expect(sheetPorts(sheet.elements[0]!).inputs).toHaveLength(17);
    expect(pinGroupOf(sheet, 'ADD1.a')!.ports).toHaveLength(8);
  });
});

describe('logic sheet, group 2: shared lines and unknown levels', () => {
  /** Two controlled buffers and a pull resistor on one lamp. */
  function line() {
    let sheet = build(['input', 'input', 'input', 'input', 'TRI', 'TRI', 'PULLD', 'output'], []);
    for (const [a, b] of [
      ['IN1.q', 'T1.a'],
      ['IN2.q', 'T1.en'],
      ['IN3.q', 'T2.a'],
      ['IN4.q', 'T2.en'],
      ['T1.y', 'OUT1.a'],
      ['T2.y', 'OUT1.a'],
      ['PD1.q', 'OUT1.a'],
    ] as const)
      sheet = ok(connectSheet(sheet, a, b));
    return sheet;
  }

  it('controlled buffers share a line: the one on drives it, a pull decides when none is', () => {
    const sheet = line();
    expect(isLogicSheet(sheet)).toBe(true);
    expect(flip(sheet, { IN1: true }).state.levels['OUT1.a']).toBe(false);
    expect(flip(sheet, { IN1: true, IN2: true }).state.levels['OUT1.a']).toBe(true);
    expect(flip(sheet, { IN3: true, IN4: true }).state.levels['OUT1.a']).toBe(true);
    // Both on and disagreeing: a clash, reported.
    const clash = flip(sheet, { IN1: true, IN2: true, IN4: true }).state;
    expect(clash.clashes).toEqual(['OUT1.a']);
    // A buffer that is off lets go of its line: Z.
    expect(flip(sheet, {}).state.unknown['T1.y']).toBe('z');
  });

  it('an ordinary output still cannot share an input with another', () => {
    const sheet = build(['input', 'input', 'output'], [['IN1.q', 'OUT1.a']]);
    expect(connectSheet(sheet, 'IN2.q', 'OUT1.a')).toEqual({ ok: false, error: 'input-taken' });
    const shared = build(['TRI', 'input', 'output'], [['T1.y', 'OUT1.a']]);
    expect(connectSheet(shared, 'IN1.q', 'OUT1.a')).toEqual({ ok: false, error: 'input-taken' });
  });

  it('with unknown levels shown, a loose input is Z, and a gate is unknown unless a known input decides', () => {
    let sheet = build(
      ['input', 'AND', 'OR', 'output', 'output'],
      [
        ['IN1.q', 'G1.a'],
        ['IN1.q', 'G2.a'],
        ['G1.y', 'OUT1.a'],
        ['G2.y', 'OUT2.a'],
      ],
    );
    // As before: a loose input is read as LOW, and nothing is unknown.
    expect(evaluateSheet(sheet, 0).unknown).toEqual({});
    sheet = ok(setSheetStrict(sheet, true));
    let state = evaluateSheet(sheet, 0);
    expect(state.unknown['G1.b']).toBe('z');
    // 0 AND Z is 0; 0 OR Z is unknown.
    expect([state.unknown['OUT1.a'], state.levels['OUT1.a']]).toEqual([undefined, false]);
    expect(state.unknown['OUT2.a']).toBe('x');
    ({ state } = flip(sheet, { IN1: true }, state));
    expect([state.unknown['OUT1.a'], state.unknown['OUT2.a'], state.levels['OUT2.a']]).toEqual([
      'x',
      undefined,
      true,
    ]);
  });

  it('with unknown levels shown, a flip-flop clocking in an unknown level holds an unknown one', () => {
    let sheet = ok(setSheetStrict(build(['input', 'input', 'DFF'], [['IN2.q', 'FF1.clk']]), true));
    let state = evaluateSheet(sheet, 0);
    for (const on of [true, false]) ({ sheet, state } = flip(sheet, { IN2: on }, state));
    expect(state.unknown['FF1.q']).toBe('x');
    sheet = ok(connectSheet(sheet, 'IN1.q', 'FF1.d'));
    for (const on of [true, false]) ({ sheet, state } = flip(sheet, { IN2: on }, state));
    expect([state.unknown['FF1.q'], state.levels['FF1.q']]).toEqual([undefined, false]);
  });
});

describe('logic sheet, group 2: test vectors and bigger tables', () => {
  const xor = () =>
    build(
      ['input', 'input', 'XOR', 'output'],
      [
        ['IN1.q', 'G1.a'],
        ['IN2.q', 'G1.b'],
        ['G1.y', 'OUT1.a'],
      ],
    );

  it('runs each row and says which came out wrong', () => {
    const sheet = ok(
      setSheetVectors(xor(), {
        inputs: ['IN1', 'IN2'],
        outputs: ['OUT1'],
        rows: ['000', '011', '101', '111', '11x'],
      }),
    );
    expect(runTestVectors(sheet)).toEqual([
      { actual: '0', ok: true },
      { actual: '1', ok: true },
      { actual: '1', ok: true },
      { actual: '0', ok: false },
      { actual: '0', ok: true },
    ]);
    // A row of the wrong length is left out; an element not on the sheet is refused.
    expect(
      ok(setSheetVectors(sheet, { ...sheet.vectors!, rows: ['00', '000'] })).vectors!.rows,
    ).toEqual(['000']);
    expect(setSheetVectors(sheet, { inputs: ['IN9'], outputs: ['OUT1'], rows: [] })).toEqual({
      ok: false,
      error: 'missing',
    });
    expect(isLogicSheet(sheet)).toBe(true);
  });

  it('keeps what a counter holds from row to row, so rows can clock it', () => {
    let sheet = build(
      ['input', 'CNT', 'output'],
      [
        ['IN1.q', 'CNT1.clk'],
        ['CNT1.q1', 'OUT1.a'],
      ],
    );
    sheet = ok(
      setSheetVectors(sheet, {
        inputs: ['IN1'],
        outputs: ['OUT1'],
        rows: ['00', '10', '00', '11', '01'],
      }),
    );
    // At first the counter has seen no clock yet, so the first edge comes on the second row.
    expect(runTestVectors(sheet).map((r) => r.ok)).toEqual([true, true, true, true, true]);
  });

  it('makes a table of six switches, and simplifies six-input functions', () => {
    let sheet = emptySheet();
    for (let i = 0; i < 6; i++) sheet = ok(addSheetElement(sheet, 'input', 0, i * 4));
    sheet = ok(addSheetElement(sheet, 'AND', 8, 0));
    sheet = ok(addSheetElement(sheet, 'output', 14, 0));
    sheet = ok(connectSheet(sheet, 'IN1.q', 'G1.a'));
    sheet = ok(connectSheet(sheet, 'IN6.q', 'G1.b'));
    sheet = ok(connectSheet(sheet, 'G1.y', 'OUT1.a'));
    const table = sheetTruthTable(sheet)!;
    expect(table.rows).toHaveLength(64);
    const column = table.rows.map((r) => r.outputs[0]!);
    expect(simplestSum(6, column)).toBe('A·F');
    // Six-way parity: 32 terms, each its own; certainly the simplest.
    const parity = Array.from({ length: 64 }, (_, r) => r.toString(2).split('1').length % 2 === 0);
    const cover = simplestCover(6, parity);
    expect(cover.terms).toHaveLength(32);
    expect(cover.exact).toBe(true);
  });

  it('writes the simplest product of sums', () => {
    // A OR B: one clause.
    expect(simplestProduct(2, [false, true, true, true])).toBe('A + B');
    // A AND B: two clauses of one letter.
    expect(simplestProduct(2, [false, false, false, true])).toBe('A·B');
    // XOR: (A + B)·(A̅ + B̅).
    expect(simplestProduct(2, [false, true, true, false])).toBe('(A + B)·(A̅ + B̅)');
    expect(simplestProduct(1, [true, true])).toBe('1');
    expect(simplestProduct(1, [false, false])).toBe('0');
  });
});
