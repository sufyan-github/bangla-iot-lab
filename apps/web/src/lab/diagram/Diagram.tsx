import { partsOf, type CircuitComponent } from '@banglalab/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { downloadPng, downloadSvg, printDiagram } from './export';
import { useT } from '../../i18n';
import { LED_PAINT } from '../parts';
import { useLab } from '../store';
import { currentFlows } from './flow';
import { layoutDiagram, type DiagramNet, type DiagramPart } from './layout';
import { PartSymbol, type SymbolState } from './symbols';

const INK = 'var(--color-ink)';
const SELECTION = '#e8a21a';
/** Where the notebook view is remembered on the device. */
const NOTEBOOK_KEY = 'banglalab.diagramNotebook';
/** Where showing the measured values is remembered (D-122). */
const VALUES_KEY = 'banglalab.diagramValues';
/** The notebook view's heading (the circuit's name and the date) and the gap before its parts list. */
const HEAD = 56;
const LIST_GAP = 22;
const LIST_LINE = 18;
/** Text for a file or a printer, in the fonts a computer or phone is likely to have. */
const FONTS = "'Noto Sans Bengali', 'Noto Sans', 'Nirmala UI', 'Vrinda', sans-serif";

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function saveFlag(key: string, on: boolean): void {
  try {
    localStorage.setItem(key, on ? '1' : '0');
  } catch {
    // Private mode: the choice lasts for this visit.
  }
}

/** How far apart the lines of a part's name and values are. */
const LINE = 13;

/**
 * Where a part's name and its measured values are written (D-122). The
 * values are always the line under the part's own name, so two parts whose
 * names meet between rows are never mixed up: a name above the symbol moves
 * up a line to make room for them.
 */
function namePlaces(part: DiagramPart, withValues: boolean) {
  const place = labelPlace(part);
  if (!withValues) return { name: place, values: null };
  // A battery's name has its voltage under it, and the values under that.
  if (part.component.type === 'battery') {
    return { name: place, values: { ...place, y: place.y + 2 * LINE + 2 } };
  }
  const name = place.y < 0 ? { ...place, y: place.y - LINE } : place;
  return { name, values: { ...name, y: name.y + LINE } };
}

/** Which way a flag's stem leaves the wire. */
const STEM = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] } as const;

/** Where a symbol's name and value are written, relative to its left edge and the baseline. */
function labelPlace(part: DiagramPart): {
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
} {
  const { type } = part.component;
  if (type === 'battery') return { x: -6, y: -3, anchor: 'end' };
  if (type === 'transistor') return { x: 6, y: -27, anchor: 'middle' };
  if (type === 'potentiometer') {
    const wiperUp = part.pins.some((pin) => pin.name === 'wiper' && pin.side === 'up');
    return { x: 40, y: wiperUp ? 24 : -17, anchor: 'middle' };
  }
  if (type === 'ldr') return { x: 40, y: -32, anchor: 'middle' };
  // An LED's arrows and a button's plunger are above the line, so their names go below it.
  if (type === 'led' || type === 'button') return { x: 40, y: 27, anchor: 'middle' };
  return { x: 40, y: -19, anchor: 'middle' };
}

/**
 * The circuit as a schematic diagram, drawn from the breadboard and kept in
 * step with it. It is for reading, not editing: tapping a symbol selects that
 * part, so its settings and its place on the breadboard are easy to find.
 *
 * The notebook view (D-121) draws it as a student copies it into a practical
 * notebook: black on white, with the circuit's name, the date and a list of
 * its parts and their values; it can be printed, or saved as a picture.
 */
export function Diagram() {
  const circuit = useLab((s) => s.circuit);
  const result = useLab((s) => s.result);
  const pressed = useLab((s) => s.pressed);
  const selectedId = useLab((s) => s.selectedId);
  const { select } = useLab.getState();
  const name = useLab((s) => s.name);
  const { t, quantity, locale } = useT();
  const layout = useMemo(() => layoutDiagram(circuit), [circuit]);
  const [notebook, setNotebook] = useState(() => readFlag(NOTEBOOK_KEY));
  const [showValues, setShowValues] = useState(() => readFlag(VALUES_KEY));
  const svgRef = useRef<SVGSVGElement>(null);
  const chooseNotebook = (on: boolean) => {
    setNotebook(on);
    saveFlag(NOTEBOOK_KEY, on);
  };
  const chooseValues = (on: boolean) => {
    setShowValues(on);
    saveFlag(VALUES_KEY, on);
  };
  /** A part's voltage and current now, as they are written beside it; null while stopped. */
  const measured = (id: string): string | null => {
    const reading = showValues ? result?.readings[id] : undefined;
    if (!reading) return null;
    // Below a millivolt is leakage in the model, not something a meter would show.
    const volts = Math.abs(reading.voltage) < 1e-3 ? 0 : reading.voltage;
    return `${quantity(volts, 'V')}, ${quantity(Math.abs(reading.current), 'A')}`;
  };
  // While the circuit runs, moving dashes show where current flows and which way.
  const legCurrents = result?.legCurrents;
  const flows = useMemo(
    () => (legCurrents && !notebook ? currentFlows(layout, legCurrents) : []),
    [layout, legCurrents, notebook],
  );

  const frameRef = useRef<HTMLDivElement>(null);
  // Measured values reach further than names: room for them on every side.
  const side = showValues && result ? 72 : 0;
  const over = showValues && result ? 14 : 0;
  const fitWidth = layout.width + 2 * side;
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    // Fill the width when the diagram is small; never shrink below a readable size.
    const measure = () =>
      setZoom(Math.min(1.7, Math.max(0.85, (frame.clientWidth - 24) / fitWidth)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [fitWidth]);

  const valueOf = (component: CircuitComponent): string | null => {
    if (component.type === 'battery') return quantity(component.props.voltage, 'V');
    if (component.type === 'resistor' || component.type === 'potentiometer') {
      return quantity(component.props.resistance, 'Ω');
    }
    if (component.type === 'capacitor') return quantity(component.props.capacitance, 'F');
    return null;
  };
  const stateOf = (component: CircuitComponent): SymbolState => ({
    brightness: notebook ? 0 : (result?.readings[component.id]?.led?.brightness ?? 0),
    glow: component.type === 'led' ? LED_PAINT[component.props.color].on : '#ffffff',
    closed:
      (component.type === 'switch' && component.props.closed) || pressed.includes(component.id),
  });
  const railName = (net: DiagramNet) =>
    net.kind === 'ground'
      ? 'GND'
      : net.source?.type === 'battery'
        ? `+${quantity(net.source.voltage, 'V')}`
        : (net.source?.label ?? '5V');

  // The notebook view: the drawing under a heading, then the list of parts.
  const listed = partsOf(circuit).map((component) => ({
    id: component.id,
    kind: t(`part.${component.type}`),
    value:
      valueOf(component) ?? (component.type === 'led' ? t(`color.${component.props.color}`) : ''),
  }));
  const drawingWidth = fitWidth;
  const drawingHeight = layout.height + 2 * over;
  const pageWidth = Math.max(drawingWidth, 400);
  const columns = listed.length > 8 && pageWidth >= 640 ? 2 : 1;
  const perColumn = Math.ceil(listed.length / columns);
  const listTop = HEAD + drawingHeight + LIST_GAP;
  const viewWidth = notebook ? pageWidth : drawingWidth;
  const viewHeight = notebook ? listTop + 24 + perColumn * LIST_LINE + 10 : drawingHeight;
  const fileName = `${(name || 'lab').replace(/[\\/:*?"<>|]+/g, ' ').trim()} - ${t('diagram.fileName')}`;

  if (partsOf(circuit).length === 0) {
    return (
      <div className="diagram-paper flex min-h-0 flex-1 items-center justify-center p-6">
        <p className="max-w-sm text-center text-ink-soft" data-testid="diagram-empty">
          {t('diagram.empty')}
        </p>
      </div>
    );
  }

  const tool = 'btn btn-quiet min-h-9 px-2.5 text-sm';
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line bg-surface px-3 py-1.5"
        data-testid="diagram-tools"
      >
        <button
          type="button"
          data-testid="diagram-notebook"
          aria-pressed={notebook}
          title={t('diagram.notebookHint')}
          onClick={() => chooseNotebook(!notebook)}
          className="chip min-h-9 px-3 text-sm font-semibold"
        >
          {t('diagram.notebook')}
        </button>
        <button
          type="button"
          data-testid="diagram-values"
          aria-pressed={showValues}
          title={t('diagram.valuesHint')}
          onClick={() => chooseValues(!showValues)}
          className="chip min-h-9 px-3 text-sm font-semibold"
        >
          {t('diagram.values')}
        </button>
        {showValues && !result && (
          <span className="text-sm text-ink-soft" data-testid="diagram-values-off">
            {t('diagram.valuesOff')}
          </span>
        )}
        {notebook && (
          <>
            <button
              type="button"
              data-testid="diagram-print"
              onClick={() => svgRef.current && printDiagram(svgRef.current)}
              className={tool}
            >
              {t('diagram.print')}
            </button>
            <button
              type="button"
              data-testid="diagram-png"
              onClick={() => svgRef.current && void downloadPng(svgRef.current, fileName)}
              className={tool}
            >
              {t('diagram.png')}
            </button>
            <button
              type="button"
              data-testid="diagram-svg"
              onClick={() => svgRef.current && downloadSvg(svgRef.current, fileName)}
              className={tool}
            >
              {t('diagram.svg')}
            </button>
          </>
        )}
      </div>
      <div
        ref={frameRef}
        className={`min-h-0 flex-1 overflow-auto py-4 ${notebook ? 'diagram-notebook' : 'diagram-paper'}`}
        data-testid="diagram"
        data-notebook={notebook}
      >
        <svg
          ref={svgRef}
          role="img"
          aria-label={t('lab.viewDiagram')}
          viewBox={`0 0 ${viewWidth} ${viewHeight}`}
          width={viewWidth * zoom}
          height={viewHeight * zoom}
          fontFamily={notebook ? FONTS : undefined}
          className="mx-auto block select-none"
          onPointerDown={() => select(null)}
        >
          {notebook && (
            <g data-testid="diagram-heading" stroke="none" fill={INK}>
              <text x={16} y={24} fontSize={17} fontWeight={700}>
                {name}
              </text>
              <text x={16} y={43} fontSize={11.5}>
                {t('diagram.date', {
                  date: new Date().toLocaleDateString(locale === 'en' ? 'en-GB' : 'bn-BD'),
                })}
              </text>
              <path d={`M16 ${HEAD - 4}H${pageWidth - 16}`} stroke={INK} strokeWidth={1} />
            </g>
          )}
          <g
            transform={
              notebook
                ? `translate(${(pageWidth - layout.width) / 2} ${HEAD + over})`
                : side || over
                  ? `translate(${side} ${over})`
                  : undefined
            }
          >
            <g
              fill="none"
              stroke={INK}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {layout.nets.map((net, index) => (
                <g key={index} data-net={net.kind} data-legs={net.legs.join(' ')}>
                  {net.segments.map((s, i) => (
                    <path key={i} d={`M${s.x1} ${s.y1}L${s.x2} ${s.y2}`} />
                  ))}
                  {net.dots.map((dot, i) => (
                    <circle key={i} cx={dot.x} cy={dot.y} r={3.6} fill={INK} stroke="none" />
                  ))}
                  {net.groundAt && (
                    <path
                      d={`M${net.groundAt.x} ${net.groundAt.y}h16v9m-10 0h20m-16 5h12m-8.5 5h5`}
                    />
                  )}
                  {net.labelAt && (
                    <text
                      x={net.labelAt.x - 8}
                      y={net.labelAt.y + 4}
                      textAnchor="end"
                      fontSize={12}
                      fontWeight={700}
                      stroke="none"
                      fill={
                        notebook ? INK : net.kind === 'supply' ? 'var(--color-danger)' : '#2f6fd0'
                      }
                    >
                      {railName(net)}
                    </text>
                  )}
                </g>
              ))}

              {flows.length > 0 && (
                <g
                  data-testid="diagram-flow"
                  stroke="#e8a21a"
                  strokeWidth={3.4}
                  strokeDasharray="5 9"
                  pointerEvents="none"
                >
                  {flows.map((flow, index) => (
                    <path
                      key={index}
                      className="wire-flow"
                      data-ma={(flow.amperes * 1000).toFixed(2)}
                      d={`M${flow.from.x} ${flow.from.y}L${flow.to.x} ${flow.to.y}`}
                    />
                  ))}
                </g>
              )}

              {layout.terminals.map((terminal, index) => {
                const net = layout.nets[terminal.net]!;
                const { x, y } = terminal;
                if (terminal.kind === 'ground') {
                  return (
                    <path
                      key={index}
                      data-terminal="ground"
                      d={`M${x} ${y}v8m-10 0h20m-16 5h12m-8.5 5h5`}
                    />
                  );
                }
                if (terminal.kind === 'supply') {
                  return (
                    <g key={index} data-terminal="supply">
                      <path d={`M${x} ${y}v-8m-8 0h16`} stroke="var(--color-danger)" />
                      <text
                        x={x}
                        y={y - 13}
                        textAnchor="middle"
                        fontSize={11}
                        fontWeight={700}
                        stroke="none"
                        fill="var(--color-danger)"
                      >
                        {railName(net)}
                      </text>
                    </g>
                  );
                }
                // A flag: a short stem, then the name of the net it belongs to.
                const [dx, dy] = STEM[terminal.side];
                const text = terminal.text ?? railName(net);
                const width = text.length * 6.4 + 10;
                const cx = x + dx * (9 + width / 2);
                const cy = y + dy * 17;
                return (
                  <g key={index} data-terminal="flag" data-flag={text}>
                    <path d={`M${x} ${y}l${dx * 9} ${dy * 9}`} />
                    <rect
                      x={cx - width / 2}
                      y={cy - 8}
                      width={width}
                      height={16}
                      rx={4}
                      fill="var(--color-amber-soft)"
                      stroke="var(--color-amber-deep)"
                      strokeWidth={1.2}
                    />
                    <text
                      x={cx}
                      y={cy + 3.8}
                      textAnchor="middle"
                      fontSize={10.5}
                      fontWeight={700}
                      stroke="none"
                      fill="var(--color-amber-deep)"
                    >
                      {text}
                    </text>
                  </g>
                );
              })}

              {layout.parts.map((part) => {
                const reading = part.box ? null : measured(part.id);
                const { name: place, values: readingAt } = namePlaces(part, reading !== null);
                const value = valueOf(part.component);
                const selected = part.id === selectedId;
                const top = part.box ? part.box.top - 14 : -34;
                const height = part.box ? part.box.height + 28 : 68;
                return (
                  <g
                    key={part.id}
                    data-symbol={part.id}
                    data-type={part.component.type}
                    data-selected={selected}
                    transform={`translate(${part.x} ${part.y})`}
                    style={{ cursor: 'pointer' }}
                    onPointerDown={(event) => {
                      event.stopPropagation();
                      select(part.id);
                    }}
                  >
                    <rect
                      x={-6}
                      y={top}
                      width={part.width + 12}
                      height={height}
                      rx={10}
                      stroke="none"
                      fill={selected && !notebook ? SELECTION : 'transparent'}
                      fillOpacity={0.28}
                    />
                    <PartSymbol part={part} name={part.id} state={stateOf(part.component)} />
                    {!part.box && (
                      <text
                        x={place.x}
                        y={place.y}
                        textAnchor={place.anchor}
                        fontSize={11.5}
                        stroke="none"
                        fill={INK}
                      >
                        <tspan fontWeight={700}>{part.id}</tspan>
                        {value && (
                          <tspan
                            fill="var(--color-ink-soft)"
                            {...(part.component.type === 'battery'
                              ? { x: place.x, dy: 14 }
                              : { dx: 5 })}
                          >
                            {value}
                          </tspan>
                        )}
                      </text>
                    )}
                    {reading !== null && readingAt && (
                      <text
                        x={readingAt.x}
                        y={readingAt.y}
                        textAnchor={readingAt.anchor}
                        fontSize={10.5}
                        fontWeight={600}
                        // An edge of paper round the letters, so a wire behind them does not hide them.
                        stroke="var(--color-surface)"
                        strokeWidth={4}
                        paintOrder="stroke"
                        fill={notebook ? INK : 'var(--color-accent)'}
                        data-reading={part.id}
                      >
                        {reading}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          </g>
          {notebook && (
            <g data-testid="diagram-parts" stroke="none" fill={INK} fontSize={11.5}>
              <path d={`M16 ${listTop - 8}H${pageWidth - 16}`} stroke={INK} strokeWidth={1} />
              <text x={16} y={listTop + 10} fontSize={13} fontWeight={700}>
                {t('diagram.partsList')}
              </text>
              {listed.map((entry, index) => {
                const column = Math.floor(index / perColumn);
                const x = 16 + column * (pageWidth / 2);
                const y = listTop + 30 + (index % perColumn) * LIST_LINE;
                return (
                  <text key={entry.id} x={x} y={y} data-listed={entry.id}>
                    <tspan fontWeight={700}>{entry.id}</tspan>
                    <tspan x={x + 62}>{entry.kind}</tspan>
                    {entry.value && <tspan dx={10}>{entry.value}</tspan>}
                  </text>
                );
              })}
            </g>
          )}
        </svg>
      </div>
    </div>
  );
}
