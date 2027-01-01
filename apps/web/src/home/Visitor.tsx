import { LESSONS } from '@banglalab/lessons';
import type { MessageKey } from '@banglalab/i18n';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { needsAccount } from '../account/visitor';
import { useT } from '../i18n';
import { PartIcon } from '../lab/Palette';
import { lessonIcon } from '../lessons/ResumeLesson';
import { FirstCircuit } from './FirstCircuit';

/** The first lesson: a board, an LED and a program that blinks it. */
const FIRST_LESSON = 'esp32-blink';
const startFirst = () => needsAccount('lesson', `/start/lesson/${FIRST_LESSON}`);

/**
 * The home page to a visitor (D-150, D-165): something to do before anything
 * to read, then a way in for each kind of person, and what they could build.
 */
export function VisitorHero() {
  const { t } = useT();
  return (
    // On a phone the circuit comes right after the words that say to press its switch.
    <div className="mx-auto grid max-w-5xl gap-x-12 gap-y-5 px-4 pt-7 pb-7 sm:pt-10 sm:pb-9 lg:grid-cols-[1.1fr_1fr] lg:items-center">
      <div className="lg:self-end">
        <h1 className="text-3xl leading-tight font-extrabold text-balance sm:text-[2.75rem]">
          {t('visitor.title')}
        </h1>
        <p className="mt-3 max-w-xl text-lg text-pretty text-chalk/80">{t('visitor.pitch')}</p>
      </div>
      <div className="mx-auto w-full max-w-sm lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:max-w-md">
        <FirstCircuit />
      </div>
      <div className="flex flex-wrap gap-3 max-sm:justify-center lg:self-start">
        <button
          type="button"
          data-testid="visitor-first"
          onClick={startFirst}
          className="btn btn-primary min-h-12 px-6 text-lg"
        >
          {t('visitor.first')}
        </button>
        <Link
          to="/try/uno"
          data-testid="visitor-try"
          className="btn min-h-12 border-2 border-chalk/50 px-5 text-lg text-chalk hover:bg-chalk/10"
        >
          <span aria-hidden>▶</span>
          {t('visitor.try')}
        </Link>
      </div>
    </div>
  );
}

const card =
  'group flex h-full w-full items-start gap-3 rounded-[var(--radius-card)] border border-line bg-surface p-4 text-left transition hover:border-accent hover:shadow-[var(--shadow-raised)]';

function Inside({ icon, title, about }: { icon: string; title: string; about: string }) {
  return (
    <>
      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-[var(--radius-control)] bg-mat-soft text-accent">
        <PartIcon type={icon} />
      </span>
      <span className="min-w-0">
        <span className="block font-semibold leading-snug group-hover:text-accent">{title}</span>
        <span className="mt-0.5 block text-sm text-ink-soft">{about}</span>
      </span>
    </>
  );
}

function Row({
  title,
  columns,
  children,
}: {
  title: string;
  columns: string;
  children: ReactNode;
}) {
  return (
    <section className="mb-9">
      <h2 className="mb-3 text-xl font-bold">{title}</h2>
      <ul className={`grid gap-3 ${columns}`}>{children}</ul>
    </section>
  );
}

/** Which are you? A way in for someone new, someone with a kit and someone here for logic. */
export function VisitorWays() {
  const { t } = useT();
  return (
    <Row title={t('visitor.who')} columns="sm:grid-cols-3">
      <li>
        <button type="button" data-testid="way-new" onClick={startFirst} className={card}>
          <Inside icon="led" title={t('visitor.who.new')} about={t('visitor.who.newAbout')} />
        </button>
      </li>
      <li>
        <Link to="/lessons" data-testid="way-kit" className={card}>
          <Inside icon="esp32" title={t('visitor.who.kit')} about={t('visitor.who.kitAbout')} />
        </Link>
      </li>
      <li>
        <Link to="/logic" data-testid="home-logic" className={card}>
          <Inside icon="logic" title={t('visitor.who.logic')} about={t('visitor.who.logicAbout')} />
        </Link>
      </li>
    </Row>
  );
}

/** Projects from the lessons, by what the finished thing does. */
const PROJECTS = {
  'auto-watering': 'visitor.build.watering',
  'smart-dustbin': 'visitor.build.dustbin',
  'street-light': 'visitor.build.light',
  'smart-parking': 'visitor.build.parking',
} as const satisfies Record<string, MessageKey>;

/** What they could build: each opens at its place among the lessons. */
export function VisitorProjects() {
  const { t, locale } = useT();
  return (
    <Row title={t('visitor.build')} columns="sm:grid-cols-2 lg:grid-cols-4">
      {LESSONS.flatMap((lesson) => {
        const about = PROJECTS[lesson.id as keyof typeof PROJECTS];
        return about
          ? [
              <li key={lesson.id}>
                <Link to={`/lessons#${lesson.id}`} data-testid="visitor-project" className={card}>
                  <Inside icon={lessonIcon(lesson)} title={lesson.title[locale]} about={t(about)} />
                </Link>
              </li>,
            ]
          : [];
      })}
    </Row>
  );
}

/** What needs an account and what does not: short, and last (D-165). */
export function VisitorGuide() {
  const { t } = useT();
  return (
    <section
      data-testid="visitor-guide"
      className="mt-9 flex flex-wrap items-center gap-x-8 gap-y-4 rounded-[var(--radius-card)] border border-line bg-surface p-5"
    >
      <div className="min-w-0 flex-[1_1_22rem] space-y-1.5">
        <p>
          <b className="text-ok">{t('visitor.free')}:</b> {t('visitor.freeList')}
        </p>
        <p>
          <b className="text-amber-deep">{t('visitor.account')}:</b> {t('visitor.accountList')}
        </p>
      </div>
      <Link to="/account?start=new" className="btn btn-secondary px-5" data-testid="guide-sign-up">
        {t('visitor.signUp')}
      </Link>
    </section>
  );
}
