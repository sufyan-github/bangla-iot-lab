import type { MessageKey } from '@banglalab/i18n';
import {
  MAX_LABEL,
  SHEET_DELAYS,
  SHEET_GATES,
  SHEET_MEMORY_KINDS,
  SHEET_PRESET_KINDS,
  SHEET_TURNING_KINDS,
  SHEET_WIDE_GATES,
  SHEET_WIDTH,
  SHEET_WIDTHS,
  addSheetElement,
  nextFacing,
  portOf,
  setSheetLarge,
  setSheetStrict,
  setSheetVectors,
  setWireRoute,
  sheetBounds,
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
  circuitFromColumns,
  runTestVectors,
  simplestCover,
  simplestProduct,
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
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from 'react';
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
export function portPoint(element: SheetElement, port: string): Point {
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
export function portOutward(element: SheetElement, port: string): Point {
  const [dx, dy] = TURN[element.facing ?? 'east'](
    sheetPorts(element).inputs.includes(port) ? -1 : 1,
    0,
  );
  return { x: dx, y: dy };
}

/**
 * The corners of a wire from an output at a to an input at b, in grid steps,
 * drawn in right angles; leaving and reaching a turned element the way its
 * pins point. `mid` is where the student moved its upright run to.
 */
export function wirePoints(
  a: Point,
  b: Point,
  out: Point = RIGHT,
  into: Point = LEFT,
  mid?: number,
): Point[] {
  if (out.x !== 1 || into.x !== -1) {
    const [a1, b1] = [
      { x: a.x + out.x, y: a.y + out.y },
      { x: b.x + into.x, y: b.y + into.y },
    ];
    const middle = mid ?? (a1.x + b1.x) / 2;
    return [a, a1, { x: middle, y: a1.y }, { x: middle, y: b1.y }, b1, b];
  }
  if (b.x > a.x || mid !== undefined) {
    const middle = mid ?? (a.x + b.x) / 2;
    return [a, { x: middle, y: a.y }, { x: middle, y: b.y }, b];
  }
  const below = Math.max(a.y, b.y) + 2;
  return [
    a,
    { x: a.x + 1, y: a.y },
    { x: a.x + 1, y: below },
    { x: b.x - 1, y: below },
    { x: b.x - 1, y: b.y },
    b,
  ];
}
export const pathOf = (points: Point[]) =>
  points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x * CELL} ${p.y * CELL}`).join('');
/** A wire's path, drawn in right angles. */
const wirePath = (a: Point, b: Point, out?: Point, into?: Point) =>
  pathOf(wirePoints(a, b, out, into));
/** Whether a point lies on a run between two corners. */
const onRun = (p: Point, a: Point, b: Point) =>
  (a.x === b.x && p.x === a.x && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y)) ||
  (a.y === b.y && p.y === a.y && p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x));

/** Clock speeds the slider offers, in hertz. */
const HZ_CHOICES = [0.2, 0.5, 1, 2, 5, 10, 20, 50];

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
  { id: 'io', items: ['input', 'button', 'const', 'output', 'clock', 'PROBE'] },
  { id: 'gates', items: ['AND', 'OR', 'NOT', 'NAND', 'NOR', 'XOR', 'XNOR', 'BUF'] },
  { id: 'wiring', items: ['SPLIT', 'TX', 'RX', 'TRI', 'PULLU', 'PULLD'] },
  {
    id: 'blocks',
    items: ['MUX', 'MUX4', 'MUX8', 'DMX4', 'DEC', 'ENC4', 'PENC', 'BCD7', 'HEX', 'SEG7'],
  },
  { id: 'arith', items: ['FA', 'ADD4', 'SUB4', 'CMP4', 'MUL', 'DIV', 'SHL', 'NEG', 'BITC'] },
  {
    id: 'memory',
    items: ['SRL', 'DL', 'SRFF', 'DFF', 'JKFF', 'TFF', 'CNT', 'REG', 'SHIFT', 'RAM', 'ROM'],
  },
];

/** How big the sheet is drawn: a normal sheet fills its box at 1, a large one at 0.5. */
const ZOOMS = [0.5, 1, 1.5, 2, 3] as const;
const MEMORY: readonly string[] = SHEET_MEMORY_KINDS;
const PRESETS: readonly string[] = SHEET_PRESET_KINDS;
const TURNING: readonly string[] = SHEET_TURNING_KINDS;
const GATES: readonly string[] = SHEET_GATES;

/** A truth table being written to build a circuit from, with what was typed for it. */
interface Building {
  inputs: number;
  /** Each output's column, Y1 first. */
  columns: boolean[][];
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
  // The sheet's own time, from when it was opened; the timing diagram counts in it. Paused,
  // it stands still, and One step moves it on to the next clock change.
  const time = useRef<{ start: number; pausedAt: number | null }>({
    start: performance.now(),
    pausedAt: null,
  });
  const clock = useCallback(
    () => time.current.pausedAt ?? performance.now() - time.current.start,
    [],
  );
  const [paused, setPaused] = useState(false);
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
  const pause = (stop: boolean) => {
    if (stop) time.current.pausedAt = clock();
    else if (time.current.pausedAt !== null) {
      time.current = { start: performance.now() - time.current.pausedAt, pausedAt: null };
    }
    setPaused(stop);
  };
  const step = () => {
    const now = time.current.pausedAt;
    if (now === null) return;
    const next = nextSheetClockChange(live, now);
    if (next !== Infinity) time.current.pausedAt = next;
  };
  const bounds = sheetBounds(sheet);
  /** A large sheet is drawn at the scale of a normal one, so it is twice as big. */
  const scale = bounds.w / SHEET_WIDTH;
  const fit = sheet.large ? 0.5 : 1;
  const hasClock = sheet.elements.some((e) => e.kind === 'clock');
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
  /** One of the steps of the buttons, or anything between them after a pinch. */
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  /** After a pinch: the place on the sheet (0 to 1 across and down) to keep under the fingers. */
  const pinched = useRef<{ across: number; down: number; x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const at = pinched.current;
    const box = scroller.current;
    const drawn = svg.current?.getBoundingClientRect();
    pinched.current = null;
    if (!at || !box || !drawn) return;
    box.scrollLeft += drawn.left + at.across * drawn.width - at.x;
    box.scrollTop += drawn.top + at.down * drawn.height - at.y;
  }, [zoom]);
  /** The sheet being moved by hand: where the pointer and the scroll were when it started. */
  const [panning, setPanning] = useState<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  const [building, setBuilding] = useState<Building | null>(null);
  /** A wire's upright run being dragged sideways, and where it is now. */
  const [routing, setRouting] = useState<{ id: string; mid: number } | null>(null);
  const [vectorsOpen, setVectorsOpen] = useState(false);

  // Two fingers zoom the sheet, about the place between them (D-160).
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    let pinch: { apart: number; zoom: number } | null = null;
    // By box: each finger may be on another element of the sheet.
    const fingers = (event: TouchEvent) =>
      [...event.touches].filter((touch) => box.contains(touch.target as Node));
    const between = ([a, b]: Touch[]) => ({
      apart: Math.max(1, Math.hypot(a!.clientX - b!.clientX, a!.clientY - b!.clientY)),
      x: (a!.clientX + b!.clientX) / 2,
      y: (a!.clientY + b!.clientY) / 2,
    });
    const onStart = (event: TouchEvent) => {
      const down = fingers(event);
      if (down.length < 2) return;
      if (event.cancelable) event.preventDefault();
      // What the first finger had begun is given up.
      setDrag(null);
      setBox(null);
      setPanning(null);
      setRouting(null);
      pinch = { apart: between(down).apart, zoom: zoomRef.current };
    };
    const onMove = (event: TouchEvent) => {
      const drawn = svg.current?.getBoundingClientRect();
      const down = fingers(event);
      if (!pinch || !drawn || down.length < 2) return;
      if (event.cancelable) event.preventDefault();
      const { apart, x, y } = between(down);
      const next = Math.min(ZOOMS.at(-1)!, Math.max(ZOOMS[0], (pinch.zoom * apart) / pinch.apart));
      if (next === zoomRef.current) return;
      pinched.current = {
        across: (x - drawn.left) / drawn.width,
        down: (y - drawn.top) / drawn.height,
        x,
        y,
      };
      setZoom(next);
    };
    const onEnd = () => (pinch = null);
    box.addEventListener('touchstart', onStart, { passive: false });
    box.addEventListener('touchmove', onMove, { passive: false });
    box.addEventListener('touchend', onEnd);
    box.addEventListener('touchcancel', onEnd);
    return () => {
      box.removeEventListener('touchstart', onStart);
      box.removeEventListener('touchmove', onMove);
      box.removeEventListener('touchend', onEnd);
      box.removeEventListener('touchcancel', onEnd);
    };
  }, []);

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
      x: ((event.clientX - box.left) / box.width) * bounds.w,
      y: ((event.clientY - box.top) / box.height) * bounds.h,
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
    // With a wire chosen, a tap on an input branches a new wire to it from the same output.
    const wire =
      !pending && selected ? sheet.wires.find((w) => w.id === selected && !w.bus) : undefined;
    if (wire && portOf(sheet, port)?.side === 'input') {
      apply((s) => connectSheet(s, wire.from, port));
      return;
    }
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
            : selected && sheet.wires.some((w) => w.id === selected && !w.bus)
              ? t('sheet.hint.branch')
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
            disabled={zoom <= ZOOMS[0]}
            onClick={() => setZoom(ZOOMS.findLast((z) => z < zoom) ?? ZOOMS[0])}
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
            disabled={zoom >= ZOOMS.at(-1)!}
            onClick={() => setZoom(ZOOMS.find((z) => z > zoom) ?? ZOOMS.at(-1)!)}
            className="chip min-h-9 min-w-9 justify-center px-2 text-base disabled:opacity-40"
          >
            +
          </button>
          {zoom !== fit && (
            <button
              type="button"
              data-testid="sheet-zoom-fit"
              onClick={() => {
                setZoom(fit);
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
          data-large={sheet.large ? 'true' : undefined}
          viewBox={`0 0 ${bounds.w * CELL} ${bounds.h * CELL}`}
          // Zoomed in, the sheet is wider than its box, which scrolls; a large sheet is drawn
          // at the same scale, so it is twice as wide.
          style={{
            width: `${zoom * scale * 100}%`,
            maxWidth: `${zoom * scale * 60}rem`,
          }}
          className={`block touch-none rounded-xl bg-surface text-ink ${
            tool === 'pan' ? (panning ? 'cursor-grabbing' : 'cursor-grab') : ''
          }`}
          onPointerDown={(event) => {
            // Moving the sheet by hand starts wherever the pointer goes down on it.
            if (tool === 'pan' || event.target === event.currentTarget) onBackground(event);
          }}
          onPointerMove={(event) => {
            if (routing) {
              const mid = Math.round(gridAt(event).x);
              if (mid !== routing.mid) setRouting({ ...routing, mid });
              return;
            }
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
            if (routing) {
              apply((s) => setWireRoute(s, routing.id, routing.mid));
              setRouting(null);
              return;
            }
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
            width={bounds.w * CELL}
            height={bounds.h * CELL}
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
          {(() => {
            // Each plain wire's corners, a moved one where it is being dragged to.
            const plain = sheet.wires.flatMap((wire) => {
              const [fromId, fromPort] = wire.from.split('.');
              const [toId, toPort] = wire.to.split('.');
              const from = sheet.elements.find((e) => e.id === fromId);
              const to = sheet.elements.find((e) => e.id === toId);
              if (wire.bus || !from || !to) return [];
              const out = portOutward(from, fromPort!);
              const into = portOutward(to, toPort!);
              const mid = routing?.id === wire.id ? routing.mid : wire.mid;
              const points = wirePoints(
                portPoint(place(from), fromPort!),
                portPoint(place(to), toPort!),
                out,
                into,
                mid,
              );
              // The upright run the student may drag: the one after the first corner.
              const turned = out.x !== 1 || into.x !== -1;
              const run = points.length === 4 ? 1 : turned ? 2 : -1;
              return [{ wire, points, run }];
            });
            // A dot where a wire leaves another from the same output: a joint.
            const joints = [
              ...new Map(
                plain
                  .flatMap(({ wire, points }) =>
                    points
                      .slice(1, -1)
                      .filter((p) =>
                        plain.some(
                          (other) =>
                            other.wire.id !== wire.id &&
                            other.wire.from === wire.from &&
                            other.points.some((q, i) => i > 0 && onRun(p, other.points[i - 1]!, q)),
                        ),
                      ),
                  )
                  .map((p) => [`${p.x},${p.y}`, p] as const),
              ).values(),
            ];
            return (
              <>
                {plain.map(({ wire, points, run }) => {
                  const d = pathOf(points);
                  const high = state.levels[wire.from] === true;
                  const odd = state.unknown[wire.from];
                  const chosenWire = selected === wire.id;
                  return (
                    <g
                      key={wire.id}
                      data-wire={wire.id}
                      data-high={high ? 'true' : 'false'}
                      data-level={odd}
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
                        stroke={
                          chosenWire
                            ? 'var(--color-ink)'
                            : odd === 'x'
                              ? 'var(--color-danger)'
                              : odd === 'z'
                                ? 'var(--color-ink-faint)'
                                : high
                                  ? HIGH
                                  : LOW
                        }
                        strokeDasharray={odd ? '5 4' : undefined}
                        strokeWidth={chosenWire ? 3.5 : 2.5}
                        pointerEvents="none"
                      />
                      {/* A chosen wire's upright run can be dragged sideways. */}
                      {chosenWire && run > 0 && (
                        <circle
                          data-testid="sheet-wire-handle"
                          cx={points[run]!.x * CELL}
                          cy={((points[run]!.y + points[run + 1]!.y) / 2) * CELL}
                          r={7}
                          fill="var(--color-amber)"
                          stroke="var(--color-ink)"
                          strokeWidth={1.5}
                          className="cursor-ew-resize"
                          onPointerDown={(event) => {
                            event.stopPropagation();
                            setRouting({ id: wire.id, mid: Math.round(points[run]!.x) });
                          }}
                        />
                      )}
                    </g>
                  );
                })}
                {joints.map((p, i) => (
                  <circle
                    key={`joint-${i}`}
                    data-joint
                    cx={p.x * CELL}
                    cy={p.y * CELL}
                    r={4}
                    fill="var(--color-ink-soft)"
                    pointerEvents="none"
                  />
                ))}
              </>
            );
          })()}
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
                data-level={
                  element.kind === 'output'
                    ? state.unknown[`${element.id}.a`]
                    : MEMORY.includes(element.kind)
                      ? state.unknown[`${element.id}.q`]
                      : undefined
                }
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
          {state.clashes.length > 0 && (
            <p className="font-medium text-danger" data-testid="sheet-clash">
              {t('sheet.clash', { count: state.clashes.length })}
            </p>
          )}
          {paused && hasClock && (
            <p className="text-ink-soft" data-testid="sheet-paused">
              {t('sheet.paused')}
            </p>
          )}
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
                  min={0}
                  max={HZ_CHOICES.length - 1}
                  step={1}
                  value={Math.max(
                    0,
                    HZ_CHOICES.findIndex((hz) => hz >= (selectedElement.hz ?? 1)),
                  )}
                  onChange={(event) =>
                    apply((s) =>
                      setSheetElement(s, selectedElement.id, {
                        hz: HZ_CHOICES[Number(event.target.value)]!,
                      }),
                    )
                  }
                  className="h-11 w-40 accent-amber"
                />
              </label>
            )}
            {selectedElement && SHEET_WIDTHS[selectedElement.kind] && (
              <label className="flex items-center gap-2">
                <span className="text-sm text-ink-soft">{t('sheet.bits')}</span>
                <select
                  data-testid="sheet-bits"
                  value={selectedElement.bits ?? SHEET_WIDTHS[selectedElement.kind]!.usual}
                  onChange={(event) =>
                    apply((s) =>
                      setSheetElement(s, selectedElement.id, { bits: Number(event.target.value) }),
                    )
                  }
                  className="field min-h-11"
                >
                  {Array.from(
                    {
                      length:
                        SHEET_WIDTHS[selectedElement.kind]!.max -
                        SHEET_WIDTHS[selectedElement.kind]!.min +
                        1,
                    },
                    (_, i) => SHEET_WIDTHS[selectedElement.kind]!.min + i,
                  ).map((bits) => (
                    <option key={bits} value={bits}>
                      {bits}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {selectedElement?.kind === 'RAM' && (
              <label className="flex items-center gap-2">
                <span className="text-sm text-ink-soft">{t('sheet.ramWords')}</span>
                <select
                  data-testid="sheet-ram-words"
                  value={selectedElement.addr ?? 4}
                  onChange={(event) =>
                    apply((s) =>
                      setSheetElement(s, selectedElement.id, { addr: Number(event.target.value) }),
                    )
                  }
                  className="field min-h-11"
                >
                  {[4, 5, 6].map((addr) => (
                    <option key={addr} value={addr}>
                      {1 << addr}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {selectedElement?.kind === 'ROM' && (
              <label className="flex w-full flex-col gap-1">
                <span className="text-sm text-ink-soft">{t('sheet.romWords')}</span>
                <input
                  key={`${selectedElement.id}:${(selectedElement.words ?? []).join(',')}`}
                  data-testid="sheet-rom-words"
                  defaultValue={Array.from({ length: 16 }, (_, i) =>
                    (selectedElement.words?.[i] ?? 0).toString(16).toUpperCase(),
                  ).join(' ')}
                  spellCheck={false}
                  className="field min-h-11 w-full max-w-xl font-mono"
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.currentTarget.blur();
                  }}
                  onBlur={(event) => {
                    const tokens = event.target.value
                      .trim()
                      .split(/[\s,]+/)
                      .filter(Boolean);
                    if (
                      !tokens.every((token) => /^[0-9a-f]{1,2}$/i.test(token)) ||
                      tokens.length > 16
                    ) {
                      setProblem('rom');
                      return;
                    }
                    apply((s) =>
                      setSheetElement(s, selectedElement.id, {
                        words: tokens.map((token) => parseInt(token, 16)),
                      }),
                    );
                  }}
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
            {hasClock && (
              <div className="flex items-center gap-1" data-testid="sheet-clock-control">
                <button
                  type="button"
                  data-testid="sheet-pause"
                  aria-pressed={paused}
                  onClick={() => pause(!paused)}
                  className={`min-h-11 rounded-lg border-2 px-3 font-medium hover:border-ink-soft ${
                    paused ? 'border-amber bg-amber-soft' : 'border-line'
                  }`}
                >
                  {paused ? t('sheet.run') : t('sheet.pause')}
                </button>
                <button
                  type="button"
                  data-testid="sheet-step"
                  disabled={!paused}
                  onClick={step}
                  className="min-h-11 rounded-lg border-2 border-line px-3 font-medium hover:border-ink-soft disabled:opacity-40"
                >
                  {t('sheet.step')}
                </button>
              </div>
            )}
            <label className="flex min-h-11 items-center gap-2 rounded-lg border-2 border-line px-3">
              <input
                type="checkbox"
                data-testid="sheet-large"
                checked={sheet.large === true}
                onChange={(event) => {
                  const result = apply((s) => setSheetLarge(s, event.target.checked));
                  if (result.ok) setZoom(event.target.checked ? 0.5 : 1);
                }}
                className="size-4 accent-amber"
              />
              <span className="font-medium">{t('sheet.large')}</span>
            </label>
            <label className="flex min-h-11 items-center gap-2 rounded-lg border-2 border-line px-3">
              <input
                type="checkbox"
                data-testid="sheet-strict"
                checked={sheet.strict === true}
                onChange={(event) => apply((s) => setSheetStrict(s, event.target.checked))}
                className="size-4 accent-amber"
              />
              <span className="font-medium">{t('sheet.strict')}</span>
            </label>
            <button
              type="button"
              data-testid="sheet-vectors"
              aria-expanded={vectorsOpen}
              onClick={() => setVectorsOpen(!vectorsOpen)}
              className={`min-h-11 rounded-lg border-2 px-3 font-medium hover:border-ink-soft ${
                vectorsOpen ? 'border-amber bg-amber-soft' : 'border-line'
              }`}
            >
              {t('sheet.tests')}
            </button>
            {selected && sheet.wires.find((w) => w.id === selected)?.mid !== undefined && (
              <button
                type="button"
                data-testid="sheet-route-reset"
                onClick={() => apply((s) => setWireRoute(s, selected, null))}
                className="min-h-11 rounded-lg border-2 border-line px-3 font-medium hover:border-ink-soft"
              >
                {t('sheet.routeReset')}
              </button>
            )}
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
                        columns: [[false, false, false, false]],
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
                const built = circuitFromColumns(building.inputs, building.columns, {
                  nand: building.nand,
                });
                const result = apply((s) =>
                  built
                    ? {
                        ok: true,
                        sheet: {
                          ...s,
                          elements: built.elements,
                          wires: built.wires,
                          // A circuit too big for a normal sheet comes on a large one.
                          ...(built.large ? { large: true as const } : {}),
                        },
                      }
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
          {vectorsOpen && <TestVectors sheet={sheet} apply={apply} nameOf={nameOf} />}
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
                  list: table.inputs.map((id, i) => `${'ABCDEF'[i]} = ${nameOf(id)}`).join(', '),
                })}
              </p>
              {table.outputs.map((id, o) => {
                const column = table.rows.map((row) => row.outputs[o]!);
                const exact = simplestCover(table.inputs.length, column).exact;
                return (
                  <div key={id} className="space-y-2 pt-2">
                    <p className="font-mono text-lg" data-testid="sheet-expression">
                      {nameOf(id)} = {simplestSum(table.inputs.length, column)}
                    </p>
                    <p className="font-mono text-ink-soft" data-testid="sheet-product">
                      <span className="mr-2 font-sans text-sm">{t('sheet.pos')}</span>
                      {nameOf(id)} = {simplestProduct(table.inputs.length, column)}
                    </p>
                    {!exact && <p className="text-sm text-ink-soft">{t('sheet.notExact')}</p>}
                    {table.inputs.length <= 4 && (
                      <KMap
                        inputs={table.inputs.length}
                        outputs={column}
                        terms={simplestTerms(table.inputs.length, column)}
                      />
                    )}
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
 * The truth table (or expression) a circuit is built from: how many inputs (up
 * to six) and outputs (up to four), each output on each row, NAND gates only
 * or not; and, for a sheet that is not empty, whether to replace what is there.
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
  const { inputs, columns } = building;
  const letters = ['A', 'B', 'C', 'D', 'E', 'F'].slice(0, inputs);
  const outName = (o: number) => (columns.length === 1 ? 'Y' : `Y${o + 1}`);
  const blank = (count: number) => new Array<boolean>(1 << count).fill(false);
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
        {[1, 2, 3, 4, 5, 6].map((count) => (
          <button
            key={count}
            type="button"
            data-testid={`sheet-build-inputs-${count}`}
            aria-pressed={inputs === count}
            onClick={() =>
              onChange({
                ...building,
                inputs: count,
                columns: columns.map(() => blank(count)),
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
        <span className="ml-3 text-sm text-ink-soft">{t('sheet.buildOutputs')}</span>
        {[1, 2, 3, 4].map((count) => (
          <button
            key={count}
            type="button"
            data-testid={`sheet-build-outputs-${count}`}
            aria-pressed={columns.length === count}
            onClick={() =>
              onChange({
                ...building,
                columns: Array.from({ length: count }, (_, o) => columns[o] ?? blank(inputs)),
                asking: false,
              })
            }
            className={`min-h-11 min-w-11 rounded-lg border-2 font-semibold ${
              columns.length === count ? 'border-amber bg-amber-soft' : 'border-line'
            }`}
          >
            {count}
          </button>
        ))}
      </div>
      <label className="block space-y-1">
        <span className="text-sm text-ink-soft">
          {t('sheet.expression')} ({outName(0)})
        </span>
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
                ? {
                    ...building,
                    inputs: read.inputs,
                    // The expression is the first output; the others start again at that size.
                    columns: columns.map((_, o) => (o === 0 ? read.outputs : blank(read.inputs))),
                    text,
                    bad: false,
                    asking: false,
                  }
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
      <div className="max-h-96 overflow-auto">
        <table className="tabular-nums" data-testid="sheet-build-table">
          <thead>
            <tr>
              {letters.map((letter) => (
                <th key={letter} className="px-2 py-1 text-left font-semibold">
                  {letter}
                </th>
              ))}
              {columns.map((_, o) => (
                <th key={o} className="px-2 py-1 text-left font-semibold">
                  {outName(o)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {columns[0]!.map((_, row) => (
              <tr key={row} className="border-t border-line">
                {letters.map((letter, i) => (
                  <td key={letter} className="px-2 py-0.5">
                    {(row >> (inputs - 1 - i)) & 1}
                  </td>
                ))}
                {columns.map((column, o) => (
                  <td key={o} className="px-1 py-0.5">
                    <button
                      type="button"
                      data-testid={`sheet-build-cell${o === 0 ? '' : `-${o + 1}`}`}
                      aria-pressed={column[row]}
                      onClick={() =>
                        onChange({
                          ...building,
                          columns: columns.map((c, k) =>
                            k === o ? c.map((level, r) => (r === row ? !level : level)) : c,
                          ),
                          text: o === 0 ? '' : building.text,
                          bad: false,
                          asking: false,
                        })
                      }
                      className={`min-h-9 min-w-11 rounded-lg border-2 font-semibold ${
                        column[row] ? 'border-amber bg-amber-soft' : 'border-line'
                      }`}
                    >
                      {column[row] ? 1 : 0}
                    </button>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {columns.map((column, o) => (
        <p key={o} className="font-mono text-lg" data-testid="sheet-build-sum">
          {outName(o)} = {simplestSum(inputs, column)}
        </p>
      ))}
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

/**
 * Test vectors (D-139): a row for each case, with what the sheet's switches are
 * and what its lamps should show; Run checks every row, in order, and marks
 * each one right or wrong. The rows are kept with the sheet.
 */
function TestVectors({
  sheet,
  apply,
  nameOf,
}: {
  sheet: LogicSheet;
  apply: (edit: (s: LogicSheet) => ReturnType<typeof setSheetVectors>) => unknown;
  nameOf: (id: string) => string;
}) {
  const { t } = useT();
  const order = (a: SheetElement, b: SheetElement) => a.y - b.y || a.x - b.x;
  // The switches and lamps, top to bottom, at most eight of each.
  const inputs = sheet.elements
    .filter((e) => e.kind === 'input' || e.kind === 'button')
    .sort(order)
    .slice(0, 8)
    .map((e) => e.id);
  const outputs = sheet.elements
    .filter((e) => e.kind === 'output')
    .sort(order)
    .slice(0, 8)
    .map((e) => e.id);
  const [results, setResults] = useState<ReturnType<typeof runTestVectors> | null>(null);
  // The rows kept, if they still name these switches and lamps in this order.
  const kept = sheet.vectors;
  const fits =
    kept && kept.inputs.join() === inputs.join() && kept.outputs.join() === outputs.join();
  const rows = fits ? kept.rows : [];
  useEffect(() => setResults(null), [sheet]);
  if (inputs.length === 0 || outputs.length === 0)
    return (
      <p className="text-ink-soft" data-testid="sheet-vectors-none">
        {t('sheet.testsNone')}
      </p>
    );
  const save = (next: string[]) =>
    apply((s) => setSheetVectors(s, next.length > 0 ? { inputs, outputs, rows: next } : null));
  const cycle = (row: number, col: number) => {
    const levels = col < inputs.length ? '01' : '01x';
    const now = rows[row]![col]!;
    const next = levels[(levels.indexOf(now) + 1) % levels.length]!;
    save(rows.map((r, i) => (i === row ? r.slice(0, col) + next + r.slice(col + 1) : r)));
  };
  const passed = results?.filter((r) => r.ok).length ?? 0;
  return (
    <section
      data-testid="sheet-vectors-panel"
      className="space-y-3 rounded-[var(--radius-card)] border border-line bg-paper p-3"
    >
      <p className="text-sm text-ink-soft">{t('sheet.testsAbout')}</p>
      <div className="max-h-96 overflow-auto">
        <table className="tabular-nums">
          <thead>
            <tr>
              {[...inputs, ...outputs].map((id, i) => (
                <th
                  key={id}
                  className={`px-2 py-1 text-left font-semibold ${i === inputs.length ? 'border-l-2 border-line' : ''}`}
                >
                  {nameOf(id)}
                </th>
              ))}
              <th className="px-2 py-1" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr
                key={r}
                className="border-t border-line"
                data-testid="sheet-vector-row"
                data-ok={results ? String(results[r]?.ok) : undefined}
              >
                {[...row].map((level, c) => (
                  <td
                    key={c}
                    className={`px-1 py-0.5 ${c === inputs.length ? 'border-l-2 border-line' : ''}`}
                  >
                    <button
                      type="button"
                      data-testid="sheet-vector-cell"
                      onClick={() => cycle(r, c)}
                      className="min-h-9 min-w-9 rounded-lg border-2 border-line font-semibold"
                    >
                      {level}
                    </button>
                  </td>
                ))}
                <td className="px-2 text-sm">
                  {results?.[r] &&
                    (results[r]!.ok ? (
                      <span className="font-semibold text-accent">✓</span>
                    ) : (
                      <span className="font-semibold text-danger">✗ {results[r]!.actual}</span>
                    ))}
                  <button
                    type="button"
                    className="ml-2 text-ink-faint hover:text-danger"
                    aria-label={t('sheet.testsRemove')}
                    title={t('sheet.testsRemove')}
                    onClick={() => save(rows.filter((_, i) => i !== r))}
                  >
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="sheet-vector-add"
          onClick={() => save([...rows, '0'.repeat(inputs.length + outputs.length)])}
          className="min-h-11 rounded-lg border-2 border-line px-3 font-medium hover:border-ink-soft"
        >
          {t('sheet.testsAdd')}
        </button>
        <button
          type="button"
          data-testid="sheet-vector-run"
          disabled={rows.length === 0}
          onClick={() => setResults(runTestVectors(sheet))}
          className="btn btn-primary disabled:opacity-40"
        >
          {t('sheet.testsRun')}
        </button>
        {results && (
          <span data-testid="sheet-vector-result" className="font-semibold">
            {t('sheet.testsResult', { passed, total: results.length })}
          </span>
        )}
      </div>
    </section>
  );
}
