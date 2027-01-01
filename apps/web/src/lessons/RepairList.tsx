import type { MessageKey } from '@banglalab/i18n';
import { REPAIRS } from '@banglalab/lessons';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { needsAccount, useVisitor } from '../account/visitor';
import { useT } from '../i18n';
import { FREE_REPAIRS, readStars } from '../lab/repair';
import { Stars } from '../lab/RepairStrip';

/** The broken circuits to choose from, by level, with the stars got for each (D-169). */
export function RepairList() {
  const { t, number } = useT();
  const navigate = useNavigate();
  const visitor = useVisitor();
  const [stars] = useState(readStars);
  return (
    <section aria-labelledby="repair-title" data-testid="repair-list">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 id="repair-title" className="text-2xl font-bold">
          {t('repair.title')}
        </h2>
        <span className="text-sm text-ink-soft tabular-nums">
          {t('lessons.trackProgress', {
            done: number(Object.keys(stars).length),
            total: number(REPAIRS.length),
          })}
        </span>
      </div>
      <p className="mt-1 max-w-2xl text-ink-soft">{t('repair.about')}</p>
      {([1, 2, 3] as const).map((level) => (
        <div key={level} className="mt-5">
          <h3 className="mb-2 font-semibold">{t(`practice.level.${level}`)}</h3>
          <ol className="grid gap-3 md:grid-cols-2">
            {REPAIRS.map((repair, i) => {
              if (repair.level !== level) return null;
              const n = i + 1;
              const closed = visitor && n > FREE_REPAIRS;
              return (
                <li key={repair.id}>
                  <button
                    type="button"
                    data-testid={`repair-open-${n}`}
                    data-mended={stars[repair.id] !== undefined}
                    onClick={() => {
                      if (!closed || !needsAccount('lesson', `/fix/${n}`))
                        void navigate(`/fix/${n}`);
                    }}
                    className="flex h-full w-full items-start gap-3 rounded-[var(--radius-card)] border border-line bg-surface p-4 text-left hover:border-line-strong"
                  >
                    <span
                      aria-hidden
                      className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-bold ${
                        stars[repair.id]
                          ? 'bg-ok text-surface'
                          : 'border-2 border-line-strong text-ink-soft'
                      }`}
                    >
                      {stars[repair.id] ? '✓' : number(n)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block leading-snug font-semibold">
                        {t(`repair.${repair.id}.story` as MessageKey)}
                      </span>
                      <span className="mt-1.5 flex flex-wrap items-center gap-x-3 text-sm text-ink-soft">
                        {stars[repair.id] && <Stars count={stars[repair.id]!} />}
                        {repair.program && <span>{t('repair.withUno')}</span>}
                        {closed && <span>{t('repair.needsAccount')}</span>}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      ))}
      <p className="mt-4 text-sm text-ink-soft">{t('repair.kept')}</p>
    </section>
  );
}
