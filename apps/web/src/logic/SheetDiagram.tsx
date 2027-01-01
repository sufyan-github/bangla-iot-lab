import { sheetName, sheetPorts, sheetSize, type LogicSheet } from '@banglalab/shared';
import { evaluateSheet, type SheetState } from '@banglalab/simulation';
import { useMemo } from 'react';
import { CELL, ElementBody, HIGH } from '../lab/sheet-parts';
import { pathOf, portOutward, portPoint, wirePoints } from '../lab/SheetView';

interface Spot {
  x: number;
  y: number;
}
/**
 * Where the wires of one output part: every place from which they go three ways
 * or more. A dot is drawn there, as wires that only cross have none.
 */
function partings(paths: readonly Spot[][]): Spot[] {
  const runs = paths.flatMap((points) =>
    points.slice(1).flatMap((to, i) => {
      const from = points[i]!;
      return from.x === to.x && from.y === to.y ? [] : [[from, to] as const];
    }),
  );
  const spots = new Map(paths.flat().map((p) => [`${p.x},${p.y}`, p]));
  return [...spots.values()].filter((p) => {
    const ways = new Set<string>();
    for (const [a, b] of runs) {
      const upright = a.x === b.x;
      if (upright ? p.x !== a.x : p.y !== a.y) continue;
      const [at, low, high] = upright
        ? [p.y, Math.min(a.y, b.y), Math.max(a.y, b.y)]
        : [p.x, Math.min(a.x, b.x), Math.max(a.x, b.x)];
      if (at > low && at <= high) ways.add(`${upright}-`);
      if (at >= low && at < high) ways.add(`${upright}+`);
    }
    return ways.size > 2;
  });
}

/**
 * A logic sheet drawn to look at, not to edit (D-147): the same gate symbols,
 * wires and names as the logic sheet itself, cropped to the circuit. The
 * switches are as given (all off unless `on` names some), or the whole sheet as
 * `state` has it, for a circuit that remembers (D-167); and wires and lamps
 * that are high are lit, as on the sheet.
 */
export function SheetDiagram({
  sheet,
  on = [],
  state: given,
  label,
  testId,
}: {
  sheet: LogicSheet;
  /** Labels of the switches that are on. */
  on?: readonly string[];
  /** What the sheet was worked out to be, its own switches and flip-flops included. */
  state?: SheetState;
  /** What the picture shows, for screen readers. */
  label: string;
  testId?: string;
}) {
  const shown = useMemo(
    () =>
      given
        ? sheet
        : {
            ...sheet,
            elements: sheet.elements.map((e) =>
              e.kind === 'input' ? { ...e, on: on.includes(e.label ?? '') } : e,
            ),
          },
    [sheet, on, given],
  );
  const state = useMemo(() => given ?? evaluateSheet(shown, 0), [shown, given]);

  // Crop to the circuit, with room for the names written beside it.
  const box = shown.elements.reduce(
    (b, e) => {
      const { w, h } = sheetSize(e);
      return {
        left: Math.min(b.left, e.x),
        top: Math.min(b.top, e.y),
        right: Math.max(b.right, e.x + w),
        bottom: Math.max(b.bottom, e.y + h),
      };
    },
    { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity },
  );
  const pad = 1.5;
  // A name is written beside each switch and lamp: room for the longest.
  const beside = (...kinds: string[]) =>
    Math.max(
      pad,
      ...shown.elements
        .filter((e) => kinds.includes(e.kind))
        .map((e) => (12 + 10 * sheetName(e).length) / CELL),
    );
  const [before, after] = [beside('input', 'button'), beside('output')];
  const x0 = (box.left - before) * CELL;
  const y0 = (box.top - pad) * CELL;
  const width = (box.right - box.left + before + after) * CELL;
  const height = (box.bottom - box.top + 2 * pad) * CELL;
  const byId = new Map(shown.elements.map((e) => [e.id, e]));

  const wires = shown.wires.flatMap((wire) => {
    const [fromId, fromPort] = wire.from.split('.');
    const [toId, toPort] = wire.to.split('.');
    const from = byId.get(fromId!);
    const to = byId.get(toId!);
    if (!from || !to) return [];
    const points = wirePoints(
      portPoint(from, fromPort!),
      portPoint(to, toPort!),
      portOutward(from, fromPort!),
      portOutward(to, toPort!),
      wire.mid,
    );
    return [{ wire, points }];
  });
  const sources = [...new Set(wires.map(({ wire }) => wire.from))];

  return (
    <svg
      viewBox={`${x0} ${y0} ${width} ${height}`}
      className="h-auto w-full text-ink"
      style={{ maxHeight: '60vh' }}
      role="img"
      aria-label={label}
      data-testid={testId}
    >
      {wires.map(({ wire, points }) => {
        return (
          <path
            key={wire.id}
            d={pathOf(points)}
            fill="none"
            stroke={state.levels[wire.from] ? HIGH : 'currentColor'}
            strokeWidth={1.8}
            strokeLinejoin="round"
          />
        );
      })}
      {sources.flatMap((source) =>
        partings(wires.filter((w) => w.wire.from === source).map((w) => w.points)).map((p) => (
          <circle
            key={`${source}-${p.x}-${p.y}`}
            cx={p.x * CELL}
            cy={p.y * CELL}
            r={3.5}
            fill={state.levels[source] ? HIGH : 'currentColor'}
          />
        )),
      )}
      {shown.elements.map((element) => {
        const ports = sheetPorts(element);
        return (
          <g key={element.id} transform={`translate(${element.x * CELL} ${element.y * CELL})`}>
            <ElementBody element={element} state={state} label={sheetName(element)} />
            {[...ports.inputs, ...ports.outputs].map((port) => {
              const point = portPoint({ ...element, x: 0, y: 0 }, port);
              const outward = portOutward(element, port);
              const leg = ports.inputs.includes(port) ? 12 : 10;
              return (
                <path
                  key={port}
                  d={`M${point.x * CELL} ${point.y * CELL}l${-outward.x * leg} ${-outward.y * leg}`}
                  stroke={state.levels[`${element.id}.${port}`] ? HIGH : 'currentColor'}
                  strokeWidth={1.6}
                />
              );
            })}
            {['input', 'button', 'output'].includes(element.kind) && (
              <text
                x={element.kind === 'output' ? sheetSize(element).w * CELL + 6 : -6}
                y={(sheetSize(element).h * CELL) / 2 + 5}
                fontSize={15}
                fontWeight={700}
                textAnchor={element.kind === 'output' ? 'start' : 'end'}
                fill="currentColor"
              >
                {sheetName(element)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
