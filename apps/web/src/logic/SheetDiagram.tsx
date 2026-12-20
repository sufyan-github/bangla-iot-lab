import { sheetName, sheetPorts, sheetSize, type LogicSheet } from '@banglalab/shared';
import { evaluateSheet } from '@banglalab/simulation';
import { useMemo } from 'react';
import { CELL, ElementBody, HIGH } from '../lab/sheet-parts';
import { pathOf, portOutward, portPoint, wirePoints } from '../lab/SheetView';

/**
 * A logic sheet drawn to look at, not to edit (D-147): the same gate symbols,
 * wires and names as the logic sheet itself, cropped to the circuit. The
 * switches are as given (all off unless `on` names some), and wires and lamps
 * that are high are lit, as on the sheet.
 */
export function SheetDiagram({
  sheet,
  on = [],
  label,
  testId,
}: {
  sheet: LogicSheet;
  /** Labels of the switches that are on. */
  on?: readonly string[];
  /** What the picture shows, for screen readers. */
  label: string;
  testId?: string;
}) {
  const shown = useMemo(
    () => ({
      ...sheet,
      elements: sheet.elements.map((e) =>
        e.kind === 'input' ? { ...e, on: on.includes(e.label ?? '') } : e,
      ),
    }),
    [sheet, on],
  );
  const state = useMemo(() => evaluateSheet(shown, 0), [shown]);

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
  const x0 = (box.left - pad) * CELL;
  const y0 = (box.top - pad) * CELL;
  const width = (box.right - box.left + 2 * pad) * CELL;
  const height = (box.bottom - box.top + 2 * pad) * CELL;
  const byId = new Map(shown.elements.map((e) => [e.id, e]));

  return (
    <svg
      viewBox={`${x0} ${y0} ${width} ${height}`}
      className="h-auto w-full text-ink"
      style={{ maxHeight: '60vh' }}
      role="img"
      aria-label={label}
      data-testid={testId}
    >
      {shown.wires.map((wire) => {
        const [fromId, fromPort] = wire.from.split('.');
        const [toId, toPort] = wire.to.split('.');
        const from = byId.get(fromId!);
        const to = byId.get(toId!);
        if (!from || !to) return null;
        const points = wirePoints(
          portPoint(from, fromPort!),
          portPoint(to, toPort!),
          portOutward(from, fromPort!),
          portOutward(to, toPort!),
          wire.mid,
        );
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
            {(element.kind === 'input' || element.kind === 'output') && (
              <text
                x={element.kind === 'input' ? -6 : sheetSize(element).w * CELL + 6}
                y={(sheetSize(element).h * CELL) / 2 + 5}
                fontSize={15}
                fontWeight={700}
                textAnchor={element.kind === 'input' ? 'end' : 'start'}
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
