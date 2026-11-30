import type { MessageKey } from '@banglalab/i18n';
import {
  MAX_LABEL,
  SHEET_DELAYS,
  SHEET_GATES,
  SHEET_HEIGHT,
  SHEET_MEMORY_KINDS,
  SHEET_PRESET_KINDS,
  SHEET_TURNING_KINDS,
  SHEET_WIDE_GATES,
  SHEET_WIDTH,
  addSheetElement,
  nextFacing,
  blockAsSheet,
  connectBus,
  connectSheet,
  copyFromSheet,
  makeBlock,
  moveSheetElements,
  pasteIntoSheet,
  removeBlock,
  removeFromSheet,
  removeManyFromSheet,
  pinGroupOf,
  sheetPinGroups,
  setSheetDelay,
  setSheetElement,
  sheetName,
  sheetPorts,
  sheetSize,
  type LogicSheet,
  type SheetElement,
  type SheetError,
  type SheetClip,
  type SheetFacing,
  type SheetKind,
} from '@banglalab/shared';
import {
  circuitFromTable,
  evaluateSheet,
  readExpression,
  nextSheetClockChange,
  sheetShownValues,
  sheetTruthTable,
  simplestSum,
  simplestTerms,
  type SheetState,
  type SheetTruthTable,
} from '@banglalab/simulation';
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { useT } from '../i18n';
import { useLab } from './store';
import { downloadPng, printDiagram } from './diagram/export';
import { KMap } from './KMap';
import { CELL, ElementBody, HIGH, ToolGlyph, type SheetTool } from './sheet-parts';
import { TimingDiagram } from './TimingDiagram';
import { TimingTrace, timingSignals } from './timing';

const LOW = 'var(--color-line)';

/** What was copied last; it outlives the view, so it can be pasted into another project. */
let sheetClipboard: SheetClip | null = null;

type Point = { x: number; y: number };
/** A step (dx, dy) as it is once an element facing this way has turned with it, about its middle. */
const TURN: Record<SheetFacing, (dx: number, dy: number) => [number, number]> = {
  east: (dx, dy) => [dx, dy],
  south: (dx, dy) => [-dy, dx],
  west: (dx, dy) => [-dx, -dy],
  north: (dx, dy) => [dy, -dx],
};
/** How far each way of facing turns a gate's symbol, in degrees. */
const ANGLE: Record<SheetFacing, number> = { east: 0, south: 90, west: 180, north: 270 };
const RIGHT: Point = { x: 1, y: 0 };
const LEFT: Point = { x: -1, y: 0 };

/**
 * Where a port sits, in grid steps: inputs on the left edge and outputs on the
 * right, turned round with the element when it faces another way.
 */
function portPoint(element: SheetElement, port: string): Point {
  const { inputs, outputs } = sheetPorts(element);
  const side = inputs.includes(port) ? inputs : outputs;
  const index = side.indexOf(port);
  // Spread evenly down the side: one in the middle, two at the thirds, and so on.
  const { w, h } = sheetSize(element);
  const [dx, dy] = TURN[element.facing ?? 'east'](
    (inputs.includes(port) ? 0 : w) - w / 2,
    (h * (index + 1)) / (side.length + 1) - h / 2,
  );
  return { x: element.x + w / 2 + dx, y: element.y + h / 2 + dy };
}

/** The way out of an element at a port, one grid step: right of an output, left of an input, turned. */
function portOutward(element: SheetElement, port: string): Point {
  const [dx, dy] = TURN[element.facing ?? 'east'](
    sheetPorts(element).inputs.includes(port) ? -1 : 1,
    0,
  );
  return { x: dx, y: dy };
}

/**
 * A wire's path from an output at a to an input at b, in grid steps, drawn in
 * right angles; leaving and reaching a turned element the way its pins point.
 */
function wirePath(a: Point, b: Point, out: Point = RIGHT, into: Point = LEFT): string {
  if (out.x !== 1 || into.x !== -1) {
    const [a1, b1] = [
      { x: a.x + out.x, y: a.y + out.y },
      { x: b.x + into.x, y: b.y + into.y },
    ];
    const middle = (a1.x + b1.x) / 2;
    return `M${a.x * CELL} ${a.y * CELL}L${a1.x * CELL} ${a1.y * CELL}H${middle * CELL}V${b1.y * CELL}H${b1.x * CELL}L${b.x * CELL} ${b.y * CELL}`;
  }
  const middle = b.x > a.x ? (a.x + b.x) / 2 : a.x + 1;
  return b.x > a.x
    ? `M${a.x * CELL} ${a.y * CELL}H${middle * CELL}V${b.y * CELL}H${b.x * CELL}`
    : `M${a.x * CELL} ${a.y * CELL}H${(a.x + 1) * CELL}V${(Math.max(a.y, b.y) + 2) * CELL}H${(b.x - 1) * CELL}V${b.y * CELL}H${b.x * CELL}`;
}

/**
 * Works the sheet out as time passes, stopping at every clock change so no
 * edge is lost, and notes each moment's levels for the timing diagram.
 */
function useSheetState(
  sheet: LogicSheet,
  trace: TimingTrace,
  clock: () => number,
  /** How long each gate takes to answer; 0 settles at once. */
  delayMs: number,
): SheetState {
  const last = useRef<SheetState | undefined>(undefined);
  const [state, setState] = useState<SheetState>(() => evaluateSheet(sheet, 0));
  useEffect(() => {
    const ports = timingSignals(sheet).map((signal) => signal.port);
    const stepping = delayMs > 0;
    const work = (at: number, before: SheetState | undefined) => {
      const next = evaluateSheet(sheet, at, before, { oneStep: stepping });
      trace.record(at, next.levels, ports);
      return next;
    };
    let key = '';
    const publish = (next: SheetState) => {
      last.current = next;
      const nextKey = JSON.stringify([next.levels, next.memory, next.unsettled]);
      if (nextKey !== key) {
        key = nextKey;
        setState(next);
      }
    };
    let time = clock();
    publish(work(time, last.current));
    // Time matters with a clock anywhere (inside a block too), or while changes ripple through.
    if (nextSheetClockChange(sheet, time) === Infinity && !stepping) return;
    let frame = 0;
    const tick = () => {
      const now = clock();
      let current = last.current;
      if (stepping) {
        // One gate delay at a time, and a step at each clock change, so no edge is missed.
        for (let steps = 0; steps < 5000; steps++) {
          const at = Math.min(time + delayMs, nextSheetClockChange(sheet, time));
          if (at > now) break;
          current = work(at, current);
          time = at;
        }
        if (current) publish(current);
      } else {
        for (let at = nextSheetClockChange(sheet, time); at <= now;) {
          current = work(at, current);
          at = nextSheetClockChange(sheet, at);
        }
        time = now;
        publish(work(now, current));
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [sheet, trace, clock, delayMs]);
  return state;
}

/** The toolbar's groups: what is placed on the sheet, by what it does. */
const TOOL_GROUPS: { id: string; items: SheetTool[] }[] = [
  { id: 'select', items: ['select', 'pan'] },
  { id: 'io', items: ['input', 'button', 'const', 'output', 'clock'] },
  { id: 'gates', items: ['AND', 'OR', 'NOT', 'NAND', 'NOR', 'XOR', 'XNOR', 'BUF'] },
  {
    id: 'blocks',
    items: ['MUX', 'MUX4', 'MUX8', 'DMX4', 'DEC', 'ENC4', 'PENC', 'BCD7', 'HEX', 'SEG7'],
  },
  { id: 'arith', items: ['FA', 'ADD4', 'SUB4', 'CMP4'] },
  { id: 'memory', items: ['SRL', 'DL', 'SRFF', 'DFF', 'JKFF', 'TFF', 'CNT', 'REG', 'RAM'] },
];

/** How much bigger than the page's width the sheet may be drawn. */
const ZOOMS = [1, 1.5, 2, 3] as const;
const MEMORY: readonly string[] = SHEET_MEMORY_KINDS;
const PRESETS: readonly string[] = SHEET_PRESET_KINDS;
const TURNING: readonly string[] = SHEET_TURNING_KINDS;
const GATES: readonly string[] = SHEET_GATES;

/** A truth table being written to build a circuit from, with what was typed for it. */
interface Building {
  inputs: number;
  outputs: boolean[];
  text: string;
  /** True when the text typed cannot be read. */
  bad: boolean;
  nand: boolean;
  /** True while asking whether to replace what is on the sheet. */
  asking: boolean;
}

/**
 * The logic sheet: switches, lamps, clocks, gates and flip-flops drawn as
 * symbols and joined port to port. It works out as pure logic while it is open.
 */
export function SheetView() {
  const main = useLab((s) => s.sheet);
  const openBlockId = useLab((s) => s.openBlockId);
  // While a block is open, its inside is what is shown, worked out and changed.
  const inside = useMemo(
    () => (openBlockId ? blockAsSheet(main, openBlockId) : null),
    [main, openBlockId],
  );
  const sheet = inside ?? main;
  const openBlock = useLab((s) => s.openBlock);
  // A block that is no longer there (an undo took it away) closes.
  useEffect(() => {
    if (openBlockId && !inside) openBlock(null);
  }, [openBlockId, inside, openBlock]);
  const openName = openBlockId ? main.blocks?.find((b) => b.id === openBlockId)?.name : null;
  const { editSheet, undoSheet, redoSheet } = useLab.getState();
  const canUndo = useLab((s) => s.sheetPast.length > 0);
  const canRedo = useLab((s) => s.sheetFuture.length > 0);
  const { t } = useT();
  // The sheet's own time, from when it was opened; the timing diagram counts in it.
  const start = useRef(performance.now());
  const clock = useCallback(() => performance.now() - start.current, []);
  const [trace] = useState(() => new TimingTrace());
  const delayMs = main.delayMs ?? 0;
  // The push button held down now, if one is. It is never saved: the sheet is worked out
  // with it pressed, while the sheet that is kept has it up.
  const [pressed, setPressed] = useState<string | null>(null);
  const live = useMemo(
    () =>
      pressed
        ? {
            ...sheet,
            elements: sheet.elements.map((e) => (e.id === pressed ? { ...e, on: true } : e)),
          }
        : sheet,
    [sheet, pressed],
  );
  // Let go anywhere, even off the sheet, and the button comes up.
  useEffect(() => {
    if (!pressed) return;
    const release = () => setPressed(null);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      window.removeEventListener('blur', release);
    };
  }, [pressed]);
  const state = useSheetState(live, trace, clock, delayMs);
  // Whether the toolbar has tools beyond its right edge, scrolled out of sight.
  const toolbar = useRef<HTMLDivElement>(null);
  const [toolsBeyond, setToolsBeyond] = useState(false);
  // The "Your blocks" group widens the toolbar when the sheet has blocks.
  const hasBlocks = (sheet.blocks ?? []).length > 0;
  const measureToolbar = useCallback(() => {
    const bar = toolbar.current;
    if (bar) setToolsBeyond(bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 1);
  }, []);
  useEffect(() => {
    const bar = toolbar.current;
    if (!bar) return;
    measureToolbar();
    const watcher = new ResizeObserver(measureToolbar);
    watcher.observe(bar);
    return () => watcher.disconnect();
  }, [measureToolbar, hasBlocks]);
  const [timing, setTiming] = useState(false);
  // What the displays and lamps show, for a lesson's checks.
  useEffect(() => {
    useLab.getState().setSheetValues(sheetShownValues(sheet, state));
  }, [sheet, state]);
  const [tool, setTool] = useState<SheetTool>('select');
  /** The elements chosen, or one wire. */
  const [selection, setSelection] = useState<string[]>([]);
  const selected = selection.length === 1 ? selection[0]! : null;
  const [clip, setClip] = useState<SheetClip | null>(sheetClipboard);
  /** The name being typed for a new block, while its form is open. */
  const [blockName, setBlockName] = useState<string | null>(null);
  /** A box being dragged out over the background to choose what is inside it. */
  const [box, setBox] = useState<{
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    adding: boolean;
  } | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [problem, setProblem] = useState<SheetError | null>(null);
  /** The table made, or 'none' when the button was pressed and the sheet has none. */
  const [table, setTable] = useState<SheetTruthTable | 'none' | null>(null);
  /** Elements being dragged: where the pointer started, and how far they have come. */
  const [drag, setDrag] = useState<{
    ids: string[];
    tapped: string;
    sx: number;
    sy: number;
    dx: number;
    dy: number;
    moved: boolean;
  } | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  /** The box the sheet scrolls in, when it is drawn bigger than it. */
  const scroller = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState<(typeof ZOOMS)[number]>(1);
  /** The sheet being moved by hand: where the pointer and the scroll were when it started. */
  const [panning, setPanning] = useState<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  const [building, setBuilding] = useState<Building | null>(null);

  // A table made earlier no longer fits a changed sheet.
  useEffect(() => setTable(null), [sheet]);

  const apply = (edit: (s: LogicSheet) => ReturnType<typeof addSheetElement>) => {
    const result = editSheet(edit);
    setProblem(result.ok ? null : result.error);
    return result;
  };
  /** The grid step under the pointer. */
  const gridAt = (event: PointerEvent) => {
    const box = svg.current!.getBoundingClientRect();
    return {
      x: ((event.clientX - box.left) / box.width) * SHEET_WIDTH,
      y: ((event.clientY - box.top) / box.height) * SHEET_HEIGHT,
    };
  };

  const isElement = (id: string) => sheet.elements.some((e) => e.id === id);
  const chosen = selection.filter(isElement);
  /** Where an element is drawn: moved along with a drag. */
  const place = (e: SheetElement) =>
    drag?.ids.includes(e.id) ? { ...e, x: e.x + drag.dx, y: e.y + drag.dy } : e;

  const onBackground = (event: PointerEvent) => {
    setPending(null);
    const at = gridAt(event);
    if (tool === 'pan') {
      const box = scroller.current;
      if (box)
        setPanning({
          x: event.clientX,
          y: event.clientY,
          left: box.scrollLeft,
          top: box.scrollTop,
        });
      return;
    }
    if (tool === 'select') {
      // Dragging over the background chooses what the box takes in.
      const adding = event.shiftKey || event.ctrlKey || event.metaKey;
      if (!adding) setSelection([]);
      setBox({ x0: at.x, y0: at.y, x1: at.x, y1: at.y, adding });
      return;
    }
    const block = tool.startsWith('block:') ? tool.slice('block:'.length) : undefined;
    const result = apply((s) =>
      addSheetElement(
        s,
        block ? 'SUB' : (tool as SheetKind),
        Math.floor(at.x - 1),
        Math.floor(at.y - 1),
        block,
      ),
    );
    if (result.ok) setSelection(result.id ? [result.id] : []);
  };
  const removeSelection = () => {
    if (selected && !isElement(selected)) apply((s) => removeFromSheet(s, selected));
    else if (chosen.length > 0) apply((s) => removeManyFromSheet(s, chosen));
    setSelection([]);
  };
  const copySelection = () => {
    if (chosen.length === 0) return;
    sheetClipboard = copyFromSheet(sheet, chosen);
    setClip(sheetClipboard);
  };
  const paste = () => {
    if (!clip) return;
    const result = apply((s) => pasteIntoSheet(s, clip));
    if (result.ok) setSelection(result.ids ?? []);
  };
  // Keys, while the sheet is open: not while typing in a field.
  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keys.current = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
    const command = event.ctrlKey || event.metaKey;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (selection.length === 0) return;
      event.preventDefault();
      removeSelection();
    } else if (command && event.key.toLowerCase() === 'c') {
      copySelection();
    } else if (command && event.key.toLowerCase() === 'v') {
      event.preventDefault();
      paste();
    } else if (command && event.key.toLowerCase() === 'a') {
      event.preventDefault();
      setSelection(sheet.elements.map((e) => e.id));
    } else if (event.key === 'Escape') {
      setSelection([]);
      setPending(null);
    } else if (event.key.toLowerCase() === 'r' && !command) {
      // R turns the chosen gate, switch or lamp a quarter clockwise.
      const [only] = selection;
      const element = selection.length === 1 && sheet.elements.find((e) => e.id === only);
      if (!element || !TURNING.includes(element.kind)) return;
      apply((s) => setSheetElement(s, element.id, { facing: nextFacing(element.facing) }));
    } else if (event.key === ' ' && !target?.closest('button, a')) {
      // Space holds down the push button that is chosen, as a finger would.
      const [only] = selection;
      const button = selection.length === 1 && sheet.elements.find((e) => e.id === only);
      if (!button || button.kind !== 'button') return;
      event.preventDefault();
      if (pressed !== button.id) setPressed(button.id);
    }
  };
  useEffect(() => {
    const listener = (event: KeyboardEvent) => keys.current(event);
    const up = (event: KeyboardEvent) => event.key === ' ' && setPressed(null);
    window.addEventListener('keydown', listener);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', listener);
      window.removeEventListener('keyup', up);
    };
  }, []);
  /** A tap on a pin group's bar: the first chooses it, the second joins the two by a bus. */
  const onGroup = (group: string) => {
    if (pending && pending !== group) {
      const from = pending;
      apply((s) =>
        pinGroupOf(s, from) ? connectBus(s, from, group) : { ok: false, error: 'not-bus' },
      );
      setPending(null);
    } else setPending(group === pending ? null : group);
  };
  const onPort = (port: string) => {
    if (pending && pinGroupOf(sheet, pending)) {
      // A single pin cannot join a group.
      setProblem('not-bus');
      setPending(null);
      return;
    }
    if (pending && pending !== port) {
      apply((s) => connectSheet(s, pending, port));
      setPending(null);
    } else setPending(port === pending ? null : port);
  };

  const selectedElement = sheet.elements.find((e) => e.id === selected);
  const nameOf = (id: string) => {
    const element = sheet.elements.find((e) => e.id === id);
    return element ? sheetName(element) : id;
  };
  const floating = state.floating.filter((port) => !port.startsWith('OUT'));
  const blocks = sheet.blocks ?? [];
  const toolName = (id: SheetTool) =>
    id === 'select' || id === 'pan'
      ? t(`sheet.tool.${id}`)
      : id.startsWith('block:')
        ? (blocks.find((b) => `block:${b.id}` === id)?.name ?? id)
        : kindName(id as SheetKind);
  const groups = [
    ...TOOL_GROUPS,
    ...(blocks.length > 0
      ? [{ id: 'yours', items: blocks.map((b) => `block:${b.id}` as SheetTool) }]
      : []),
  ];
  const toolBlock = tool.startsWith('block:') ? tool.slice('block:'.length) : null;
  const kindName = (kind: SheetKind) =>
    (SHEET_GATES as readonly string[]).includes(kind)
      ? kind
      : t(`sheet.kind.${kind}` as MessageKey);
  const isWideGate = (kind?: SheetKind) =>
    kind !== undefined && (SHEET_WIDE_GATES as readonly string[]).includes(kind);

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="sheet">
      {/*
        One row that scrolls sideways when it is too wide, so the sheet keeps its room; a
        fade at the edge shows there is more.
      */}
      <div className="relative border-b border-line bg-surface">
        <div
          ref={toolbar}
          onScroll={measureToolbar}
          className="flex items-end gap-x-3 overflow-x-auto px-3 py-2 [scrollbar-width:thin]"
          role="toolbar"
          aria-label={t('lab.viewSheet')}
        >
          {groups.map((group) => (
            <div
              key={group.id}
              className="shrink-0"
              role="group"
              aria-label={
                group.id === 'select' ? undefined : t(`sheet.group.${group.id}` as MessageKey)
              }
            >
              {group.id !== 'select' && (
                <span className="mb-0.5 block px-1 text-xs font-semibold text-ink-faint">
                  {t(`sheet.group.${group.id}` as MessageKey)}
                </span>
              )}
              <div className="flex gap-0.5 rounded-xl bg-paper p-1">
                {group.items.map((id) => (
                  <button
                    key={id}
                    type="button"
                    data-testid={`sheet-tool-${id}`}
                    aria-pressed={tool === id}
                    title={toolName(id)}
                    onClick={() => {
                      setTool(id);
                      setPending(null);
                    }}
                    className={`flex min-h-11 items-center gap-1 whitespace-nowrap rounded-lg px-2 text-sm font-medium ${
                      tool === id
                        ? 'bg-surface text-ink shadow-sm ring-2 ring-amber'
                        : 'text-ink-soft hover:bg-surface/60 hover:text-ink'
                    }`}
                  >
                    <ToolGlyph id={id} />
                    <span
                      className={
                        (SHEET_GATES as readonly string[]).includes(id) ? 'font-mono text-xs' : ''
                      }
                    >
                      {toolName(id)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        {toolsBeyond && (
          <div
            aria-hidden
            data-testid="sheet-tools-more"
            className="pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-surface"
          />
        )}
      </div>
      <div className="flex items-center gap-3 border-b border-line bg-paper px-4 py-1.5">
        <p className="min-w-0 flex-1 text-sm text-ink-soft">
          {pending && pinGroupOf(sheet, pending)
            ? t('sheet.hint.bus')
            : pending
              ? t('sheet.hint.wire')
              : tool === 'select' || tool === 'pan'
                ? t('sheet.hint.select')
                : t('sheet.hint.place')}
        </p>
        {/* How big the sheet is drawn: bigger than the page, it scrolls, or is moved by hand. */}
        <div className="flex shrink-0 items-center gap-1" data-testid="sheet-zoom">
          <button
            type="button"
            data-testid="sheet-zoom-out"
            aria-label={t('lab.zoomOut')}
            title={t('lab.zoomOut')}
            disabled={zoom === ZOOMS[0]}
            onClick={() => setZoom(ZOOMS[Math.max(0, ZOOMS.indexOf(zoom) - 1)]!)}
            className="chip min-h-9 min-w-9 justify-center px-2 text-base disabled:opacity-40"
          >
            −
          </button>
          <span className="w-12 text-center text-sm tabular-nums" data-testid="sheet-zoom-level">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            data-testid="sheet-zoom-in"
            aria-label={t('lab.zoomIn')}
            title={t('lab.zoomIn')}
            disabled={zoom === ZOOMS.at(-1)}
            onClick={() => setZoom(ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(zoom) + 1)]!)}
            className="chip min-h-9 min-w-9 justify-center px-2 text-base disabled:opacity-40"
          >
            +
          </button>
          {zoom !== 1 && (
            <button
              type="button"
              data-testid="sheet-zoom-fit"
              onClick={() => {
                setZoom(1);
                if (tool === 'pan') setTool('select');
              }}
              className="chip min-h-9 px-2.5 text-sm"
            >
              {t('sheet.zoomFit')}
            </button>
          )}
        </div>
      </div>
      {openBlockId && (
        <div
          data-testid="sheet-block-open"
          className="flex flex-wrap items-center gap-2 border-b border-line bg-mat-soft px-4 py-2 text-sm"
        >
          <span className="flex-1 text-accent">
            {t('sheet.insideBlock', { name: openName ?? '' })}
          </span>
          <button
            type="button"
            data-testid="sheet-block-done"
            onClick={() => {
              openBlock(null);
              setSelection([]);
            }}
            className="btn btn-primary min-h-9"
          >
            {t('sheet.blockDone')}
          </button>
        </div>
      )}
      <div ref={scroller} className="min-h-0 flex-1 overflow-auto bg-paper p-3">
        <svg
          ref={svg}
          data-testid="sheet-canvas"
          data-zoom={zoom}
          viewBox={`0 0 ${SHEET_WIDTH * CELL} ${SHEET_HEIGHT * CELL}`}
          // Zoomed in, the sheet is wider than its box, which scrolls; the grid stays 40 × 24.
          style={{ width: `${zoom * 100}%`, maxWidth: `${zoom * 60}rem` }}
          className={`block touch-none rounded-xl bg-surface text-ink ${
            tool === 'pan' ? (panning ? 'cursor-grabbing' : 'cursor-grab') : ''
          }`}
          onPointerDown={(event) => {
            // Moving the sheet by hand starts wherever the pointer goes down on it.
            if (tool === 'pan' || event.target === event.currentTarget) onBackground(event);
          }}
          onPointerMove={(event) => {
            if (panning) {
              const box = scroller.current;
              if (box) {
                box.scrollLeft = panning.left - (event.clientX - panning.x);
                box.scrollTop = panning.top - (event.clientY - panning.y);
              }
              return;
            }
            const at = gridAt(event);
            if (box) setBox({ ...box, x1: at.x, y1: at.y });
            if (!drag) return;
            const dx = Math.round(at.x - drag.sx);
            const dy = Math.round(at.y - drag.sy);
            if (dx !== drag.dx || dy !== drag.dy) setDrag({ ...drag, dx, dy, moved: true });
          }}
          onPointerLeave={() => setPanning(null)}
          onPointerUp={() => {
            setPanning(null);
            if (box) {
              const [left, right] = [Math.min(box.x0, box.x1), Math.max(box.x0, box.x1)];
              const [top, bottom] = [Math.min(box.y0, box.y1), Math.max(box.y0, box.y1)];
              // A box takes in every element it touches; a tap with no drag takes in nothing.
              if (right - left > 0.3 || bottom - top > 0.3) {
                const inBox = sheet.elements
                  .filter(
                    (e) =>
                      e.x < right &&
                      e.x + sheetSize(e).w > left &&
                      e.y < bottom &&
                      e.y + sheetSize(e).h > top,
                  )
                  .map((e) => e.id);
                setSelection(box.adding ? [...new Set([...chosen, ...inBox])] : inBox);
              }
              setBox(null);
            }
            if (!drag) return;
            if (drag.moved) apply((s) => moveSheetElements(s, drag.ids, drag.dx, drag.dy));
            else {
              const element = sheet.elements.find((e) => e.id === drag.tapped);
              // A tap on a switch turns it over; on a constant, changes it between 0 and 1.
              if (element?.kind === 'input' || element?.kind === 'const')
                apply((s) => setSheetElement(s, element.id, { on: !element.on }));
            }
            setDrag(null);
          }}
        >
          <defs>
            <pattern id="sheet-grid" width={CELL} height={CELL} patternUnits="userSpaceOnUse">
              <circle cx={0} cy={0} r={1.1} fill="var(--color-line)" />
            </pattern>
          </defs>
          <rect
            width={SHEET_WIDTH * CELL}
            height={SHEET_HEIGHT * CELL}
            fill="url(#sheet-grid)"
            pointerEvents="none"
            data-print="skip"
          />
          {[...new Set(sheet.wires.flatMap((w) => (w.bus ? [w.bus] : [])))].map((bus) => {
            const wires = sheet.wires.filter((w) => w.bus === bus);
            const owner = (port: string) => sheet.elements.find((e) => e.id === port.split('.')[0]);
            const from = owner(wires[0]!.from);
            const to = owner(wires[0]!.to);
            if (!from || !to) return null;
            const middle = (element: SheetElement, ports: string[]) => {
              const points = ports.map((port) => portPoint(place(element), port.split('.')[1]!));
              return {
                x: points[0]!.x,
                y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
              };
            };
            const a = middle(
              from,
              wires.map((w) => w.from),
            );
            const b = middle(
              to,
              wires.map((w) => w.to),
            );
            const d = wirePath(a, b);
            // The value it carries, the first wire the smallest bit.
            const value = wires.reduce(
              (sum, w, bit) => sum + (state.levels[w.from] ? 1 << bit : 0),
              0,
            );
            const chosenBus = selected === bus;
            const label = { x: ((a.x + b.x) / 2) * CELL, y: Math.min(a.y, b.y) * CELL };
            return (
              <g
                key={bus}
                data-bus={bus}
                data-value={value}
                data-width={wires.length}
                pointerEvents={tool === 'pan' ? 'none' : undefined}
              >
                <path
                  d={d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={16}
                  onPointerDown={() => setSelection([bus])}
                />
                <path
                  d={d}
                  fill="none"
                  stroke={
                    chosenBus ? 'var(--color-ink)' : value > 0 ? HIGH : 'var(--color-ink-soft)'
                  }
                  strokeWidth={chosenBus ? 7 : 5.5}
                  strokeLinejoin="round"
                  pointerEvents="none"
                />
                <g transform={`translate(${label.x} ${label.y - 9})`} pointerEvents="none">
                  <rect x={-15} y={-8} width={30} height={14} rx={7} fill="var(--color-ink)" />
                  <text
                    y={3}
                    textAnchor="middle"
                    fontSize={9}
                    fontFamily="monospace"
                    fill="var(--color-paper)"
                  >
                    {wires.length}:{value.toString(16).toUpperCase()}
                  </text>
                </g>
              </g>
            );
          })}
          {sheet.wires
            .filter((wire) => !wire.bus)
            .map((wire) => {
              const [fromId, fromPort] = wire.from.split('.');
              const [toId, toPort] = wire.to.split('.');
              const from = sheet.elements.find((e) => e.id === fromId);
              const to = sheet.elements.find((e) => e.id === toId);
              if (!from || !to) return null;
              const d = wirePath(
                portPoint(place(from), fromPort!),
                portPoint(place(to), toPort!),
                portOutward(from, fromPort!),
                portOutward(to, toPort!),
              );
              const high = state.levels[wire.from] === true;
              return (
                <g
                  key={wire.id}
                  data-wire={wire.id}
                  data-high={high ? 'true' : 'false'}
                  pointerEvents={tool === 'pan' ? 'none' : undefined}
                >
                  <path
                    d={d}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={12}
                    onPointerDown={() => setSelection([wire.id])}
                  />
                  <path
                    d={d}
                    fill="none"
                    stroke={selected === wire.id ? 'var(--color-ink)' : high ? HIGH : LOW}
                    strokeWidth={selected === wire.id ? 3.5 : 2.5}
                    pointerEvents="none"
                  />
                </g>
              );
            })}
          {sheet.elements.map((element) => {
            const at = place(element);
            const ports = sheetPorts(element);
            return (
              <g
                key={element.id}
                data-element={element.id}
                data-kind={element.kind}
                data-high={
                  element.kind === 'output'
                    ? String(state.levels[`${element.id}.a`] === true)
                    : element.kind === 'input' ||
                        element.kind === 'button' ||
                        element.kind === 'const' ||
                        MEMORY.includes(element.kind)
                      ? String(state.levels[`${element.id}.q`] === true)
                      : undefined
                }
                data-facing={element.facing}
                pointerEvents={tool === 'pan' ? 'none' : undefined}
                transform={`translate(${at.x * CELL} ${at.y * CELL})`}
              >
                <rect
                  width={sheetSize(element).w * CELL}
                  height={sheetSize(element).h * CELL}
                  rx={6}
                  data-selected={selection.includes(element.id) ? 'true' : undefined}
                  fill={selection.includes(element.id) ? 'var(--color-amber-soft)' : 'transparent'}
                  className="cursor-grab"
                  onPointerDown={(event) => {
                    event.stopPropagation();
                    setPending(null);
                    // Shift (or Ctrl) adds to the elements chosen, or takes one out again.
                    const adding = event.shiftKey || event.ctrlKey || event.metaKey;
                    // A push button is held down for as long as the pointer is.
                    if (element.kind === 'button' && !adding) setPressed(element.id);
                    let ids: string[];
                    if (adding) {
                      ids = chosen.includes(element.id)
                        ? chosen.filter((id) => id !== element.id)
                        : [...chosen, element.id];
                      setSelection(ids);
                      if (!ids.includes(element.id)) return;
                    } else {
                      // Dragging one of several chosen moves them all.
                      ids = chosen.includes(element.id) ? chosen : [element.id];
                      setSelection(ids);
                    }
                    const grid = gridAt(event);
                    setDrag({
                      ids,
                      tapped: element.id,
                      sx: grid.x,
                      sy: grid.y,
                      dx: 0,
                      dy: 0,
                      moved: false,
                    });
                  }}
                />
                <g pointerEvents="none">
                  {/* A turned gate's symbol turns with it; its name stays upright, in a corner. */}
                  <g
                    transform={
                      element.facing && GATES.includes(element.kind)
                        ? `rotate(${ANGLE[element.facing]} ${(sheetSize(element).w * CELL) / 2} ${(sheetSize(element).h * CELL) / 2})`
                        : undefined
                    }
                  >
                    <ElementBody
                      element={element}
                      state={state}
                      label={element.facing ? '' : sheetName(element)}
                      block={blocks.find((b) => b.id === element.block)}
                    />
                  </g>
                  {element.facing && GATES.includes(element.kind) && (
                    <text x={3} y={9} fontSize={8} fill="var(--color-ink-soft)">
                      {sheetName(element)}
                    </text>
                  )}
                  <text
                    x={sheetSize(element).w * CELL - 3}
                    y={9}
                    fontSize={8}
                    textAnchor="end"
                    fill="var(--color-ink-soft)"
                  >
                    {element.kind === 'input' ||
                    element.kind === 'button' ||
                    element.kind === 'const' ||
                    element.kind === 'output' ||
                    element.kind === 'clock' ||
                    MEMORY.includes(element.kind) ||
                    (element.label && !(SHEET_GATES as readonly string[]).includes(element.kind))
                      ? sheetName(element)
                      : ''}
                  </text>
                </g>
                {sheetPinGroups(element).map((group) => {
                  const points = group.ports.map((port) =>
                    portPoint({ ...element, x: 0, y: 0 }, port.split('.')[1]!),
                  );
                  const top = points[0]!.y * CELL - 7;
                  const bottom = points.at(-1)!.y * CELL + 7;
                  const x = group.side === 'input' ? -15 : sheetSize(element).w * CELL + 9;
                  return (
                    <rect
                      key={group.name}
                      data-group={group.name}
                      x={x}
                      y={top}
                      width={6}
                      height={bottom - top}
                      rx={3}
                      fill={pending === group.name ? HIGH : 'var(--color-ink-faint)'}
                      opacity={pending === group.name ? 1 : 0.55}
                      className="cursor-crosshair"
                      onPointerDown={(event) => {
                        event.stopPropagation();
                        onGroup(group.name);
                      }}
                    />
                  );
                })}
                {[...ports.inputs, ...ports.outputs].map((port) => {
                  const point = portPoint({ ...element, x: 0, y: 0 }, port);
                  const name = `${element.id}.${port}`;
                  // A short leg from the pin into the symbol, the way the element faces.
                  const outward = portOutward(element, port);
                  const leg = ports.inputs.includes(port) ? 12 : 10;
                  return (
                    <g key={port}>
                      <path
                        d={`M${point.x * CELL} ${point.y * CELL}l${-outward.x * leg} ${-outward.y * leg}`}
                        stroke={state.levels[name] ? HIGH : 'currentColor'}
                        strokeWidth={1.6}
                        pointerEvents="none"
                      />
                      <circle
                        data-port={name}
                        cx={point.x * CELL}
                        cy={point.y * CELL}
                        r={pending === name ? 7 : 5}
                        fill={
                          pending === name
                            ? HIGH
                            : state.floating.includes(name)
                              ? 'var(--color-danger)'
                              : 'var(--color-surface)'
                        }
                        stroke="currentColor"
                        strokeWidth={1.4}
                        className="cursor-crosshair"
                        onPointerDown={(event) => {
                          event.stopPropagation();
                          onPort(name);
                        }}
                      />
                    </g>
                  );
                })}
              </g>
            );
          })}
          {box && (
            <rect
              x={Math.min(box.x0, box.x1) * CELL}
              y={Math.min(box.y0, box.y1) * CELL}
              width={Math.abs(box.x1 - box.x0) * CELL}
              height={Math.abs(box.y1 - box.y0) * CELL}
              fill="var(--color-amber-soft)"
              fillOpacity={0.4}
              stroke="var(--color-amber)"
              strokeDasharray="6 4"
              pointerEvents="none"
            />
          )}
        </svg>
        <div className="mt-3 max-w-[60rem] space-y-2 text-sm">
          {problem && (
            <p role="alert" className="font-medium text-danger" data-testid="sheet-problem">
              {t(`sheet.error.${problem}` as MessageKey)}
            </p>
          )}
          {state.unsettled && <p className="font-medium text-danger">{t('sheet.unsettled')}</p>}
          {floating.length > 0 && (
            <p className="text-ink-soft" data-testid="sheet-floating">
              {t('sheet.floating', { count: floating.length })}
            </p>
          )}
          {sheet.elements.length === 0 && <p className="text-ink-soft">{t('sheet.empty')}</p>}
          <div className="flex flex-wrap items-center gap-2">
            {selection.length > 0 && (
              <button
                type="button"
                data-testid="sheet-delete"
                onClick={removeSelection}
                className="min-h-11 rounded-lg border-2 border-line px-3 font-medium hover:border-danger hover:text-danger"
              >
                {selected
                  ? t('sheet.delete', { id: nameOf(selected) })
                  : t('sheet.deleteMany', { count: chosen.length })}
              </button>
            )}
            {chosen.length > 0 && (
              <button
                type="button"
                data-testid="sheet-copy"
                onClick={copySelection}
                className="min-h-11 rounded-lg border-2 border-line px-3 font-medium hover:border-ink-soft"
              >
                {t('sheet.copy')}
              </button>
            )}
            {clip && (
              <button
                type="button"
                data-testid="sheet-paste"
                onClick={paste}
                className="min-h-11 rounded-lg border-2 border-line px-3 font-medium hover:border-ink-soft"
              >
                {t('sheet.paste', { count: clip.elements.length })}
              </button>
            )}
            {selectedElement?.kind === 'SUB' && selectedElement.block && (
              <button
                type="button"
                data-testid="sheet-open-block"
                onClick={() => {
                  openBlock(selectedElement.block!);
                  setSelection([]);
                  setTool('select');
                }}
                className="min-h-11 rounded-lg border-2 border-line px-3 font-medium hover:border-ink-soft"
              >
                {t('sheet.openBlock')}
              </button>
            )}
            {chosen.length > 1 && blockName === null && !openBlockId && (
              <button
                type="button"
                data-testid="sheet-make-block"
                onClick={() => setBlockName('')}
                className="min-h-11 rounded-lg border-2 border-line px-3 font-medium hover:border-ink-soft"
              >
                {t('sheet.makeBlock')}
              </button>
            )}
            {toolBlock && (
              <button
                type="button"
                data-testid="block-forget"
                onClick={() => {
                  const result = apply((s) => removeBlock(s, toolBlock));
                  if (result.ok) setTool('select');
                }}
                className="min-h-11 rounded-lg border-2 border-line px-3 font-medium hover:border-danger hover:text-danger"
              >
                {t('sheet.forgetBlock', { name: toolName(tool) })}
              </button>
            )}
            {selectedElement && (
              <label className="flex items-center gap-2">
                <span className="text-sm text-ink-soft">{t('sheet.label')}</span>
                <input
                  key={selectedElement.id}
                  data-testid="sheet-label"
                  defaultValue={selectedElement.label ?? ''}
                  placeholder={selectedElement.id}
                  maxLength={MAX_LABEL}
                  className="field min-h-11 w-32"
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.currentTarget.blur();
                  }}
                  onBlur={(event) => {
                    if (event.target.value.trim() !== (selectedElement.label ?? '')) {
                      apply((s) =>
                        setSheetElement(s, selectedElement.id, { label: event.target.value }),
                      );
                    }
                  }}
                />
              </label>
            )}
            {isWideGate(selectedElement?.kind) && (
              <fieldset className="flex items-center gap-1.5" data-testid="sheet-inputs">
                <legend className="sr-only">{t('sheet.inputs')}</legend>
                <span className="text-sm text-ink-soft">{t('sheet.inputs')}</span>
                {[2, 3, 4].map((count) => (
                  <button
                    key={count}
                    type="button"
                    aria-pressed={(selectedElement!.inputs ?? 2) === count}
                    onClick={() =>
                      apply((s) => setSheetElement(s, selectedElement!.id, { inputs: count }))
                    }
                    className={`min-h-11 min-w-11 rounded-lg border-2 font-semibold ${
                      (selectedElement!.inputs ?? 2) === count
                        ? 'border-amber bg-amber-soft'
                        : 'border-line'
                    }`}
                  >
                    {count}
                  </button>
                ))}
              </fieldset>
            )}
            {selectedElement?.kind === 'clock' && (
              <label className="flex items-center gap-2">
                {t('sheet.hz', { count: selectedElement.hz ?? 1 })}
                <input
                  type="range"
                  data-testid="sheet-hz"
                  min={0.2}
                  max={10}
                  step={0.2}
                  value={selectedElement.hz ?? 1}
                  onChange={(event) =>
                    apply((s) =>
                      setSheetElement(s, selectedElement.id, {
                        hz: Math.round(Number(event.target.value) * 10) / 10,
                      }),
                    )
                  }
                  className="h-11 w-40 accent-amber"
                />
              </label>
            )}
            {selectedElement && PRESETS.includes(selectedElement.kind) && (
              <label className="flex min-h-11 items-center gap-2 rounded-lg border-2 border-line px-3">
                <input
                  type="checkbox"
                  data-testid="sheet-preset"
                  checked={selectedElement.preset === true}
                  onChange={(event) =>
                    apply((s) =>
                      setSheetElement(s, selectedElement.id, { preset: event.target.checked }),
                    )
                  }
                  className="size-4 accent-amber"
                />
                <span className="font-medium">{t('sheet.preset')}</span>
              </label>
            )}
            {selectedElement && TURNING.includes(selectedElement.kind) && (
              <button
                type="button"
                data-testid="sheet-turn"
                onClick={() =>
                  apply((s) =>
                    setSheetElement(s, selectedElement.id, {
                      facing: nextFacing(selectedElement.facing),
                    }),
                  )
                }
                className="min-h-11 rounded-lg border-2 border-line px-3 font-medium hover:border-ink-soft"
              >
                {t('sheet.turn')}
              </button>
            )}
            <button
              type="button"
              data-testid="sheet-undo"
              disabled={!canUndo}
              onClick={() => undoSheet()}
              className="min-h-11 rounded-lg border-2 border-line px-3 font-medium hover:border-ink-soft disabled:opacity-40"
            >
              {t('sheet.undo')}
            </button>
            <button
              type="button"
              data-testid="sheet-redo"
              disabled={!canRedo}
              onClick={() => redoSheet()}
              className="min-h-11 rounded-lg border-2 border-line px-3 font-medium hover:border-ink-soft disabled:opacity-40"
            >
              {t('sheet.redo')}
            </button>
            <button
              type="button"
              data-testid="sheet-table"
              onClick={() => setTable(sheetTruthTable(sheet) ?? 'none')}
              className="min-h-11 rounded-lg border-2 border-line px-3 font-medium hover:border-ink-soft"
            >
              {t('table.make')}
            </button>
            <fieldset className="flex items-center gap-1" data-testid="sheet-delay">
              <legend className="sr-only">{t('sheet.delay')}</legend>
              <span className="text-sm text-ink-soft">{t('sheet.delay')}</span>
              {SHEET_DELAYS.map((ms) => (
                <button
                  key={ms}
                  type="button"
                  data-testid={`sheet-delay-${ms}`}
                  aria-pressed={delayMs === ms}
                  className="chip min-h-9 px-2.5 text-sm"
                  onClick={() => {
                    // The delay belongs to the whole sheet, even while a block is open.
                    const before = useLab.getState().openBlockId;
                    useLab.getState().openBlock(null);
                    apply((s) => setSheetDelay(s, ms));
                    useLab.getState().openBlock(before);
                  }}
                >
                  {ms === 0 ? t('sheet.delayNone') : `${ms} ms`}
                </button>
              ))}
            </fieldset>
            <button
              type="button"
              data-testid="sheet-build"
              aria-expanded={building !== null}
              onClick={() =>
                setBuilding(
                  building
                    ? null
                    : {
                        inputs: 2,
                        outputs: [false, false, false, false],
                        text: '',
                        bad: false,
                        nand: false,
                        asking: false,
                      },
                )
              }
              className={`min-h-11 rounded-lg border-2 px-3 font-medium hover:border-ink-soft ${
                building ? 'border-amber bg-amber-soft' : 'border-line'
              }`}
            >
              {t('sheet.build')}
            </button>
            <button
              type="button"
              data-testid="sheet-png"
              onClick={() => svg.current && void downloadPng(svg.current, t('sheet.fileName'))}
              className="min-h-11 rounded-lg border-2 border-line px-3 font-medium hover:border-ink-soft"
            >
              {t('sheet.picture')}
            </button>
            <button
              type="button"
              data-testid="sheet-print"
              onClick={() => svg.current && printDiagram(svg.current)}
              className="min-h-11 rounded-lg border-2 border-line px-3 font-medium hover:border-ink-soft"
            >
              {t('sheet.print')}
            </button>
            <button
              type="button"
              data-testid="sheet-timing"
              aria-pressed={timing}
              onClick={() => setTiming(!timing)}
              className={`min-h-11 rounded-lg border-2 px-3 font-medium hover:border-ink-soft ${
                timing ? 'border-amber bg-amber-soft' : 'border-line'
              }`}
            >
              {t('sheet.timing')}
            </button>
          </div>
          {blockName !== null && (
            <form
              data-testid="block-form"
              className="flex flex-wrap items-end gap-2 rounded-[var(--radius-card)] border border-line bg-paper p-3"
              onSubmit={(event) => {
                event.preventDefault();
                const result = apply((s) => makeBlock(s, chosen, blockName));
                if (result.ok) {
                  setBlockName(null);
                  // Ready to put the new block down.
                  if (result.id) setTool(`block:${result.id}`);
                }
              }}
            >
              <p className="w-full text-sm text-ink-soft">{t('sheet.makeBlockAbout')}</p>
              <label className="flex items-center gap-2">
                <span className="text-sm text-ink-soft">{t('sheet.blockName')}</span>
                <input
                  data-testid="block-name"
                  value={blockName}
                  onChange={(event) => setBlockName(event.target.value)}
                  maxLength={MAX_LABEL}
                  required
                  className="field min-h-11 w-40"
                />
              </label>
              <button type="submit" data-testid="block-make" className="btn btn-primary">
                {t('sheet.makeBlock')}
              </button>
              <button type="button" className="btn btn-quiet" onClick={() => setBlockName(null)}>
                {t('sheet.cancel')}
              </button>
            </form>
          )}
          {building && (
            <BuildForm
              building={building}
              onChange={setBuilding}
              onBuild={() => {
                if (sheet.elements.length > 0 && !building.asking) {
                  setBuilding({ ...building, asking: true });
                  return;
                }
                const built = circuitFromTable(building, { nand: building.nand });
                const result = apply((s) =>
                  built
                    ? { ok: true, sheet: { ...s, elements: built.elements, wires: built.wires } }
                    : { ok: false, error: 'full' },
                );
                if (result.ok) {
                  setBuilding(null);
                  setSelection([]);
                  setTool('select');
                }
              }}
            />
          )}
          {timing && <TimingDiagram sheet={sheet} trace={trace} clock={clock} />}
          {table && table !== 'none' && (
            <table className="tabular-nums" data-testid="sheet-truth-table">
              <thead>
                <tr>
                  {[...table.inputs, ...table.outputs].map((id) => (
                    <th key={id} className="px-3 py-1 text-left font-semibold">
                      {nameOf(id)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row, i) => (
                  <tr key={i} className="border-t border-line" data-testid="sheet-row">
                    {[...row.inputs, ...row.outputs].map((level, j) => (
                      <td
                        key={j}
                        className={`px-3 py-1 ${j >= row.inputs.length ? 'font-semibold' : ''}`}
                      >
                        {level ? 1 : 0}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {table && table !== 'none' && (
            <div className="space-y-1" data-testid="sheet-expressions">
              <p className="text-sm text-ink-soft">
                {t('sheet.letters', {
                  list: table.inputs.map((id, i) => `${'ABCD'[i]} = ${nameOf(id)}`).join(', '),
                })}
              </p>
              {table.outputs.map((id, o) => {
                const column = table.rows.map((row) => row.outputs[o]!);
                return (
                  <div key={id} className="space-y-2 pt-2">
                    <p className="font-mono text-lg" data-testid="sheet-expression">
                      {nameOf(id)} = {simplestSum(table.inputs.length, column)}
                    </p>
                    <KMap
                      inputs={table.inputs.length}
                      outputs={column}
                      terms={simplestTerms(table.inputs.length, column)}
                    />
                  </div>
                );
              })}
            </div>
          )}
          {table === 'none' && (
            <p className="text-ink-soft" data-testid="sheet-no-table">
              {t('sheet.noTable')}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * The truth table (or expression) a circuit is built from: how many inputs,
 * the output Y on each row, NAND gates only or not; and, for a sheet that is
 * not empty, whether to replace what is there.
 */
function BuildForm({
  building,
  onChange,
  onBuild,
}: {
  building: Building;
  onChange: (next: Building | null) => void;
  onBuild: () => void;
}) {
  const { t } = useT();
  const { inputs, outputs } = building;
  const letters = ['A', 'B', 'C', 'D'].slice(0, inputs);
  return (
    <form
      data-testid="sheet-build-form"
      className="space-y-3 rounded-[var(--radius-card)] border border-line bg-paper p-3"
      onSubmit={(event) => {
        event.preventDefault();
        onBuild();
      }}
    >
      <p className="text-sm text-ink-soft">{t('sheet.buildAbout')}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-sm text-ink-soft">{t('sheet.inputs')}</span>
        {[1, 2, 3, 4].map((count) => (
          <button
            key={count}
            type="button"
            data-testid={`sheet-build-inputs-${count}`}
            aria-pressed={inputs === count}
            onClick={() =>
              onChange({
                ...building,
                inputs: count,
                outputs: new Array<boolean>(1 << count).fill(false),
                text: '',
                bad: false,
                asking: false,
              })
            }
            className={`min-h-11 min-w-11 rounded-lg border-2 font-semibold ${
              inputs === count ? 'border-amber bg-amber-soft' : 'border-line'
            }`}
          >
            {count}
          </button>
        ))}
      </div>
      <label className="block space-y-1">
        <span className="text-sm text-ink-soft">{t('sheet.expression')}</span>
        <input
          data-testid="sheet-build-expression"
          value={building.text}
          spellCheck={false}
          autoCapitalize="characters"
          onChange={(event) => {
            const text = event.target.value;
            const read = text.trim() ? readExpression(text) : null;
            onChange(
              read
                ? { ...building, ...read, text, bad: false, asking: false }
                : { ...building, text, bad: text.trim() !== '', asking: false },
            );
          }}
          className="field min-h-11 w-full max-w-sm font-mono"
          aria-describedby="sheet-build-expression-hint"
        />
        <span id="sheet-build-expression-hint" className="block text-xs text-ink-faint">
          {t('sheet.expressionHint')}
        </span>
      </label>
      {building.bad && (
        <p role="alert" className="text-sm font-medium text-danger">
          {t('sheet.expressionBad')}
        </p>
      )}
      <table className="tabular-nums" data-testid="sheet-build-table">
        <thead>
          <tr>
            {letters.map((letter) => (
              <th key={letter} className="px-3 py-1 text-left font-semibold">
                {letter}
              </th>
            ))}
            <th className="px-3 py-1 text-left font-semibold">Y</th>
          </tr>
        </thead>
        <tbody>
          {outputs.map((high, row) => (
            <tr key={row} className="border-t border-line">
              {letters.map((letter, i) => (
                <td key={letter} className="px-3 py-0.5">
                  {(row >> (inputs - 1 - i)) & 1}
                </td>
              ))}
              <td className="px-1 py-0.5">
                <button
                  type="button"
                  data-testid="sheet-build-cell"
                  aria-pressed={high}
                  onClick={() =>
                    onChange({
                      ...building,
                      outputs: outputs.map((level, r) => (r === row ? !level : level)),
                      text: '',
                      bad: false,
                      asking: false,
                    })
                  }
                  className={`min-h-9 min-w-11 rounded-lg border-2 font-semibold ${
                    high ? 'border-amber bg-amber-soft' : 'border-line'
                  }`}
                >
                  {high ? 1 : 0}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="font-mono text-lg" data-testid="sheet-build-sum">
        Y = {simplestSum(inputs, outputs)}
      </p>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          data-testid="sheet-build-nand"
          checked={building.nand}
          onChange={(event) => onChange({ ...building, nand: event.target.checked })}
          className="size-4 accent-amber"
        />
        <span>{t('sheet.nandOnly')}</span>
      </label>
      {building.asking && (
        <p role="alert" className="text-sm font-medium" data-testid="sheet-build-asking">
          {t('sheet.buildReplace')}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" data-testid="sheet-build-go" className="btn btn-primary">
          {building.asking ? t('sheet.buildReplaceGo') : t('sheet.buildGo')}
        </button>
        <button type="button" className="btn btn-quiet" onClick={() => onChange(null)}>
          {t('sheet.cancel')}
        </button>
      </div>
    </form>
  );
}
