import { LESSONS, type Lesson } from '@banglalab/lessons';
import { PART_DEFINITIONS } from '@banglalab/parts';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { needsAccount } from '../account/visitor';
import { useT } from '../i18n';
import { PartIcon } from '../lab/Palette';
import { LedRow, ledsFor } from '../shell/LedRow';
import { useHashScroll } from '../shell/useHashScroll';
import type { ProjectRecord } from '../storage/projects';
import { useMyProjects } from '../storage/useMyProjects';
import {
  LOGIC_STAGE,
  STAGES,
  firstLeft,
  lessonsOf,
  projectsReady,
  stageById,
  stageOf,
  type Stage,
} from './path';
import { RepairList } from './RepairList';
import { lessonIcon, lessonInHand } from './ResumeLesson';
import { lessonProjects, startLesson } from './start';

type State = 'new' | 'started' | 'done';
/** What stands for a stage on the path: a part its lessons are about. */
const STAGE_ICONS = {
  display: 'led',
  sensors: 'ultrasonic',
  motors: 'servo',
  comms: 'esp32',
  projects: 'l298n',
  logic: 'logic',
} as const;

/**
 * The lessons as a path (D-168): what to do next at the top, the five stages
 * under it, and the lessons of one stage at a time. A stage's further lessons
 * are behind a button, and nothing is locked. The stage is in the address, and
 * a link to a lesson (#its-id) opens the stage it is in. Progress is this
 * device's or account's own projects, as before.
 */
export function LessonsPage() {
  const { t, locale, number } = useT();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [params] = useSearchParams();
  const projects = useMyProjects();
  const latest = lessonProjects(projects.data ?? []);
  const start = useMutation({
    mutationFn: (lesson: Lesson) => startLesson(lesson, lesson.title[locale]),
    onSuccess: (project) => navigate(`/lab/${project.id}`),
  });
  const stateOf = (lesson: Lesson): State => {
    const project = latest.get(lesson.id);
    const done = project?.lesson?.done.length ?? 0;
    return !project ? 'new' : done === lesson.steps.length ? 'done' : 'started';
  };
  const isDone = (id: string) => {
    const lesson = LESSONS.find((l) => l.id === id);
    return lesson !== undefined && stateOf(lesson) === 'done';
  };
  const finishedOf = (lessons: readonly Lesson[]) =>
    lessons.filter((lesson) => stateOf(lesson) === 'done').length;
  const progress = (lessons: readonly Lesson[]) =>
    t('lessons.trackProgress', {
      done: number(finishedOf(lessons)),
      total: number(lessons.length),
    });

  // The lesson in hand, or else the next of the path.
  const inHand = lessonInHand(projects.data ?? []);
  const next = inHand?.lesson ?? firstLeft(isDone);
  const named = hash.length > 1 ? decodeURIComponent(hash.slice(1)) : '';
  const stage =
    stageById(params.get('stage')) ??
    stageOf(named) ??
    (next && stageOf(next.id)) ??
    STAGES.at(-1)!;
  /** The broken circuits, beside the path like the logic lessons (D-169). */
  const repairs = params.get('stage') === 'repair';
  const [opened, setOpened] = useState<{ stage: string; more: boolean } | null>(null);
  // Open from the start when the lesson linked to, or the one in hand, is among them.
  const more =
    opened?.stage === stage.id
      ? opened.more
      : stage.more.some((l) => l.id === named || l.id === inHand?.lesson.id);
  useHashScroll(!projects.isPending);

  const begin = (lesson: Lesson) => {
    if (!needsAccount('lesson', `/start/lesson/${lesson.id}`)) start.mutate(lesson);
  };
  const index = STAGES.indexOf(stage);
  const ready = projectsReady(isDone);
  const list = (lessons: readonly Lesson[], first: number) => (
    <ol className="grid gap-3 md:grid-cols-2">
      {lessons.map((lesson, i) => (
        <LessonCard
          key={lesson.id}
          lesson={lesson}
          number={first + i}
          next={lesson === next}
          project={latest.get(lesson.id)}
          isDone={isDone}
          busy={start.isPending}
          onStart={() => begin(lesson)}
          onOpen={(id) => navigate(`/lab/${id}`)}
        />
      ))}
    </ol>
  );

  return (
    <main className="flex-1" data-testid="lessons-page">
      <div className="band">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-6 gap-y-4 px-4 py-6">
          <div className="min-w-0 flex-[1_1_16rem]">
            <h1 className="text-2xl leading-tight font-extrabold sm:text-3xl">
              {t('lessons.title')}
            </h1>
            <p className="mt-1 text-chalk/80 tabular-nums" data-testid="path-progress">
              {progress(LESSONS)}
            </p>
          </div>
          {next ? (
            <div
              className="flex min-w-0 flex-[2_1_22rem] flex-wrap items-center gap-x-4 gap-y-3 rounded-[var(--radius-card)] bg-band-deep p-4"
              data-testid="path-next"
              data-goes-to={next.id}
            >
              <div className="min-w-0 flex-[1_1_12rem]">
                <p className="text-sm text-chalk/80">
                  {t(inHand ? 'lessons.resume' : 'lessons.next')}
                </p>
                <p className="text-lg leading-snug font-bold">{next.title[locale]}</p>
              </div>
              <button
                type="button"
                className="btn btn-primary min-h-12 px-6"
                data-testid="path-go"
                disabled={start.isPending}
                onClick={() => (inHand ? navigate(`/lab/${inHand.project.id}`) : begin(next))}
              >
                {t(inHand ? 'lessons.continue' : 'lessons.start')}
              </button>
            </div>
          ) : (
            <p className="flex-[2_1_22rem] text-lg font-bold" data-testid="path-finished">
              {t('lessons.pathDone')}
            </p>
          )}
        </div>
      </div>

      <div className="mx-auto max-w-4xl px-4 py-6">
        {start.isError && (
          <p
            role="alert"
            className="mb-4 rounded-lg border-2 border-danger bg-danger-soft px-4 py-3"
          >
            {t('home.storageError')}
          </p>
        )}

        <nav aria-label={t('lessons.stages')} className="relative mb-7">
          {/* The wire the stages are on. */}
          <span
            aria-hidden
            className="absolute top-6 right-[10%] left-[10%] h-[3px] bg-line-strong"
          />
          <ol className="relative grid grid-cols-5">
            {STAGES.map((s) => (
              <li key={s.id}>
                <Stop stage={s} chosen={!repairs && s === stage} done={finishedOf(lessonsOf(s))} />
              </li>
            ))}
          </ol>
        </nav>

        {repairs ? (
          <RepairList />
        ) : (
          <section aria-labelledby="stage-title" data-testid="stage" data-stage={stage.id}>
            <div className="mb-4">
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <h2 id="stage-title" className="text-2xl font-bold">
                  {index >= 0
                    ? t('lessons.stageN', {
                        n: number(index + 1),
                        name: t(`lessons.stage.${stage.id}`),
                      })
                    : t(`lessons.stage.${stage.id}`)}
                </h2>
                <span className="text-sm text-ink-soft tabular-nums">
                  {progress(lessonsOf(stage))}
                </span>
              </div>
              <p className="mt-1 max-w-2xl text-ink-soft">{t(`lessons.stageAbout.${stage.id}`)}</p>
            </div>

            {list(stage.core, 1)}
            {stage.more.length > 0 && (
              <div className="mt-3 space-y-3">
                <button
                  type="button"
                  className="btn btn-secondary"
                  data-testid="stage-more"
                  aria-expanded={more}
                  onClick={() => setOpened({ stage: stage.id, more: !more })}
                >
                  {more
                    ? t('lessons.lessLessons')
                    : t('lessons.moreLessons', { count: number(stage.more.length) })}
                </button>
                {more && list(stage.more, stage.core.length + 1)}
              </div>
            )}
          </section>
        )}

        {!repairs && stage.id !== 'projects' && stage.id !== 'logic' && (
          <p className="mt-5 rounded-[var(--radius-card)] bg-sunk p-4" data-testid="path-ready">
            {ready.length === 0 ? (
              t('lessons.readyNone')
            ) : (
              <>
                <span className="font-semibold">{t('lessons.readyFor')}</span>{' '}
                {ready.map((project, i) => (
                  <span key={project.id}>
                    {i > 0 && ', '}
                    <Link
                      to={`/lessons#${project.id}`}
                      className="text-accent underline underline-offset-2"
                    >
                      {project.title[locale]}
                    </Link>
                  </span>
                ))}
              </>
            )}
          </p>
        )}

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <Beside
            id="logic"
            chosen={!repairs && stage === LOGIC_STAGE}
            name={t('lessons.stage.logic')}
            about={`${t('lessons.logicBeside')} ${progress(LOGIC_STAGE.core)}`}
          />
          <Beside
            id="repair"
            chosen={repairs}
            name={t('repair.title')}
            about={t('repair.beside')}
          />
        </div>
        <p className="mt-6 text-sm text-ink-soft">{t('lessons.licence')}</p>
      </div>
    </main>
  );
}

/** Something beside the path: a course or a game of its own. */
function Beside(props: { id: 'logic' | 'repair'; chosen: boolean; name: string; about: string }) {
  return (
    <Link
      to={`/lessons?stage=${props.id}`}
      aria-current={props.chosen ? 'true' : undefined}
      data-testid={`path-stop-${props.id}`}
      className={`flex items-center gap-4 rounded-[var(--radius-card)] border-2 bg-surface p-4 ${
        props.chosen ? 'border-accent' : 'border-line hover:border-line-strong'
      }`}
    >
      <PartIcon type={props.id === 'logic' ? 'logic' : 'probe'} size={30} />
      <span className="min-w-0">
        <span className="block font-semibold">{props.name}</span>
        <span className="block text-sm text-ink-soft">{props.about}</span>
      </span>
    </Link>
  );
}

const Tick = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" aria-hidden>
    <path d="M5 12.5l4.5 4.5L19 7.5" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** A stage as a stop on the wire: a link, with how many of its lessons are finished. */
function Stop({ stage, chosen, done }: { stage: Stage; chosen: boolean; done: number }) {
  const { t, number } = useT();
  const total = lessonsOf(stage).length;
  return (
    <Link
      to={`/lessons?stage=${stage.id}`}
      aria-current={chosen ? 'true' : undefined}
      data-testid={`path-stop-${stage.id}`}
      className="flex flex-col items-center gap-1 text-center"
    >
      <span
        className={`grid h-12 w-12 place-items-center rounded-full border-[3px] ${
          chosen
            ? 'border-amber bg-band text-chalk'
            : done === total
              ? 'border-ok bg-ok text-surface'
              : 'border-line-strong bg-surface text-ink-soft'
        }`}
      >
        {done === total ? <Tick /> : <PartIcon type={STAGE_ICONS[stage.id]} />}
      </span>
      <span
        className={`text-[0.6875rem] leading-tight sm:text-sm ${chosen ? 'font-bold' : 'text-ink-soft'}`}
      >
        {t(`lessons.stage.${stage.id}`)}
      </span>
      <span className="text-xs text-ink-faint tabular-nums">
        {number(done)}/{number(total)}
      </span>
    </Link>
  );
}

/** One lesson of a stage. */
function LessonCard(props: {
  lesson: Lesson;
  number: number;
  /** The one to do next: it stands out. */
  next: boolean;
  project: ProjectRecord | undefined;
  isDone(id: string): boolean;
  busy: boolean;
  onStart(): void;
  onOpen(projectId: string): void;
}) {
  const { lesson, project } = props;
  const { t, locale, number } = useT();
  const total = lesson.steps.length;
  const done = project?.lesson?.done.length ?? 0;
  const state: State = !project ? 'new' : done === total ? 'done' : 'started';
  const partName = (id: string) =>
    PART_DEFINITIONS.find((definition) => definition.id === id)?.name[locale] ?? id;
  const stepsDone = t('lessons.state.started', { done: number(done), total: number(total) });
  const before = (lesson.after ?? []).filter((id) => !props.isDone(id));
  return (
    <li
      id={lesson.id}
      data-testid="lesson-card"
      data-lesson={lesson.id}
      data-state={state}
      data-next={props.next}
      className={`flex scroll-mt-4 flex-col gap-3 rounded-[var(--radius-card)] bg-surface p-4 target:ring-2 target:ring-amber ${
        props.next ? 'border-2 border-amber shadow-[var(--shadow-raised)]' : 'border border-line'
      }`}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-bold tabular-nums ${
            state === 'done'
              ? 'bg-ok text-surface'
              : props.next
                ? 'bg-amber text-graphite'
                : 'border-2 border-line-strong text-ink-soft'
          }`}
        >
          {state === 'done' ? <Tick /> : number(props.number)}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[1.0625rem] leading-snug font-semibold">{lesson.title[locale]}</h3>
          <p className="mt-0.5 text-sm text-ink-soft">{lesson.summary[locale]}</p>
          <p className="mt-1 text-xs text-ink-faint">
            {[...lesson.parts.map(partName), t('lessons.steps', { count: number(total) })].join(
              ', ',
            )}
          </p>
          {state === 'new' && lesson.after && lesson.after.length > 0 && (
            <p className="mt-1 text-sm" data-testid="lesson-after">
              {before.length === 0 ? (
                <span className="font-semibold text-ok">{t('lessons.ready')}</span>
              ) : (
                <>
                  {t('lessons.before')}{' '}
                  {before.map((id, i) => (
                    <span key={id}>
                      {i > 0 && ', '}
                      <Link
                        to={`/lessons#${id}`}
                        className="text-accent underline underline-offset-2"
                      >
                        {LESSONS.find((l) => l.id === id)?.title[locale] ?? id}
                      </Link>
                    </span>
                  ))}
                </>
              )}
            </p>
          )}
          {state === 'started' && (
            <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-soft tabular-nums">
              <LedRow leds={ledsFor(done, total)} label={stepsDone} />
              {stepsDone}
            </p>
          )}
          {state === 'done' && (
            <p className="mt-1 text-sm font-semibold text-ok">{t('lessons.state.done')}</p>
          )}
        </div>
        <span className="shrink-0 text-ink-faint">
          <PartIcon type={lessonIcon(lesson)} />
        </span>
      </div>
      <div className="mt-auto flex flex-wrap gap-1.5 pl-12">
        {project && (
          <button
            type="button"
            data-testid="lesson-continue"
            onClick={() => props.onOpen(project.id)}
            className={`btn min-h-11 px-4 text-sm ${props.next ? 'btn-primary' : 'btn-secondary'}`}
          >
            {t(state === 'done' ? 'lessons.open' : 'lessons.continue')}
          </button>
        )}
        <button
          type="button"
          data-testid="lesson-start"
          disabled={props.busy}
          onClick={props.onStart}
          className={`btn min-h-11 px-4 text-sm ${
            project ? 'btn-quiet' : props.next ? 'btn-primary' : 'btn-secondary'
          }`}
        >
          {t(project ? 'lessons.again' : 'lessons.start')}
        </button>
      </div>
    </li>
  );
}
