import { translate, type MessageKey } from '@banglalab/i18n';
import { REPAIRS, repairShows, type Repair, type RepairGoal } from '@banglalab/lessons';
import { useEffect } from 'react';
import { create } from 'zustand';
import { repairWork } from '../account/classwork';
import { recordProgress } from '../account/outbox';
import { useLocale } from '../i18n';
import type { ProjectContent } from '../storage/projects';
import { starterProgram } from './starters';
import { useLab } from './store';

/**
 * A broken circuit open in the lab to be mended (D-169). The circuit is not
 * kept: opened again, it is broken again. What is kept, in this browser, is
 * the stars got for each.
 */
interface RepairState {
  repair: Repair | null;
  /** How many steps of help were asked for, 0 to 3. */
  help: number;
  /** What the circuit has been seen to do since it was last changed. */
  seen: readonly RepairGoal[];
  mended: boolean;
  open(repair: Repair): void;
  close(): void;
  askHelp(): void;
}

export const MOST_HELP = 3;
/** Visitors may mend this many without an account. */
export const FREE_REPAIRS = 3;

export const useRepair = create<RepairState>((set, get) => ({
  repair: null,
  help: 0,
  seen: [],
  mended: false,
  open: (repair) => set({ repair, help: 0, seen: [], mended: false }),
  close: () => set({ repair: null, help: 0, seen: [], mended: false }),
  askHelp: () => set({ help: Math.min(MOST_HELP, get().help + 1) }),
}));

/** Three stars, one fewer for each step of help, and one at the least. */
export const starsFor = (help: number) => Math.max(1, 3 - help);

const KEY = 'banglalab.repairs';
/** The stars got, by the circuit's id. */
export function readStars(): Record<string, number> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (typeof kept !== 'object' || kept === null) return {};
    return Object.fromEntries(
      Object.entries(kept).filter(
        ([id, stars]) => REPAIRS.some((r) => r.id === id) && [1, 2, 3].includes(stars as number),
      ),
    ) as Record<string, number>;
  } catch {
    return {};
  }
}
function keepStars(id: string, stars: number): void {
  const all = readStars();
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...all, [id]: Math.max(stars, all[id] ?? 0) }));
  } catch {
    // Not allowed here: the circuit is mended all the same.
  }
}

/** A circuit's number, as the page and the address have it: its id would give the fault away. */
export const repairNumber = (repair: Repair) => REPAIRS.indexOf(repair) + 1;

/** The broken circuit as something to open, with its program on its board. */
export async function repairContent(repair: Repair): Promise<ProjectContent> {
  const { locale } = useLocale.getState();
  const n = new Intl.NumberFormat(locale).format(repairNumber(repair));
  return {
    name: translate(locale, 'repair.name' as MessageKey, { n }),
    circuit: repair.circuit(),
    programs: repair.program ? { UNO1: await starterProgram(repair.program) } : {},
  };
}

/** Readings on their way when the circuit was changed are of the circuit before. */
const SETTLE_MS = 400;

/** Looks at what the running circuit does now, and notes what it was to do. */
function look(): void {
  const { repair, mended, seen, help } = useRepair.getState();
  const { running, result, circuit, pressed, serial } = useLab.getState();
  if (!repair || mended || !running || !result) return;
  const now = { circuit, result, pressed, serial: serial.UNO1 ?? '' };
  const fresh = repair.goals.filter((goal) => !seen.includes(goal) && repairShows(goal, now));
  if (fresh.length === 0) return;
  const all = [...seen, ...fresh];
  const done = all.length === repair.goals.length;
  if (done) {
    keepStars(repair.id, starsFor(help));
    // For a class that was set it (D-172); by its number, as its id names the fault.
    const lessonId = repairWork(repairNumber(repair));
    recordProgress({ lessonId, step: 0, outcome: 'step-done' });
    recordProgress({ lessonId, step: 0, outcome: 'lesson-done' });
  }
  useRepair.setState({ seen: all, mended: done });
}

/** Watches the running circuit for what it must do, and says when it is mended. */
export function useRepairWatch(): void {
  useEffect(() => {
    let changedAt = 0;
    let later: ReturnType<typeof setTimeout> | undefined;
    const stop = useLab.subscribe((lab, before) => {
      const { repair, mended, seen } = useRepair.getState();
      if (!repair || mended) return;
      if (
        lab.circuit !== before.circuit ||
        lab.programs !== before.programs ||
        lab.running !== before.running
      ) {
        changedAt = performance.now();
        if (seen.length > 0) useRepair.setState({ seen: [] });
        // A steady circuit sends its readings once, and that may be before they are trusted.
        clearTimeout(later);
        later = setTimeout(look, SETTLE_MS);
      } else if (lab.result !== before.result && performance.now() - changedAt >= SETTLE_MS) {
        look();
      }
    });
    return () => {
      clearTimeout(later);
      stop();
    };
  }, []);
}

const NO_PLACES: readonly string[] = [];
/** The places the last step of help rings on the board. */
export const useRepairPlaces = (): readonly string[] =>
  useRepair((s) => (s.repair && s.help >= MOST_HELP && !s.mended ? s.repair.places : NO_PLACES));
