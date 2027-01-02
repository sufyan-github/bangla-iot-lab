import { Link, useNavigate } from 'react-router';
import { useT } from '../i18n';
import { LedRow, ledsFor } from '../shell/LedRow';
import { classwork } from './classwork';
import { useAccount } from './client';

/** The lesson a class is on today, with one press to go to it (D-172). */
export function TodayLesson({
  lessonId,
  className,
  steps = 0,
  done = false,
  isNew = false,
}: {
  lessonId: string;
  className?: string;
  /** How many of its steps are finished. */
  steps?: number;
  done?: boolean;
  /** Just joined: who is here is looked up before the lesson opens. */
  isNew?: boolean;
}) {
  const text = useT();
  const { t, number } = text;
  const navigate = useNavigate();
  const refresh = useAccount((s) => s.refresh);
  const work = classwork(lessonId, text);
  const finished = done ? work.steps : Math.min(steps, work.steps);
  const label = t('account.stepsDone', { done: number(finished), total: number(work.steps) });
  return (
    <section
      className="space-y-3 rounded-[var(--radius-card)] border-2 border-amber bg-surface p-4 sm:p-5"
      data-testid="today-lesson"
      data-lesson={lessonId}
    >
      <div>
        <h2 className="text-sm text-ink-soft">
          {t('classes.today')}
          {className && ` · ${className}`}
        </h2>
        <p className="text-xl leading-snug font-bold">{work.title}</p>
      </div>
      {finished > 0 && work.steps > 1 && (
        <LedRow leds={ledsFor(finished, work.steps)} label={label} />
      )}
      <Link
        to={work.to}
        data-testid="today-start"
        className="btn btn-primary min-h-12 w-full px-6 sm:w-auto"
        onClick={(event) => {
          if (!isNew) return;
          event.preventDefault();
          void refresh().then(() => navigate(work.to));
        }}
      >
        {t(done ? 'classes.again' : finished > 0 ? 'lessons.continue' : 'classes.start')}
      </Link>
    </section>
  );
}
