import type { CircuitComponent } from '@banglalab/shared';
import { describe, expect, it } from 'vitest';
import type { DiagramLayout, DiagramNet, DiagramPart, DiagramTerminal } from './nets';
import { MAX_ROUTED, routeFlags } from './route';

/** A net with no wires of its own. */
const net = (legs: string[]): DiagramNet => ({
  kind: 'signal',
  legs,
  source: null,
  segments: [],
  dots: [],
  labelAt: null,
  groundAt: null,
});
const flag = (n: number, x: number, y: number, side: DiagramTerminal['side']): DiagramTerminal => ({
  kind: 'flag',
  net: n,
  x,
  y,
  side,
  text: `N${n}`,
});
/** A module drawn as a box, 100 wide and 60 high, its line at `y`. */
const box = (id: string, x: number, y: number): DiagramPart => ({
  id,
  component: { id, type: 'relay' } as unknown as CircuitComponent,
  x,
  y,
  width: 100,
  flipped: false,
  box: { width: 100, height: 60, top: -30 },
  pins: [],
});
const layout = (
  nets: DiagramNet[],
  terminals: DiagramTerminal[],
  parts: DiagramPart[] = [],
): DiagramLayout => ({ width: 400, height: 300, parts, nets, terminals });

describe('wires in place of flags (D-123)', () => {
  it('draws two flags pointing right as one wire through a lane beyond the drawing', () => {
    const routed = routeFlags(
      layout([net(['A.a', 'B.b'])], [flag(0, 100, 60, 'right'), flag(0, 200, 140, 'right')]),
    );
    expect(routed.terminals).toEqual([]);
    // Out to x = 360 + 22, then along the lane.
    expect(routed.nets[0]!.segments).toEqual([
      { x1: 100, y1: 60, x2: 382, y2: 60 },
      { x1: 200, y1: 140, x2: 382, y2: 140 },
      { x1: 382, y1: 60, x2: 382, y2: 140 },
    ]);
    expect(routed.width).toBe(382 + 40);
  });

  it('takes a leg pointing down to a lane underneath, then across', () => {
    const routed = routeFlags(
      layout([net(['A.a', 'B.neg'])], [flag(0, 300, 50, 'right'), flag(0, 80, 200, 'down')]),
    );
    expect(routed.nets[0]!.segments).toEqual([
      { x1: 300, y1: 50, x2: 382, y2: 50 },
      { x1: 80, y1: 200, x2: 80, y2: 282 },
      { x1: 80, y1: 282, x2: 382, y2: 282 },
      { x1: 382, y1: 50, x2: 382, y2: 282 },
    ]);
    expect(routed.height).toBe(282 + 40);
  });

  it('puts a dot where a third end meets the lane between the others', () => {
    const routed = routeFlags(
      layout(
        [net(['A.a', 'B.b', 'C.c'])],
        [flag(0, 100, 40, 'right'), flag(0, 100, 100, 'right'), flag(0, 100, 160, 'right')],
      ),
    );
    expect(routed.nets[0]!.dots).toEqual([{ x: 382, y: 100 }]);
  });

  it('keeps the flags where a part stands in the way', () => {
    const blocked = layout(
      [net(['A.a', 'B.b'])],
      [flag(0, 100, 60, 'right'), flag(0, 100, 140, 'right')],
      [box('RLY1', 200, 140)],
    );
    expect(routeFlags(blocked)).toBe(blocked);
  });

  it('crosses another wire, but never runs along it or meets its end', () => {
    const crossing = net(['X.a', 'Y.b']);
    crossing.segments = [{ x1: 250, y1: 20, x2: 250, y2: 120 }];
    const routed = routeFlags(
      layout(
        [net(['A.a', 'B.b']), crossing],
        [flag(0, 100, 60, 'right'), flag(0, 100, 100, 'right')],
      ),
    );
    expect(routed.terminals).toEqual([]);

    const touching = net(['X.a', 'Y.b']);
    // This wire ends exactly where the new one would pass.
    touching.segments = [{ x1: 250, y1: 20, x2: 250, y2: 60 }];
    const kept = layout(
      [net(['A.a', 'B.b']), touching],
      [flag(0, 100, 60, 'right'), flag(0, 100, 100, 'right')],
    );
    expect(routeFlags(kept)).toBe(kept);
  });

  it('leaves a flag at a leg pointing left, and draws no more than a few round the edge', () => {
    const left = layout(
      [net(['A.a', 'B.b'])],
      [flag(0, 100, 60, 'left'), flag(0, 100, 100, 'right')],
    );
    expect(routeFlags(left)).toBe(left);

    const many = MAX_ROUTED + 1;
    const nets = Array.from({ length: many }, (_, i) => net([`A.a${i}`, `B.b${i}`]));
    const flags = nets.flatMap((_, i) => [
      flag(i, 100, 20 + i * 40, 'right'),
      flag(i, 100, 30 + i * 40, 'right'),
    ]);
    const routed = routeFlags(layout(nets, flags));
    expect(routed.terminals).toHaveLength(2);
    expect(routed.nets.filter((n) => n.segments.length > 0)).toHaveLength(MAX_ROUTED);
  });
});
