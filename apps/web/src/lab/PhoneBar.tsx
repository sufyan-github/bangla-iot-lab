import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useT } from '../i18n';
import { useLessonState } from '../lessons/progress';
import { CanvasHint, PartsDrawer, ToolPicker } from './Palette';
import { useLab } from './store';

/**
 * The lab on a phone (D-164): what a thumb needs is at the bottom, under the
 * board: one line saying what to do now, the tools, the parts and Run. The
 * parts open as a sheet over the board and go away once one is picked.
 */
export function PhoneBar({
  board,
  partsOpen,
  onParts,
  onBoard,
  onLesson,
}: {
  /** The breadboard is what is shown, not the diagram or the logic sheet. */
  board: boolean;
  partsOpen: boolean;
  onParts: () => void;
  onBoard: () => void;
  onLesson: () => void;
}) {
  const running = useLab((s) => s.running);
  const { t } = useT();
  return (
    <div
      data-testid="phone-bar"
      className="relative z-30 shrink-0 space-y-1.5 border-t border-line bg-surface px-2 pt-1.5 pb-2"
    >
      {board && <Guide onLesson={onLesson} />}
      <div className="flex items-center gap-1.5">
        {board ? (
          <>
            <ToolPicker compact />
            <button
              type="button"
              data-testid="parts-open"
              aria-expanded={partsOpen}
              onClick={onParts}
              className={`btn min-h-12 min-w-0 flex-1 px-2 ${partsOpen ? 'btn-secondary border-ink' : 'btn-secondary'}`}
            >
              <span aria-hidden>{partsOpen ? '×' : '＋'}</span>
              {t('phone.parts')}
            </button>
          </>
        ) : (
          <button
            type="button"
            data-testid="back-to-board"
            onClick={onBoard}
            className="btn btn-secondary min-h-12 min-w-0 flex-1 px-2"
          >
            ‹ {t('lab.viewBoard')}
          </button>
        )}
        <button
          type="button"
          data-testid="run"
          aria-pressed={running}
          onClick={() => useLab.getState().setRunning(!running)}
          className={`btn min-h-12 shrink-0 px-3 text-base ${running ? 'btn-secondary border-ink' : 'btn-primary'}`}
        >
          <span aria-hidden>{running ? '■' : '▶'}</span>
          {t(running ? 'lab.stop' : 'lab.run')}
        </button>
      </div>
    </div>
  );
}

/** Lesson text as one plain line: no marks for bold, terms or code. */
const plain = (text: string) =>
  text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * What to do now. With a tool in hand, how to use it. Otherwise the lesson's
 * step, how far along it is, and the way to the next one once it is done.
 */
function Guide({ onLesson }: { onLesson: () => void }) {
  const { t, locale, number } = useT();
  const lesson = useLessonState((s) => s.lesson);
  const progress = useLessonState((s) => s.progress);
  const goTo = useLessonState((s) => s.goTo);
  const busy = useLab((s) => s.tool !== 'select' || s.placing !== null);
  if (busy || !lesson || !progress) return <CanvasHint bare />;
  const total = lesson.steps.length;
  const done = progress.done.includes(progress.step);
  const last = progress.step === total - 1;
  return (
    <div data-testid="phone-step" data-done={done} className="px-1">
      <div className="mb-1 flex items-center gap-2">
        <span className="shrink-0 text-xs font-semibold text-ink-soft">
          {t('lesson.stepOf', { n: number(progress.step + 1), total: number(total) })}
        </span>
        <span aria-hidden className="h-1.5 flex-1 overflow-hidden rounded-full bg-sunk">
          <span
            className="block h-full rounded-full bg-ok"
            style={{ width: `${(progress.done.length / total) * 100}%` }}
          />
        </span>
      </div>
      {/* The step's own words stay, also when it is done: it may be one that is only read. */}
      <div aria-live="polite" className="flex min-h-11 items-center gap-2">
        <button
          type="button"
          data-testid="phone-read-step"
          aria-label={t('phone.read')}
          onClick={onLesson}
          className="min-w-0 flex-1 text-left text-sm font-medium"
        >
          <span className="line-clamp-2">
            {done && <span className="font-bold text-ok">✓ </span>}
            {done && last
              ? t('phone.lessonDone')
              : plain(lesson.steps[progress.step]!.text[locale])}
          </span>
        </button>
        {done && !last ? (
          <button
            type="button"
            data-testid="phone-next-step"
            onClick={() => goTo(progress.step + 1)}
            className="btn btn-primary min-h-11 shrink-0 px-3 text-sm"
          >
            {t('phone.nextStep')} ›
          </button>
        ) : (
          <span aria-hidden className="shrink-0 text-sm text-accent underline">
            {t('phone.read')}
          </span>
        )}
      </div>
    </div>
  );
}

/** The parts, as a sheet over the lower part of the board. */
export function PartsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useT();
  const sheet = useRef<HTMLElement>(null);
  // A tap on the board puts the sheet away; the bar under it has its own button.
  useEffect(() => {
    if (!open) return;
    const away = (event: globalThis.PointerEvent) => {
      const target = event.target as Element;
      if (!sheet.current?.contains(target) && !target.closest('[data-testid="phone-bar"]'))
        onClose();
    };
    const key = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', key);
    };
  }, [open, onClose]);
  return (
    <aside
      ref={sheet}
      aria-label={t('drawer.title')}
      data-testid="parts-rail"
      data-open={open}
      className={`absolute inset-x-0 bottom-0 z-20 h-[72%] flex-col rounded-t-2xl border-t border-line bg-surface shadow-[var(--shadow-raised)] ${
        open ? 'flex' : 'hidden'
      }`}
    >
      <PartsDrawer grid onChosen={onClose} />
    </aside>
  );
}

/** What is not needed at every moment, behind three dots. */
export function PhoneMore({ children, more }: { children: ReactNode; more?: ReactNode }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: globalThis.PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <div ref={box} className="relative shrink-0">
      <button
        type="button"
        data-testid="lab-more"
        aria-expanded={open}
        aria-label={t('phone.more')}
        onClick={() => setOpen(!open)}
        className="grid h-11 w-11 place-items-center rounded-lg text-ink-soft hover:bg-paper hover:text-ink"
      >
        <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden>
          <circle cx="12" cy="5" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="12" cy="19" r="2" />
        </svg>
      </button>
      {open && (
        <div
          data-testid="lab-more-menu"
          className="absolute top-12 right-0 z-40 rounded-xl border border-line bg-surface p-2 shadow-[var(--shadow-raised)]"
        >
          <p className="px-1 pb-1.5 text-xs font-semibold whitespace-nowrap text-ink-soft">
            {t('phone.view')}
          </p>
          {/* Choosing a view puts the menu away; what is under it may open a window of its own. */}
          <div onClick={() => setOpen(false)}>{children}</div>
          {more}
        </div>
      )}
    </div>
  );
}
