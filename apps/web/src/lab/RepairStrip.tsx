import type { MessageKey } from '@banglalab/i18n';
import { REPAIRS } from '@banglalab/lessons';
import { useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router';
import { needsAccount } from '../account/visitor';
import { useT } from '../i18n';
import {
  FREE_REPAIRS,
  MOST_HELP,
  readStars,
  repairContent,
  repairNumber,
  starsFor,
  useRepair,
} from './repair';
import { useLab } from './store';

/** Stars got, of three. */
export function Stars({ count, size = 18 }: { count: number; size?: number }) {
  const { t, number } = useT();
  return (
    <span
      role="img"
      aria-label={t('repair.stars', { n: number(count) })}
      data-stars={count}
      className="inline-flex gap-0.5"
    >
      {[1, 2, 3].map((n) => (
        <svg key={n} viewBox="0 0 24 24" width={size} height={size} aria-hidden>
          <path
            d="M12 3l2.7 5.8 6.3.7-4.7 4.3 1.3 6.2L12 16.9 6.4 20l1.3-6.2L3 9.5l6.3-.7z"
            className={n <= count ? 'fill-amber stroke-amber' : 'fill-none stroke-line-strong'}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
      ))}
    </span>
  );
}

/**
 * Over the board of a circuit to be mended (D-169): what is the matter, what
 * it must do, help a step at a time; and once it works, what it was and the
 * way to the next.
 */
export function RepairStrip() {
  const repair = useRepair((s) => s.repair);
  const help = useRepair((s) => s.help);
  const seen = useRepair((s) => s.seen);
  const mended = useRepair((s) => s.mended);
  const { t, number } = useT();
  const navigate = useNavigate();
  // On a phone the part was put right in the panel below: back up to the good news.
  const strip = useRef<HTMLElement>(null);
  useEffect(() => {
    if (mended) strip.current?.scrollIntoView({ block: 'nearest' });
  }, [mended]);
  if (!repair) return null;
  const say = (part: string) => t(`repair.${repair.id}.${part}` as MessageKey);
  const index = repairNumber(repair);
  // On to the next one not mended yet.
  const stars = readStars();
  const next = [...REPAIRS.slice(index), ...REPAIRS.slice(0, index)].find((r) => !stars[r.id]);
  const goNext = () => {
    const n = repairNumber(next!);
    if (n <= FREE_REPAIRS || !needsAccount('lesson', `/fix/${n}`)) void navigate(`/fix/${n}`);
  };
  const again = async () => {
    const content = await repairContent(repair);
    useLab.getState().open({ ...content, id: useLab.getState().projectId! });
  };

  return (
    <section
      ref={strip}
      aria-label={t('repair.title')}
      data-testid="repair"
      data-repair={index}
      data-mended={mended}
      className={`shrink-0 border-b px-3 py-2 lg:px-4 ${mended ? 'border-ok bg-ok-soft' : 'border-line bg-surface'}`}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-[1_1_18rem]" aria-live="polite">
          {mended ? (
            <>
              <p className="flex flex-wrap items-center gap-x-3 font-bold text-ok">
                {t('repair.mended')} <Stars count={starsFor(help)} />
              </p>
              <p className="text-sm leading-snug" data-testid="repair-was">
                {say('was')}
              </p>
            </>
          ) : (
            <>
              <p className="leading-snug font-semibold" data-testid="repair-story">
                {say('story')}
              </p>
              <ul className="mt-0.5 flex flex-wrap gap-x-4 text-sm text-ink-soft">
                {repair.goals.map((goal) => (
                  <li key={goal} data-goal={goal} data-seen={seen.includes(goal)}>
                    <span aria-hidden className={seen.includes(goal) ? 'font-bold text-ok' : ''}>
                      {seen.includes(goal) ? '✓' : '○'}
                    </span>{' '}
                    {t(`repair.goal.${goal}`)}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {mended ? (
            <>
              {next && (
                <button
                  type="button"
                  className="btn btn-primary min-h-11 px-4"
                  data-testid="repair-next"
                  onClick={goNext}
                >
                  {t('repair.next')}
                </button>
              )}
              <Link to="/lessons?stage=repair" className="btn btn-secondary min-h-11 px-3">
                {t('repair.all')}
              </Link>
            </>
          ) : (
            <>
              {help < MOST_HELP && (
                <button
                  type="button"
                  className="btn btn-secondary min-h-11 px-3"
                  data-testid="repair-help"
                  onClick={() => useRepair.getState().askHelp()}
                >
                  {t(help === 0 ? 'repair.help' : 'repair.moreHelp')}
                </button>
              )}
              <button
                type="button"
                className="btn btn-quiet min-h-11 px-3"
                data-testid="repair-again"
                onClick={() => void again()}
              >
                {t('repair.again')}
              </button>
            </>
          )}
        </div>
      </div>
      {!mended && help > 0 && (
        <p
          role="status"
          data-testid="repair-helps"
          className="mt-2 rounded-lg border-l-4 border-amber bg-amber-soft px-3 py-1.5 text-sm leading-snug"
        >
          <span className="text-ink-soft tabular-nums">
            {number(help)}/{number(MOST_HELP)}{' '}
          </span>
          {say(`help${help}`)}
        </p>
      )}
    </section>
  );
}
