import type { MessageKey } from '@banglalab/i18n';
import type { LogicSheet } from '@banglalab/shared';
import { circuitFromGates } from '@banglalab/simulation';
import { useState } from 'react';
import { useT } from '../i18n';
import { ToolGlyph } from '../lab/sheet-parts';
import {
  INPUTS,
  PUZZLES,
  PUZZLE_GATES,
  compare,
  keepSolved,
  lampOf,
  readSolved,
  type PuzzleGate,
} from './puzzles';
import { useChosenInSight } from './ui';

const LETTERS = ['A', 'B', 'C', 'D'];

/**
 * Gate puzzles (D-166): read what should happen, put gates in the empty places,
 * try the switches, and see which rows of the table are right. The puzzle is in
 * the address, to come back to; those solved are kept in this browser.
 */
export function PuzzleTab({
  onOpenSheet,
}: {
  onOpenSheet: (sheet: LogicSheet, name: string, address: string) => void;
}) {
  const { t, number } = useT();
  const [solved, setSolved] = useState(readSolved);
  const [index, setIndex] = useState(() => {
    const asked = new URLSearchParams(window.location.search).get('puzzle');
    const named = PUZZLES.findIndex((p) => p.id === asked);
    if (named >= 0) return named;
    // The first not solved yet; all solved, from the beginning.
    const kept = readSolved();
    return Math.max(
      0,
      PUZZLES.findIndex((p) => !kept.includes(p.id)),
    );
  });
  const puzzle = PUZZLES[index]!;
  const places = puzzle.made.length;
  const [gates, setGates] = useState<(PuzzleGate | null)[]>(() => puzzle.made.map(() => null));
  const [active, setActive] = useState(0);
  const [on, setOn] = useState<boolean[]>([true, false, false, false]);
  const [hint, setHint] = useState(false);

  const rows = compare(puzzle, gates);
  const full = gates.every(Boolean);
  const right = rows.filter((row) => row.given === row.wanted).length;
  const done = full && right === rows.length;
  const lamp = lampOf(puzzle.shape, gates, on);

  const go = (next: number) => {
    setIndex(next);
    setGates(PUZZLES[next]!.made.map(() => null));
    setActive(0);
    setOn([true, false, false, false]);
    setHint(false);
  };
  const put = (gate: PuzzleGate) => {
    const next = gates.map((was, i) => (i === active ? gate : was));
    setGates(next);
    setHint(false);
    // On to the next empty place, if there is one.
    const empty = next.findIndex((g) => g === null);
    if (empty >= 0) setActive(empty);
    if (
      compare(puzzle, next).every((row) => row.given === row.wanted) &&
      !solved.includes(puzzle.id)
    ) {
      const all = [...solved, puzzle.id];
      setSolved(all);
      keepSolved(all);
    }
  };
  const wrong = puzzle.made.findIndex((gate, i) => gates[i] !== gate);

  const input = (i: number) => (
    <button
      key={i}
      type="button"
      data-testid={`puzzle-input-${LETTERS[i]}`}
      aria-pressed={on[i]}
      onClick={() => setOn(on.map((was, k) => (k === i ? !was : was)))}
      className={`flex min-h-12 w-full items-center gap-2 rounded-xl border-2 px-3 py-1.5 text-left text-sm leading-snug ${
        on[i] ? 'border-amber bg-amber text-graphite' : 'border-chalk/40 bg-band-deep text-chalk'
      }`}
    >
      <b className="font-mono text-base whitespace-nowrap">
        {LETTERS[i]}={on[i] ? 1 : 0}
      </b>
      <span>{t(`puzzle.${puzzle.id}.${LETTERS[i]}` as MessageKey)}</span>
    </button>
  );
  const place = (i: number) => (
    <button
      key={`g${i}`}
      type="button"
      data-testid={`puzzle-place-${i}`}
      data-gate={gates[i] ?? ''}
      aria-pressed={active === i}
      aria-label={t('puzzle.place', { n: number(i + 1), gate: gates[i] ?? t('puzzle.emptyPlace') })}
      onClick={() => setActive(i)}
      className={`grid h-[4.75rem] w-24 shrink-0 place-items-center rounded-2xl border-[3px] text-chalk ${
        active === i
          ? 'border-amber bg-band-deep'
          : gates[i]
            ? 'border-chalk/50'
            : 'border-dashed border-chalk/50'
      }`}
    >
      {gates[i] ? (
        <span className="grid place-items-center [&_svg]:h-9 [&_svg]:w-9">
          <ToolGlyph id={gates[i]!} />
          <span className="font-mono text-sm font-bold">{gates[i]}</span>
        </span>
      ) : (
        <span aria-hidden className="text-2xl font-bold">
          ?
        </span>
      )}
    </button>
  );
  const arrow = (key: string) => (
    <span key={key} aria-hidden className="text-xl text-chalk/70">
      →
    </span>
  );
  /** A gate and the two things that go into it. */
  const pair = (i: number, first: number) => (
    <div key={`p${i}`} className="flex min-w-0 items-center gap-2">
      <div className="min-w-0 flex-1 space-y-2">
        {input(first)}
        {input(first + 1)}
      </div>
      {arrow(`a${i}`)}
      {place(i)}
    </div>
  );

  return (
    <div className="space-y-4" data-testid="logic-puzzle-tab" data-puzzle={puzzle.id}>
      <Picker index={index} solved={solved} onChoose={go} />
      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <p className="p-4 text-lg leading-relaxed font-semibold" data-testid="puzzle-story">
          {t(`puzzle.${puzzle.id}` as MessageKey)}
        </p>
        <div className="grid lg:grid-cols-[1.25fr_1fr]">
          <div className="space-y-5 bg-bench p-4 text-chalk">
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-4">
              <div className="min-w-[17rem] flex-1 space-y-4">
                {pair(0, 0)}
                {puzzle.shape === 'two' && <div className="pr-[8.6rem]">{input(2)}</div>}
                {puzzle.shape === 'three' && pair(1, 2)}
              </div>
              {places > 1 && (
                <div className="flex items-center gap-2">
                  {arrow('last')}
                  {place(places - 1)}
                </div>
              )}
              <div className="flex items-center gap-2">
                {arrow('lamp')}
                <span
                  role="img"
                  data-testid="puzzle-lamp"
                  data-on={lamp === true}
                  aria-label={t(lamp ? 'gates.lit' : 'gates.dark')}
                  className={`h-14 w-14 rounded-full border-[3px] border-chalk transition-colors ${
                    lamp ? 'bg-amber shadow-[0_0_28px_6px_var(--color-amber)]' : 'bg-band-deep'
                  }`}
                />
              </div>
            </div>
            <div
              role="group"
              aria-label={t('puzzle.choose')}
              className="flex flex-wrap justify-center gap-2"
            >
              {PUZZLE_GATES.map((gate) => (
                <button
                  key={gate}
                  type="button"
                  data-testid={`puzzle-gate-${gate}`}
                  onClick={() => put(gate)}
                  className="flex min-h-12 items-center gap-1.5 rounded-xl bg-chalk px-3 font-mono text-sm font-bold text-graphite hover:brightness-95 [&_svg]:h-7 [&_svg]:w-7"
                >
                  <ToolGlyph id={gate} />
                  {gate}
                </button>
              ))}
            </div>
          </div>
          <div className="min-w-0 p-4">
            <table className="w-full text-center font-mono" data-testid="puzzle-table">
              <thead>
                <tr className="border-b border-line-strong text-sm text-ink-soft">
                  {LETTERS.slice(0, INPUTS[puzzle.shape]).map((letter) => (
                    <th key={letter} scope="col">
                      {letter}
                    </th>
                  ))}
                  <th scope="col" className="font-sans">
                    {t('puzzle.wanted')}
                  </th>
                  <th scope="col" className="font-sans">
                    {t('puzzle.yours')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, r) => {
                  const now = row.inputs.every((level, i) => level === on[i]);
                  const good = row.given === row.wanted;
                  return (
                    <tr
                      key={r}
                      data-right={row.given === null ? undefined : good}
                      className={now ? 'bg-amber-soft' : 'border-b border-line'}
                    >
                      {row.inputs.map((level, i) => (
                        <td key={i}>{level ? 1 : 0}</td>
                      ))}
                      <td className="font-bold">{row.wanted ? 1 : 0}</td>
                      <td
                        className={
                          row.given === null
                            ? 'text-ink-faint'
                            : `font-bold ${good ? 'text-ok' : 'text-danger'}`
                        }
                      >
                        {row.given === null ? '·' : `${row.given ? 1 : 0} ${good ? '✓' : '✗'}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-line p-4">
          <p
            aria-live="polite"
            data-testid="puzzle-says"
            data-done={done}
            className={`min-w-0 flex-[1_1_16rem] font-semibold ${done ? 'text-ok' : ''}`}
          >
            {done
              ? t('puzzle.done')
              : hint && wrong >= 0
                ? t('puzzle.hintIs', {
                    n: number(wrong + 1),
                    rule: t(`gates.rule.${puzzle.made[wrong]!}`),
                  })
                : full
                  ? t('puzzle.count', { right: number(right), all: number(rows.length) })
                  : t('puzzle.fill')}
          </p>
          {done ? (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                data-testid="puzzle-to-sheet"
                onClick={() =>
                  onOpenSheet(
                    circuitFromGates(puzzle.shape, gates as PuzzleGate[]),
                    t('puzzle.name', { n: number(index + 1) }),
                    `/logic?tab=puzzle&puzzle=${puzzle.id}`,
                  )
                }
              >
                {t('gates.toSheet')}
              </button>
              <button
                type="button"
                className="btn btn-primary px-5"
                data-testid="puzzle-next"
                onClick={() => go((index + 1) % PUZZLES.length)}
              >
                {t('puzzle.next')}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-secondary"
              data-testid="puzzle-hint"
              onClick={() => setHint(true)}
            >
              {t('puzzle.hint')}
            </button>
          )}
        </div>
      </div>
      <p className="text-sm text-ink-soft">{t('puzzle.kept')}</p>
    </div>
  );
}

/** Every puzzle as a numbered button, by level; those solved are lit. */
function Picker({
  index,
  solved,
  onChoose,
}: {
  index: number;
  solved: readonly string[];
  onChoose: (index: number) => void;
}) {
  const { t, number } = useT();
  const row = useChosenInSight<HTMLElement>(index);
  const levels = [1, 2, 3] as const;
  return (
    <nav
      ref={row}
      aria-label={t('puzzle.pick')}
      className="flex items-end gap-x-6 gap-y-3 overflow-x-auto pb-1 sm:flex-wrap"
    >
      {levels.map((level) => (
        <div key={level}>
          <p className="mb-1 text-sm text-ink-soft">{t(`practice.level.${level}`)}</p>
          <div className="flex gap-1.5">
            {PUZZLES.map((puzzle, i) =>
              puzzle.level === level ? (
                <button
                  key={puzzle.id}
                  type="button"
                  data-testid={`puzzle-pick-${puzzle.id}`}
                  data-solved={solved.includes(puzzle.id)}
                  aria-current={i === index ? 'step' : undefined}
                  aria-label={t(solved.includes(puzzle.id) ? 'puzzle.solvedN' : 'puzzle.name', {
                    n: number(i + 1),
                  })}
                  onClick={() => onChoose(i)}
                  className={`grid h-11 w-11 shrink-0 place-items-center rounded-full border-[3px] text-sm font-bold ${
                    solved.includes(puzzle.id) ? 'bg-ok text-surface' : 'bg-surface text-ink-soft'
                  } ${i === index ? 'border-amber' : solved.includes(puzzle.id) ? 'border-ok' : 'border-line-strong'}`}
                >
                  {solved.includes(puzzle.id) ? '✓' : number(i + 1)}
                </button>
              ) : null,
            )}
          </div>
        </div>
      ))}
    </nav>
  );
}
