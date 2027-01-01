import type { MessageKey } from '@banglalab/i18n';
import { useState } from 'react';
import { useT } from '../i18n';
import { PUZZLES, readSolved } from './puzzles';

/**
 * The way in to the logic lab (D-166): a gate to press at once, then a path of
 * the lab's own pages for school, college or university. Only what is built is
 * on a path. The level chosen is kept in this browser.
 */
const PATHS = {
  school: [
    ['gate', '?tab=gates&gate=AND'],
    ['puzzle', '?tab=puzzle&puzzle=press'],
    ['binary', '?tab=numbers&bits=4&n=5'],
    ['practice', '?tab=practice&topic=numbers&level=1'],
  ],
  college: [
    ['convert', '?tab=numbers&n=202'],
    ['negative', '?tab=numbers#numbers-negative'],
    ['codes', '?tab=numbers#numbers-codes'],
    ['gates', '?tab=gates&gate=NAND'],
    ['simplify', `?tab=equation&eq=${encodeURIComponent("Y = A'B + AB' + AB")}`],
    ['devices', '?tab=devices'],
    ['puzzle', '?tab=puzzle&puzzle=alarm'],
    ['practice', '?tab=practice&topic=gates&level=2'],
  ],
  university: [
    ['minterms', '?tab=equation&way=table'],
    ['kmap', `?tab=equation&eq=${encodeURIComponent("Y = A'B'C'D + A'BD + ABC'D + ACD")}`],
    ['nand', '?tab=gates&gate=XOR#gates-nand'],
    ['puzzle', '?tab=puzzle&puzzle=smoke'],
    ['devices', '?tab=devices&device=counter'],
    ['sheet', '?tab=sheet'],
    ['practice', '?tab=practice&topic=simplify&level=3'],
  ],
} as const;
type Level = keyof typeof PATHS;
const LEVELS = Object.keys(PATHS) as Level[];
const PUZZLE_LEVEL: Record<Level, number> = { school: 1, college: 2, university: 3 };

const KEY = 'banglalab.logic-level';
function readLevel(): Level {
  try {
    return LEVELS.find((level) => level === localStorage.getItem(KEY)) ?? 'school';
  } catch {
    return 'school';
  }
}

export function StartTab({ onGo }: { onGo: (address: string) => void }) {
  const { t, number } = useT();
  const [level, setLevel] = useState(readLevel);
  const [on, setOn] = useState([true, false]);
  const [solved] = useState(readSolved);
  const choose = (next: Level) => {
    setLevel(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Not allowed here: it is kept as long as the page is open.
    }
  };
  const puzzles = PUZZLES.filter((puzzle) => puzzle.level === PUZZLE_LEVEL[level]);
  const lit = on.every(Boolean);

  return (
    <div className="space-y-6" data-testid="logic-start-tab">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4 rounded-2xl bg-bench p-4 text-chalk sm:px-6">
        <div className="flex items-center gap-3">
          {on.map((level, i) => (
            <button
              key={i}
              type="button"
              data-testid={`start-switch-${i}`}
              aria-pressed={level}
              onClick={() => setOn(on.map((was, k) => (k === i ? !was : was)))}
              className={`min-h-12 w-16 rounded-xl border-2 font-mono text-lg font-bold ${
                level ? 'border-amber bg-amber text-graphite' : 'border-chalk/50 bg-band-deep'
              }`}
            >
              {'AB'[i]}={level ? 1 : 0}
            </button>
          ))}
          <span aria-hidden className="text-xl text-chalk/70">
            →
          </span>
          <span
            role="img"
            data-testid="start-lamp"
            data-on={lit}
            aria-label={t(lit ? 'gates.lit' : 'gates.dark')}
            className={`h-12 w-12 rounded-full border-[3px] border-chalk transition-colors ${
              lit ? 'bg-amber shadow-[0_0_24px_5px_var(--color-amber)]' : 'bg-band-deep'
            }`}
          />
        </div>
        <p className="min-w-0 flex-[1_1_18rem] text-lg text-pretty">{t('start.try')}</p>
      </div>

      <section className="space-y-4">
        <div>
          <h2 className="text-2xl font-bold">{t('start.title')}</h2>
          <p className="text-ink-soft">{t('start.about')}</p>
        </div>
        <div role="group" aria-label={t('start.title')} className="grid gap-3 sm:grid-cols-3">
          {LEVELS.map((id) => (
            <button
              key={id}
              type="button"
              data-testid={`start-level-${id}`}
              aria-pressed={level === id}
              onClick={() => choose(id)}
              className={`rounded-xl border-2 bg-surface px-4 py-3 text-left ${
                level === id ? 'border-accent' : 'border-line hover:border-line-strong'
              }`}
            >
              <span className="block text-lg font-bold">{t(`start.level.${id}`)}</span>
              <span className="text-sm text-ink-soft">{t(`start.levelAbout.${id}`)}</span>
            </button>
          ))}
        </div>
        <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="start-path">
          {PATHS[level].map(([id, to], i) => (
            <li key={`${level}-${id}`}>
              <button
                type="button"
                data-testid={`start-step-${id}`}
                onClick={() => onGo(`/logic${to}`)}
                className="flex h-full w-full items-start gap-3 rounded-xl border border-line bg-surface p-4 text-left hover:border-line-strong"
              >
                <span
                  aria-hidden
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-amber-soft font-bold text-amber-deep"
                >
                  {number(i + 1)}
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold">
                    {t(`start.${level}.${id}` as MessageKey)}
                  </span>
                  <span className="block text-sm text-ink-soft">
                    {t(`start.${level}.${id}.about` as MessageKey)}
                  </span>
                  {id === 'puzzle' && (
                    <span className="mt-1 block text-sm font-semibold text-ok">
                      {t('start.solved', {
                        done: number(puzzles.filter((p) => solved.includes(p.id)).length),
                        all: number(puzzles.length),
                      })}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
