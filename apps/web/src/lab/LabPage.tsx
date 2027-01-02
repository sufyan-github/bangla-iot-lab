import type { MessageKey } from '@banglalab/i18n';
import { isProgrammable } from '@banglalab/shared';
import { proxy } from 'comlink';
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { Link, useParams } from 'react-router';
import { useT } from '../i18n';
import { simulation } from '../sim/client';
import { Canvas } from './Canvas';
import { Diagram } from './diagram/Diagram';
import { CodePanel } from './CodePanel';
import { CanvasHint, PartsDrawer } from './Palette';
import { PartsSheet, PhoneBar, PhoneMore } from './PhoneBar';
import { Inspector, Messages, Meter, TruthTablePanel } from './panels';
import { SignalsPanel } from './SignalsPanel';
import { BlePanel } from './BlePanel';
import { IotPanel } from './IotPanel';
import { WebPanel } from './WebPanel';
import { checkStep, type Repair } from '@banglalab/lessons';

/** The logic sheet is loaded when it is first opened, so the lab itself opens sooner. */
const SheetView = lazy(() => import('./SheetView').then((m) => ({ default: m.SheetView })));
import { LessonPanel } from '../lessons/LessonPanel';
import { RunCheckCard, useRunCheckWatch } from '../lessons/RunCheck';
import { TutorButton, TutorCard, useTutorWatch } from './Tutor';
import { ShareButton } from '../share/ShareButton';
import { CopyButton, SharedStrip } from '../share/SharedStrip';
import type { SharedCircuit } from '../account/share';
import { RepairStrip } from './RepairStrip';
import { useRepair, useRepairWatch } from './repair';
import { TimeControls } from './TimeControls';
import { useLessonState } from '../lessons/progress';
import { setBuzzing } from './sound';
import { matchingStarter } from './starters';
import { needsAccount } from '../account/visitor';
import type { ExampleId } from '../home/examples';
import { useLab } from './store';
import { useAutosave, useProject } from './project-hooks';
import { useRail, useWorkspace } from './workspace';
import { ObservationsPanel, useAutoReadingsTimer } from './Observations';

/**
 * While the circuit is switched on, keeps the simulation worker in step with
 * the editor: edits, held buttons and uploaded programs are passed along, and
 * readings come back about thirty times a second.
 */
function useLiveSimulation() {
  const running = useLab((s) => s.running);
  useEffect(() => {
    if (!running) return;
    const { circuit, pressed, programs, settings, receiveFrame } = useLab.getState();
    const firmware: Record<string, string> = {};
    for (const [boardId, program] of Object.entries(programs)) {
      if (program.hex) firmware[boardId] = program.hex;
    }
    void simulation().setProbes(useLab.getState().probes);
    void simulation().start(circuit, pressed, firmware, proxy(receiveFrame), settings);

    const unsubscribe = useLab.subscribe((state, previous) => {
      if (state.circuit !== previous.circuit || state.pressed !== previous.pressed) {
        void simulation().update(state.circuit, state.pressed);
      }
      if (state.probes !== previous.probes) void simulation().setProbes(state.probes);
      for (const [boardId, count] of Object.entries(state.uploads)) {
        const hex = state.programs[boardId]?.hex;
        if (hex && count !== previous.uploads[boardId]) void simulation().upload(boardId, hex);
      }
    });
    return () => {
      unsubscribe();
      void simulation().stop();
    };
  }, [running]);
}

/**
 * Keeps the lesson's current step up to date with the student's work: every
 * change to the circuit, the program or what the simulation shows is checked.
 */
/**
 * The lab's own time, for tests that wait for something the simulation does:
 * on a busy computer it runs slower than the clock on the wall. Not shown.
 */
function LabClock() {
  const ms = useLab((s) => s.labTimeMs);
  return <span hidden data-testid="lab-clock" data-ms={Math.round(ms)} />;
}

function useLessonChecks() {
  useEffect(() => {
    const check = () => {
      const { lesson, progress, report } = useLessonState.getState();
      if (!lesson || !progress) return;
      const lab = useLab.getState();
      // Each board, in order: what it printed, and the ready-made program put on it, if any.
      const boards = lab.circuit.components.filter(isProgrammable).map((board) => {
        const program = lab.programs[board.id];
        const uploaded = program?.hex && program.hexSource ? program.hexSource : null;
        return {
          serial: lab.serial[board.id] ?? '',
          uploadedStarter: uploaded ? (matchingStarter(uploaded, 'esp32') ?? null) : null,
        };
      });
      report(
        checkStep(
          lesson.steps[progress.step]!,
          {
            circuit: lab.circuit,
            result: lab.result,
            running: lab.running,
            serial: boards[0]?.serial ?? '',
            uploadedStarter: boards[0]?.uploadedStarter ?? null,
            boards,
            sheet: lab.sheet,
            sheetValues: lab.sheetValues,
          },
          progress.seen,
        ),
      );
    };
    check();
    const stopLab = useLab.subscribe(check);
    const stopLesson = useLessonState.subscribe((state, previous) => {
      if (state.progress?.step !== previous.progress?.step || state.lesson !== previous.lesson) {
        check();
      }
    });
    return () => {
      stopLab();
      stopLesson();
    };
  }, []);
}

const MUTE_KEY = 'banglalab.mute';
/** The parts that make a sound while they are active. */
const SOUNDING = new Set(['buzzer', 'buzzermodule', 'siren']);

/** Sounds the buzzer tone while any buzzer in the circuit is active, unless muted. */
function useBuzzerSound(muted: boolean) {
  const sounding = useLab((s) =>
    Object.entries(s.result?.readings ?? {}).some(
      ([id, reading]) =>
        reading.activity === 1 &&
        s.circuit.components.some((c) => c.id === id && SOUNDING.has(c.type)),
    ),
  );
  useEffect(() => {
    setBuzzing(sounding && !muted);
    return () => setBuzzing(false);
  }, [sounding, muted]);
}

function useKeyboardShortcuts() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Typing, including in the program editor, keeps its own keys.
      if ((event.target as HTMLElement).closest('input, select, textarea, [contenteditable]')) {
        return;
      }
      const lab = useLab.getState();
      if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        const key = event.key.toLowerCase();
        if (key === 'z' || key === 'y') {
          event.preventDefault();
          if (key === 'y' || event.shiftKey) lab.redo();
          else lab.undo();
        }
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (lab.wireStart) lab.takeBackCorner();
        else lab.removeSelected();
      }
      if (event.key === 'Escape') lab.setTool('select');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

const EDIT_MESSAGES: Partial<Record<string, MessageKey>> = {
  'hole-occupied': 'edit.hole-occupied',
  'no-room': 'edit.no-room',
  'lead-too-long': 'edit.lead-too-long',
  'same-point': 'edit.same-point',
  'battery-limit': 'edit.battery-limit',
  'board-limit': 'edit.board-limit',
  'driver-limit': 'edit.driver-limit',
  'corner-limit': 'edit.corner-limit',
  'copy-first': 'shared.copyFirst',
  'only-to-look': 'shared.onlyToLook',
};

/** A circuit with something on its logic sheet. */
const hasSheet = (content: SharedCircuit['content']) => (content.sheet?.elements.length ?? 0) > 0;

function Notice() {
  const notice = useLab((s) => s.notice);
  const { t } = useT();
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => useLab.getState().setNotice(null), 3500);
    return () => clearTimeout(timer);
  }, [notice]);
  if (!notice) return null;
  return (
    <p
      role="status"
      data-testid="notice"
      className="pointer-events-none absolute top-3 left-1/2 z-10 -translate-x-1/2 rounded-lg bg-ink px-4 py-2 text-sm font-medium text-paper shadow-lg"
    >
      {t(EDIT_MESSAGES[notice] ?? 'edit.other')}
    </p>
  );
}

/** True on a wide screen (the lab's laptop layout), false on a phone or small tablet. */
function useWide(): boolean {
  const query = '(min-width: 1024px)';
  const [wide, setWide] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const changed = () => setWide(media.matches);
    media.addEventListener('change', changed);
    return () => media.removeEventListener('change', changed);
  }, []);
  return wide;
}

/** "Keep open": a rail kept open stands beside the board, and no longer folds away. */
function KeepButton(props: { kept: boolean; testid: string; onClick(): void }) {
  const { t } = useT();
  return (
    <button
      type="button"
      data-testid={props.testid}
      aria-pressed={props.kept}
      aria-label={t('panel.keepOpen')}
      title={t('panel.keepOpen')}
      onClick={props.onClick}
      className={`grid h-11 w-11 shrink-0 place-items-center rounded-lg ${
        props.kept
          ? 'bg-amber-soft text-ink ring-2 ring-amber'
          : 'text-ink-soft hover:bg-paper hover:text-ink'
      }`}
    >
      {/* A pin. */}
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" aria-hidden>
        <path
          d="M9 4h6l-1 6 3 3H7l3-3zM12 13v7"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

/**
 * The parts list's own button (D-119): it hides the list to a column of
 * drawings, and brings it back. The arrow points the way the list will go.
 */
function PartsToggle(props: { kept: boolean; onClick(): void }) {
  const { t } = useT();
  const label = t(props.kept ? 'drawer.hide' : 'drawer.show');
  return (
    <button
      type="button"
      data-testid="parts-keep"
      aria-pressed={props.kept}
      aria-label={label}
      title={label}
      onClick={props.onClick}
      className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-ink-soft hover:bg-paper hover:text-ink"
    >
      {/* A panel with its edge, and an arrow. */}
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" aria-hidden>
        <rect x="3.5" y="4.5" width="17" height="15" rx="2" strokeWidth="1.8" />
        <path d="M9 4.5v15" strokeWidth="1.8" />
        <path
          d={props.kept ? 'M16 9.5L13.5 12l2.5 2.5' : 'M13.5 9.5L16 12l-2.5 2.5'}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

/**
 * The parts, as a rail beside the board (D-106). On a wide screen it starts
 * kept open beside the board (D-119); hidden with its button, it is one column
 * of drawings that widens to show their names while the pointer is on it, and
 * folds away the moment a part is picked, so the board is clear to place it.
 * A phone has a sheet instead (PhoneBar).
 */
function PartsRail() {
  const kept = useWorkspace((s) => s.parts);
  const rail = useRail(kept, 'keyboard');
  const { t } = useT();
  const toggle = () => {
    useWorkspace.getState().keep('parts', !kept);
    // Hidden by its button, the list folds at once, though the pointer is still on it.
    if (kept) rail.dismiss();
  };
  // On a touch screen a first tap opens the list, so a part is picked by name, not by guess.
  const swallow = useRef(false);
  const folded = '4rem';
  const width = '12.5rem';
  return (
    <aside
      ref={rail.ref}
      {...rail.handlers}
      aria-label={t('drawer.title')}
      data-testid="parts-rail"
      data-open={rail.open}
      data-kept={kept}
      className="relative z-20 shrink-0"
      style={{ width: kept ? width : folded }}
      onPointerDownCapture={(event) => {
        if (event.pointerType !== 'mouse' && !rail.open) {
          rail.setTapped(true);
          swallow.current = true;
        }
      }}
      onClickCapture={(event) => {
        if (!swallow.current) return;
        swallow.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <div
        className={`absolute inset-y-0 left-0 flex flex-col overflow-hidden border-r border-line bg-surface transition-[width] duration-150 motion-reduce:transition-none ${
          rail.open && !kept ? 'shadow-[var(--shadow-raised)]' : ''
        }`}
        style={{ width: rail.open ? width : folded }}
      >
        <PartsDrawer
          open={rail.open}
          withTools
          icon="w-16"
          onChosen={rail.dismiss}
          header={<PartsToggle kept={kept} onClick={toggle} />}
          foldedHeader={<PartsToggle kept={kept} onClick={toggle} />}
        />
      </div>
    </aside>
  );
}

/**
 * The work panel: the lesson, the circuit's readings, the code and the
 * instruments. On a wide screen it is a rail of tabs at the board's edge
 * (D-106), and what a tab holds opens over the board while the pointer or the
 * focus is in it; kept open, it stands beside the board. On a phone it is
 * below the board, as it was.
 */
function WorkPanel(props: {
  wide: boolean;
  /** How wide the open panel is, without its rail of tabs. */
  width: string;
  panelRef: RefObject<HTMLElement | null>;
  tabs(upright: boolean): ReactNode;
  children: ReactNode;
}) {
  const kept = useWorkspace((s) => s.panel) && props.wide;
  const rail = useRail(kept, 'any');
  if (!props.wide) {
    return (
      <aside ref={props.panelRef} className="flex w-full shrink-0 flex-col bg-surface">
        <div
          role="tablist"
          className="flex shrink-0 gap-0.5 border-b border-line bg-surface px-1.5 pt-1.5"
        >
          {props.tabs(false)}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{props.children}</div>
      </aside>
    );
  }
  return (
    <aside
      ref={(element) => {
        rail.ref.current = element;
        props.panelRef.current = element;
      }}
      {...rail.handlers}
      data-testid="work-panel"
      data-open={rail.open}
      data-kept={kept}
      className="relative z-20 shrink-0"
      style={{ width: kept ? `calc(${props.width} + 4.75rem)` : '4.75rem' }}
    >
      <div
        className={`absolute inset-y-0 right-0 flex border-l border-line bg-surface ${
          rail.open && !kept ? 'shadow-[var(--shadow-raised)]' : ''
        }`}
      >
        {/* Folded, the panel keeps what it holds (a program being written), out of sight. */}
        <div
          className={rail.open ? 'flex min-h-0 flex-col' : 'hidden'}
          style={{ width: props.width }}
          data-testid="work-panel-body"
        >
          <div className="min-h-0 flex-1 overflow-y-auto">{props.children}</div>
        </div>
        <div className="flex w-[4.75rem] shrink-0 flex-col border-l border-line">
          <div role="tablist" aria-orientation="vertical" className="flex flex-col">
            {props.tabs(true)}
          </div>
          <span className="flex-1" />
          <span className="grid place-items-center pb-2">
            <KeepButton
              kept={kept}
              testid="panel-keep"
              onClick={() => useWorkspace.getState().keep('panel', !kept)}
            />
          </span>
        </div>
      </div>
    </aside>
  );
}

const TAB_LABELS = {
  lesson: 'lesson.tab',
  circuit: 'code.tabCircuit',
  code: 'code.tabCode',
  signals: 'code.tabSignals',
  observe: 'observe.tab',
  network: 'network.tab',
} as const;

/**
 * The lab, on the circuit in the address; or on an example, for a visitor to run as it is (D-150);
 * or on a broken circuit to mend, where the lab does not tell what is wrong (D-169);
 * or on a circuit from someone's link, to run and to copy (D-171).
 */
export function LabPage({
  example,
  repair,
  shared,
}: {
  example?: ExampleId;
  repair?: Repair;
  shared?: SharedCircuit;
}) {
  const own = !example && !repair && !shared;
  const { projectId } = useParams();
  const status = useProject(projectId, example, repair, shared);
  useAutosave(status === 'ready' && own);
  // An example opens switched on: seeing it work is what the visitor came for.
  useEffect(() => {
    if (example && status === 'ready') useLab.getState().setRunning(true);
  }, [example, status]);
  useLiveSimulation();
  useKeyboardShortcuts();
  useLessonChecks();
  useRunCheckWatch();
  useTutorWatch();
  useRepairWatch();
  const mended = useRepair((s) => s.mended);
  const measuring = useLab((s) => s.meter.red !== null || s.meter.black !== null);
  const hasLesson = useLessonState((s) => s.lesson !== null);

  const name = useLab((s) => s.name);
  const running = useLab((s) => s.running);
  const saveState = useLab((s) => s.saveState);
  // Joined into text, so the list only counts as changed when the boards do.
  const boardList = useLab((s) =>
    s.circuit.components
      .filter(isProgrammable)
      .map((c) => c.id)
      .join(','),
  );
  const boardIds = boardList ? boardList.split(',') : [];
  /** The ESP32 whose web page the browser panel opens: the one picked for the code tab, or the first. */
  const esp32List = useLab((s) =>
    s.circuit.components
      .filter((c) => c.type === 'esp32')
      .map((c) => c.id)
      .join(','),
  );
  const selectedId = useLab((s) => s.selectedId);
  /** The board whose program the code tab shows: the last one picked, here or on the canvas. */
  const [chosenBoard, setChosenBoard] = useState<string | null>(null);
  useEffect(() => {
    if (selectedId && boardList.split(',').includes(selectedId)) setChosenBoard(selectedId);
  }, [selectedId, boardList]);
  const boardId =
    chosenBoard !== null && boardIds.includes(chosenBoard) ? chosenBoard : boardIds[0];
  const esp32Ids = esp32List ? esp32List.split(',') : [];
  const esp32Id = boardId && esp32Ids.includes(boardId) ? boardId : esp32Ids[0];
  const hasBuzzer = useLab((s) => s.circuit.components.some((c) => SOUNDING.has(c.type)));
  const [muted, setMuted] = useState(() => {
    try {
      return localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      return false;
    }
  });
  useBuzzerSound(muted);
  useAutoReadingsTimer();
  const toggleMute = () => {
    setMuted(!muted);
    try {
      localStorage.setItem(MUTE_KEY, muted ? '0' : '1');
    } catch {
      // Private mode: the choice lasts for this visit.
    }
  };
  const [tab, setTab] = useState<'lesson' | 'circuit' | 'code' | 'signals' | 'observe' | 'network'>(
    'circuit',
  );
  const [networkView, setNetworkView] = useState<'web' | 'iot' | 'ble'>('web');
  const canvasOnly = useWorkspace((s) => s.canvasOnly);
  const found = useLab((s) => s.result?.diagnostics.length ?? 0);
  const messages = repair && !mended ? 0 : found;
  const panelRef = useRef<HTMLElement>(null);
  const wide = useWide();
  /** On a phone: the parts, as a sheet over the board. */
  const [partsOpen, setPartsOpen] = useState(false);
  const closeParts = useCallback(() => setPartsOpen(false), []);
  // A project made from a lesson opens at its lesson.
  useEffect(() => setTab(hasLesson ? 'lesson' : 'circuit'), [hasLesson]);
  /** The breadboard is where the circuit is built; the diagram is the same circuit as a schematic. */
  // ?view=sheet opens at the logic sheet, as from the logic lab (D-147).
  const [view, setView] = useState<'board' | 'diagram' | 'sheet'>(() =>
    new URLSearchParams(window.location.search).get('view') === 'sheet' ||
    (shared && hasSheet(shared.content) && shared.content.circuit.components.length <= 1)
      ? 'sheet'
      : 'board',
  );
  // A lesson on the logic sheet opens there.
  const sheetLesson = useLessonState((s) => s.lesson?.sheet === true);
  useEffect(() => {
    if (sheetLesson) setView('sheet');
  }, [sheetLesson]);
  const showCode = tab === 'code' && boardId !== undefined;
  const { setName, setRunning } = useLab.getState();
  const { t } = useT();

  if (status !== 'ready') {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center">
        <p className="text-lg">{t(status === 'loading' ? 'lab.loading' : 'lab.notFound')}</p>
        {status === 'missing' && (
          <Link to="/" className="mt-4 inline-block font-semibold text-accent underline">
            {t('lab.back')}
          </Link>
        )}
      </main>
    );
  }

  const saveText = { saved: 'lab.saved', saving: 'lab.saving', error: 'lab.saveError' } as const;
  const tabs = (['lesson', 'circuit', 'code', 'signals', 'observe', 'network'] as const)
    .filter((id) => id !== 'code' || boardId !== undefined)
    .filter((id) => id !== 'network' || esp32Id !== undefined)
    .filter((id) => id !== 'lesson' || hasLesson);
  const chooseTab = (id: (typeof tabs)[number]) => {
    setTab(id);
    // On a phone the panel is below the board: bring it into view.
    if (!wide)
      requestAnimationFrame(() => panelRef.current?.scrollIntoView({ behavior: 'smooth' }));
  };
  const viewSwitch = (
    <div
      role="group"
      aria-label={t('lab.viewLabel')}
      className="flex shrink-0 gap-0.5 rounded-xl bg-paper p-1 shadow-[var(--shadow-raised)] lg:shadow-none"
    >
      {/* An example has nothing on its logic sheet, and drawing there is a change. */}
      {(own || (shared && hasSheet(shared.content))
        ? (['board', 'diagram', 'sheet'] as const)
        : (['board', 'diagram'] as const)
      ).map((id) => (
        <button
          key={id}
          type="button"
          data-testid={`view-${id}`}
          aria-pressed={view === id}
          onClick={() => setView(id)}
          className={`min-h-9 rounded-lg px-3 text-sm font-semibold ${
            view === id ? 'bg-surface text-ink shadow-sm' : 'text-ink-soft hover:text-ink'
          }`}
        >
          {t(
            id === 'board'
              ? 'lab.viewBoard'
              : id === 'diagram'
                ? 'lab.viewDiagram'
                : 'lab.viewSheet',
          )}
        </button>
      ))}
    </div>
  );

  /** The lesson, readings, code and instruments: beside the board on a wide screen, below it on a phone. */
  const workPanel = !(wide && canvasOnly) && (
    <WorkPanel
      wide={wide}
      width={showCode ? '34rem' : tab === 'observe' ? '30rem' : '22rem'}
      panelRef={panelRef}
      tabs={(upright) =>
        tabs.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            data-testid={`tab-${id}`}
            aria-selected={tab === id}
            onClick={() => chooseTab(id)}
            className={
              upright
                ? `relative min-h-12 w-full border-r-[3px] px-1 text-xs font-semibold ${
                    tab === id
                      ? 'border-amber bg-paper text-ink'
                      : 'border-transparent text-ink-soft hover:bg-paper hover:text-ink'
                  }`
                : `min-h-11 flex-1 rounded-t-lg border-b-[3px] px-1 text-sm font-semibold ${
                    tab === id
                      ? 'border-amber text-ink'
                      : 'border-transparent text-ink-soft hover:bg-paper hover:text-ink'
                  }`
            }
          >
            {t(TAB_LABELS[id])}
            {/* Folded, the panel cannot show what the lab has to say: the tab counts it. */}
            {upright && id === 'circuit' && messages > 0 && (
              <span
                data-testid="tab-messages"
                aria-label={t('panel.messages', { count: messages })}
                className="absolute top-1 right-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-amber px-1 text-xs font-bold text-graphite tabular-nums"
              >
                {messages}
              </span>
            )}
          </button>
        ))
      }
    >
      {tab === 'lesson' && hasLesson ? (
        <LessonPanel />
      ) : showCode ? (
        <>
          {boardIds.length > 1 && (
            <div
              role="tablist"
              aria-label={t('code.boards')}
              className="flex gap-1.5 border-b border-line px-4 pt-3 pb-2"
            >
              {boardIds.map((id) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  data-testid={`code-board-${id}`}
                  aria-selected={id === boardId}
                  aria-pressed={id === boardId}
                  onClick={() => setChosenBoard(id)}
                  className="chip px-4 font-semibold"
                >
                  {id}
                </button>
              ))}
            </div>
          )}
          <CodePanel key={boardId} boardId={boardId!} />
        </>
      ) : tab === 'signals' ? (
        <SignalsPanel />
      ) : tab === 'observe' ? (
        <ObservationsPanel />
      ) : tab === 'network' && esp32Id !== undefined ? (
        <>
          <div
            role="tablist"
            aria-label={t('network.label')}
            className="flex gap-1.5 border-b border-line px-4 pt-3 pb-2"
          >
            {(['web', 'iot', 'ble'] as const).map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                data-testid={`tab-${id}`}
                aria-selected={networkView === id}
                aria-pressed={networkView === id}
                onClick={() => setNetworkView(id)}
                className="chip px-4 font-semibold"
              >
                {t(`${id}.tab`)}
              </button>
            ))}
          </div>
          {networkView === 'web' ? (
            <WebPanel boardId={esp32Id} />
          ) : networkView === 'iot' ? (
            <IotPanel />
          ) : (
            <BlePanel boardId={esp32Id} />
          )}
        </>
      ) : (
        <>
          {repair && !mended ? (
            <p
              className="border-b border-line p-4 text-sm text-ink-soft"
              data-testid="repair-quiet"
            >
              {t('repair.quiet')}
            </p>
          ) : (
            <Messages />
          )}
          <Meter />
          <Inspector />
          <TruthTablePanel />
        </>
      )}
    </WorkPanel>
  );

  return (
    <main className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <div
        className={`flex min-w-0 flex-col ${
          // On a phone the board and its bar fill the window, but for the row of tabs under them.
          wide ? 'min-h-0 flex-1' : 'h-[calc(100dvh-3.25rem)] min-h-[26rem] shrink-0'
        }`}
      >
        {/* One bar: the way back, the name, the view (on a wide screen), the save state and Run. */}
        <div className="flex h-14 shrink-0 items-center gap-2 bg-surface px-2 lg:gap-3 lg:px-3">
          <Link
            to={repair ? '/lessons?stage=repair' : '/'}
            aria-label={t(repair ? 'repair.all' : 'lab.back')}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-ink-soft hover:bg-paper hover:text-ink lg:w-auto lg:px-2"
          >
            <span aria-hidden className="text-xl leading-none lg:hidden">
              ‹
            </span>
            <span className="hidden text-sm font-medium lg:inline">
              ‹ {t(repair ? 'repair.all' : 'lab.back')}
            </span>
          </Link>
          <input
            aria-label={t('lab.nameLabel')}
            data-testid="project-name"
            value={name}
            maxLength={80}
            readOnly={!own}
            onChange={(event) => setName(event.target.value)}
            className="min-h-11 min-w-0 flex-1 truncate rounded-lg border-2 border-transparent bg-transparent px-2 text-base font-semibold hover:border-line focus:border-line lg:text-lg"
          />
          {wide && viewSwitch}
          {wide && (
            <button
              type="button"
              data-testid="canvas-only"
              aria-pressed={canvasOnly}
              aria-label={t('lab.canvasOnly')}
              title={t('lab.canvasOnly')}
              onClick={() => useWorkspace.getState().setCanvasOnly(!canvasOnly)}
              className={`grid h-11 w-11 shrink-0 place-items-center rounded-lg ${
                canvasOnly
                  ? 'bg-amber-soft text-ink ring-2 ring-amber'
                  : 'text-ink-soft hover:bg-paper hover:text-ink'
              }`}
            >
              <svg
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="none"
                stroke="currentColor"
                aria-hidden
              >
                <path
                  d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          )}
          {example ? (
            <button
              type="button"
              data-testid="make-own"
              onClick={() => needsAccount('change')}
              className="btn btn-secondary shrink-0 px-3"
            >
              {/* On a phone there is room for the sign only, beside the run button. */}
              <span aria-hidden className="sm:hidden">
                ＋
              </span>
              <span className="max-sm:sr-only">{t('visitor.makeOwn')}</span>
            </button>
          ) : shared ? (
            <CopyButton shared={shared} />
          ) : repair ? null : (
            <span
              data-testid="save-state"
              data-state={saveState}
              title={t(saveText[saveState])}
              className={`flex shrink-0 items-center gap-1.5 text-sm ${saveState === 'error' ? 'font-semibold text-danger' : 'text-ink-faint'}`}
            >
              <span
                aria-hidden
                className={`h-2 w-2 rounded-full ${saveState === 'error' ? 'bg-danger' : saveState === 'saving' ? 'bg-amber' : 'bg-ok'}`}
              />
              <span className="max-sm:sr-only">{t(saveText[saveState])}</span>
            </span>
          )}
          <LabClock />
          {hasBuzzer && (
            <button
              type="button"
              data-testid="mute"
              aria-pressed={!muted}
              aria-label={t('lab.sound')}
              onClick={toggleMute}
              className="btn btn-secondary shrink-0 px-3"
            >
              <span aria-hidden>{muted ? '🔇' : '🔊'}</span>
              <span className="max-md:sr-only">{t('lab.sound')}</span>
            </button>
          )}
          {/* A broken circuit has help of its own, which does not name the fault at once. */}
          {!repair && <TutorButton />}
          {own && wide && projectId && (
            <ShareButton projectId={projectId} className="btn btn-secondary shrink-0 px-3" />
          )}
          {wide ? (
            <button
              type="button"
              data-testid="run"
              aria-pressed={running}
              onClick={() => setRunning(!running)}
              className={`btn min-w-32 shrink-0 px-4 text-base ${running ? 'btn-secondary border-ink' : 'btn-primary'}`}
            >
              <span aria-hidden>{running ? '■' : '▶'}</span>
              {t(running ? 'lab.stop' : 'lab.run')}
            </button>
          ) : (
            <PhoneMore
              more={
                own &&
                projectId && (
                  <ShareButton
                    projectId={projectId}
                    className="btn btn-secondary mt-2 min-h-11 w-full px-3"
                  />
                )
              }
            >
              {viewSwitch}
            </PhoneMore>
          )}
        </div>

        {/* The breadboard's two rails, as under every page's title. */}
        <span aria-hidden className="rails shrink-0" />
        {repair && <RepairStrip />}
        {shared && <SharedStrip shared={shared} />}

        <div className="flex min-h-0 flex-1">
          {/* The parts, as a narrow rail beside the board that opens while it is in use. */}
          {view === 'board' && wide && !canvasOnly && <PartsRail />}
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
            {view === 'sheet' ? (
              <>
                <Suspense fallback={null}>
                  <SheetView />
                </Suspense>
              </>
            ) : (
              <>
                <Notice />
                {/* Pause, step and start again, for a circuit that changes over time (D-112). */}
                <div className="pointer-events-none absolute top-3 left-3 z-20">
                  <TimeControls compact={!wide} />
                </div>
                {/* Run pressed in a lesson with something it asked for missing (D-110). */}
                <div className="pointer-events-none absolute top-3 right-3 z-20 flex flex-col items-end gap-2 max-sm:left-2">
                  <RunCheckCard />
                  {/* The tutor's hint, when asked for (D-116). */}
                  <TutorCard />
                </div>
                {view === 'board' ? <Canvas /> : <Diagram />}
              </>
            )}

            {/* What to do next: low on the board, clear of the breadboard's top rows. */}
            {wide && (
              <div className="pointer-events-none absolute bottom-3 left-3 z-10 max-w-[calc(100%-12rem)]">
                {/* The meter's reading is in the same corner, and comes first. */}
                {view === 'board' && !measuring && <CanvasHint />}
                {view === 'diagram' && (
                  <p className="rounded-[var(--radius-control)] bg-surface/95 px-3 py-1.5 text-sm text-ink-soft shadow-[var(--shadow-raised)]">
                    {t('diagram.hint')}
                  </p>
                )}
              </div>
            )}
            {!wide && view === 'board' && <PartsSheet open={partsOpen} onClose={closeParts} />}
          </div>
          {wide && workPanel}
        </div>
        {!wide && (
          <PhoneBar
            board={view === 'board'}
            partsOpen={partsOpen}
            onParts={() => setPartsOpen(!partsOpen)}
            onBoard={() => setView('board')}
            onLesson={() => chooseTab('lesson')}
          />
        )}
      </div>

      {!wide && workPanel}
    </main>
  );
}
