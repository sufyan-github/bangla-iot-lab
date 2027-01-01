import { readFileSync } from 'node:fs';
import {
  addWire,
  flipPart,
  isCircuitDocument,
  movePin,
  moveWireEnd,
  updateProps,
  type CircuitDocument,
  type EditResult,
} from '@banglalab/shared';
import { SimulationSession } from '@banglalab/simulation';
import { describe, expect, it } from 'vitest';
import {
  REPAIRS,
  REPAIR_IDS,
  repairById,
  repairShows,
  type Repair,
  type RepairId,
} from './repairs';

const firmware = (name: string) =>
  readFileSync(
    new URL(`../../board-emulators/fixtures/starters/${name}.hex`, import.meta.url),
    'utf8',
  );
const ok = (result: EditResult): CircuitDocument => {
  if (!result.ok) throw new Error(`edit refused: ${result.error}`);
  return result.circuit;
};
type Mend = (circuit: CircuitDocument) => CircuitDocument;

/** One way to mend each, by edits a student can make on the board; each list mends it only whole. */
const MENDS: Record<RepairId, Mend[]> = {
  'led-turned': [(c) => ok(flipPart(c, 'LED1'))],
  'next-row': [(c) => ok(moveWireEnd(c, 'W4', 'from', 'BB1.a10'))],
  'big-resistor': [(c) => ok(updateProps(c, 'R1', { resistance: 470 }))],
  'same-row': [(c) => ok(movePin(c, 'LED1', 'cathode', 'BB1.d10'))],
  'button-side': [(c) => ok(moveWireEnd(c, 'W5', 'from', 'BB1.b16'))],
  'other-rail': [
    (c) => ok(addWire(c, 'BB1.tp2', 'BB1.bp2')),
    (c) => ok(addWire(c, 'BB1.tn2', 'BB1.bn2')),
  ],
  'two-grounds': [(c) => ok(addWire(c, 'UNO1.gnd', 'BB1.tn2'))],
  'other-pin': [(c) => ok(moveWireEnd(c, 'W3', 'from', 'UNO1.d13'))],
  'no-power': [(c) => ok(addWire(c, 'BB1.a12', 'BB1.tp11'))],
  'two-faults': [(c) => ok(flipPart(c, 'LED1')), (c) => ok(moveWireEnd(c, 'W6', 'to', 'BB1.tn13'))],
};

/** Runs the circuit for a while, its button pressed for the second half, and says what was seen. */
function seen(repair: Repair, circuit: CircuitDocument): string[] {
  const session = new SimulationSession(circuit);
  if (repair.program) session.loadFirmware('UNO1', firmware(repair.program));
  const goals = new Set<string>();
  let serial = '';
  for (const pressed of [[], ['SW1']]) {
    session.update(circuit, pressed);
    for (let t = 0; t < 700; t += 50) {
      session.advance(50);
      const frame = session.frame();
      serial += frame.boards.UNO1?.serial ?? '';
      for (const goal of repair.goals)
        if (repairShows(goal, { circuit, result: frame.result, pressed, serial })) goals.add(goal);
    }
  }
  return [...goals];
}

describe('circuits to mend (D-169)', () => {
  it('has the ten, in order of their level', () => {
    expect(REPAIRS.map((r) => r.id)).toEqual([...REPAIR_IDS]);
    expect(REPAIRS.map((r) => r.level)).toEqual(REPAIRS.map((r) => r.level).toSorted());
    expect(repairById('no-such')).toBeUndefined();
    for (const repair of REPAIRS) expect(isCircuitDocument(repair.circuit()), repair.id).toBe(true);
  });

  it.each(REPAIRS)(
    '$id is broken as it opens, and works once mended',
    (repair) => {
      const broken = repair.circuit();
      const all = [...repair.goals].toSorted();
      expect(seen(repair, broken).toSorted()).not.toEqual(all);
      const mends = MENDS[repair.id];
      // With one of two faults left it is still broken.
      if (mends.length > 1)
        for (const only of mends) expect(seen(repair, only(broken)).toSorted()).not.toEqual(all);
      expect(
        seen(
          repair,
          mends.reduce((c, mend) => mend(c), broken),
        ).toSorted(),
      ).toEqual(all);
    },
    20_000,
  );

  it('takes too much current for no mending', () => {
    const repair = repairById('big-resistor')!;
    const burnt = ok(updateProps(repair.circuit(), 'R1', { resistance: 100 }));
    expect(seen(repair, burnt)).toEqual([]);
  });

  it('points at places the circuit has', () => {
    for (const { circuit, places, id } of REPAIRS) {
      const has = new Set(circuit().components.map((c) => c.id));
      for (const place of places)
        expect(has.has(place.split('.')[0]!), `${id} ${place}`).toBe(true);
    }
  });
});
