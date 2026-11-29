import type { DiagramLayout, DiagramTerminal, Point, Segment } from './nets';

/**
 * Wires in place of flags (D-123). The board layout draws a tree, and a
 * connection that would close a loop in it ends in two flags with the same
 * name. A student copying the diagram into a notebook would rather see the
 * wire, so this draws it, round the outside of the drawing, as one does by
 * hand: from each flag's leg out to a lane on the right (or down to a lane
 * underneath, then across), and along the lane to the others.
 *
 * A wire may cross another, as wires do in any schematic (no dot, not
 * joined); it never runs over a part, a name, a symbol or along another wire,
 * and never touches another wire's end, which would look like a joint. A net
 * that cannot be drawn so keeps its flags, which are always correct. At most
 * a few nets are drawn this way, so the edge of the drawing stays readable.
 */

/** How many nets one drawing has drawn round its edge. */
export const MAX_ROUTED = 4;
/** The first lane's distance from the drawing, and the distance between lanes. */
const FIRST_LANE = 22;
const LANE_GAP = 16;
/**
 * Room kept clear above and below a symbol's line: its name, and its measured
 * values when they are shown (D-122), are written there.
 */
const SYMBOL_HALF_HEIGHT = 46;
const CLEAR = 3;
/** The drawing's margin, as the layouts leave it. */
const MARGIN = 40;

interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const horizontal = (s: Segment) => s.y1 === s.y2;
const between = (v: number, a: number, b: number) => v > Math.min(a, b) && v < Math.max(a, b);
const within = (v: number, a: number, b: number) => v >= Math.min(a, b) && v <= Math.max(a, b);

/** Whether a straight run crosses into a box (touching its edge from outside is allowed). */
function runsInto(s: Segment, box: Box): boolean {
  const x1 = Math.min(s.x1, s.x2);
  const x2 = Math.max(s.x1, s.x2);
  const y1 = Math.min(s.y1, s.y2);
  const y2 = Math.max(s.y1, s.y2);
  return x1 < box.x2 && x2 > box.x1 && y1 < box.y2 && y2 > box.y1;
}

/** Whether a point lies on a straight run, its ends included. */
function onRun(p: Point, s: Segment): boolean {
  return horizontal(s)
    ? p.y === s.y1 && within(p.x, s.x1, s.x2)
    : p.x === s.x1 && within(p.y, s.y1, s.y2);
}

/**
 * Whether a new run would read as joined to an existing one: lying along it,
 * or meeting it at either one's end. A plain crossing reads as not joined.
 */
function seemsJoined(a: Segment, b: Segment): boolean {
  if (horizontal(a) === horizontal(b)) {
    if (horizontal(a)) {
      return (
        a.y1 === b.y1 &&
        Math.max(a.x1, a.x2) >= Math.min(b.x1, b.x2) &&
        Math.max(b.x1, b.x2) >= Math.min(a.x1, a.x2)
      );
    }
    return (
      a.x1 === b.x1 &&
      Math.max(a.y1, a.y2) >= Math.min(b.y1, b.y2) &&
      Math.max(b.y1, b.y2) >= Math.min(a.y1, a.y2)
    );
  }
  const ends = [
    { x: a.x1, y: a.y1 },
    { x: a.x2, y: a.y2 },
  ];
  const otherEnds = [
    { x: b.x1, y: b.y1 },
    { x: b.x2, y: b.y2 },
  ];
  return ends.some((p) => onRun(p, b)) || otherEnds.some((p) => onRun(p, a));
}

/** The room a supply or ground symbol, or a flag, takes beside its point. */
function terminalBox(t: DiagramTerminal): Box {
  if (t.kind === 'flag') {
    const length = 9 + (t.text ?? '').length * 6.4 + 12;
    if (t.side === 'right') return { x1: t.x, y1: t.y - 10, x2: t.x + length, y2: t.y + 10 };
    if (t.side === 'left') return { x1: t.x - length, y1: t.y - 10, x2: t.x, y2: t.y + 10 };
    const dy = t.side === 'up' ? -1 : 1;
    return {
      x1: t.x - length / 2,
      y1: Math.min(t.y, t.y + dy * 26),
      x2: t.x + length / 2,
      y2: Math.max(t.y, t.y + dy * 26),
    };
  }
  return t.kind === 'supply'
    ? { x1: t.x - 24, y1: t.y - 26, x2: t.x + 24, y2: t.y }
    : { x1: t.x - 12, y1: t.y, x2: t.x + 12, y2: t.y + 22 };
}

export function routeFlags(layout: DiagramLayout): DiagramLayout {
  const flagsOf = new Map<number, DiagramTerminal[]>();
  for (const t of layout.terminals) {
    if (t.kind === 'flag') flagsOf.set(t.net, [...(flagsOf.get(t.net) ?? []), t]);
  }
  // A flag pointing left is at a leg that faces away from the lanes: its net keeps its flags.
  const candidates = [...flagsOf.entries()]
    .filter(([, flags]) => flags.length >= 2 && flags.every((f) => f.side !== 'left'))
    // The ones with the fewest ends first: they need the least room.
    .sort((a, b) => a[1].length - b[1].length || a[0] - b[0]);
  if (candidates.length === 0) return layout;

  const right = layout.width - MARGIN;
  const bottom = layout.height - MARGIN;
  const partBoxes: { id: string; box: Box }[] = layout.parts.map((part) => ({
    id: part.id,
    box: part.box
      ? {
          x1: part.x - CLEAR,
          y1: part.y + part.box.top - CLEAR,
          x2: part.x + part.width + CLEAR,
          y2: part.y + part.box.top + part.box.height + CLEAR,
        }
      : {
          x1: part.x + CLEAR,
          y1: part.y - SYMBOL_HALF_HEIGHT,
          x2: part.x + part.width - CLEAR,
          y2: part.y + SYMBOL_HALF_HEIGHT,
        },
  }));
  /** The part whose leg ends where a flag stands, if a leg does. */
  const ownerAt = (p: Point) =>
    layout.parts.find((part) => part.pins.some((pin) => pin.x === p.x && pin.y === p.y))?.id;
  const legTips: { net: number | null; point: Point }[] = layout.parts.flatMap((part) =>
    part.pins.map((pin) => ({ net: pin.net, point: { x: pin.x, y: pin.y } })),
  );
  /** Every wire drawn so far, by net, routed ones included. */
  const drawn: { net: number; run: Segment }[] = layout.nets.flatMap((net, index) =>
    net.segments.map((run) => ({ net: index, run })),
  );

  const routed = new Map<number, { runs: Segment[]; dots: Point[] }>();
  let lanesRight = 0;
  let lanesBelow = 0;
  for (const [net, flags] of candidates) {
    if (routed.size >= MAX_ROUTED) break;
    const laneX = right + FIRST_LANE + lanesRight * LANE_GAP;
    const laneY = bottom + FIRST_LANE + lanesBelow * LANE_GAP;
    const usesBelow = flags.some((f) => f.side === 'down');
    // Each flag's way to the lanes: a leg pointing down drops to the lane underneath and runs
    // across it; any other goes straight right, a flag standing on a wire's end carrying
    // that wire on. A run leaving a leg the way the leg points moves away from its own part.
    const runs: { run: Segment; besides?: string }[] = [];
    const ends: number[] = [];
    for (const flag of flags) {
      if (flag.side === 'down') {
        runs.push({
          run: { x1: flag.x, y1: flag.y, x2: flag.x, y2: laneY },
          besides: ownerAt(flag),
        });
        runs.push({ run: { x1: flag.x, y1: laneY, x2: laneX, y2: laneY } });
        ends.push(laneY);
      } else {
        runs.push({
          run: { x1: flag.x, y1: flag.y, x2: laneX, y2: flag.y },
          besides: flag.side === 'right' ? ownerAt(flag) : undefined,
        });
        ends.push(flag.y);
      }
    }
    const top = Math.min(...ends);
    const foot = Math.max(...ends);
    if (foot > top) runs.push({ run: { x1: laneX, y1: top, x2: laneX, y2: foot } });

    // Nothing else of this net's own flags stands in the way: they are taken away.
    const otherTerminals = layout.terminals.filter((t) => t.net !== net || t.kind !== 'flag');
    const fits = runs.every(
      ({ run, besides }) =>
        !partBoxes.some(({ id, box }) => id !== besides && runsInto(run, box)) &&
        !otherTerminals.some((t) => runsInto(run, terminalBox(t))) &&
        !drawn.some((other) => other.net !== net && seemsJoined(run, other.run)) &&
        !legTips.some(
          (tip) =>
            tip.net !== net &&
            onRun(tip.point, run) &&
            !(tip.point.x === run.x1 && tip.point.y === run.y1),
        ),
    );
    if (!fits) continue;

    // A dot where a wire meets the lane between its ends, and where one ends on a bottom run.
    const dots: Point[] = ends.filter((y) => between(y, top, foot)).map((y) => ({ x: laneX, y }));
    if (usesBelow) {
      const drops = flags.filter((f) => f.side === 'down').map((f) => f.x);
      const westmost = Math.min(...drops);
      for (const x of drops) if (x !== westmost) dots.push({ x, y: laneY });
    }
    routed.set(net, { runs: runs.map(({ run }) => run), dots });
    for (const { run } of runs) drawn.push({ net, run });
    lanesRight += 1;
    if (usesBelow) lanesBelow += 1;
  }
  if (routed.size === 0) return layout;

  return {
    ...layout,
    width: right + FIRST_LANE + (lanesRight - 1) * LANE_GAP + MARGIN,
    height:
      lanesBelow > 0 ? bottom + FIRST_LANE + (lanesBelow - 1) * LANE_GAP + MARGIN : layout.height,
    nets: layout.nets.map((net, index) => {
      const route = routed.get(index);
      return route
        ? { ...net, segments: [...net.segments, ...route.runs], dots: [...net.dots, ...route.dots] }
        : net;
    }),
    terminals: layout.terminals.filter((t) => !(t.kind === 'flag' && routed.has(t.net))),
  };
}
