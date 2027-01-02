import { LESSONS, REPAIRS } from '@banglalab/lessons';
import { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n';
import { LOGIC_STAGE, STAGES, lessonsOf } from '../lessons/path';
import { LedRow, type Led } from '../shell/LedRow';
import { classwork, repairWork, stuckAt, type AtWork } from './classwork';
import { call, type ClassSummary } from './client';
import { Problem, ShownOnce, input } from './ui';

interface Board {
  lessonId: string | null;
  /** The lessons set, the newest first. */
  lessons: string[];
  learners: AtWork[];
  /** The server's clock, which the times on the board go by. */
  now: number;
}

/** How often the board asks again while it is being looked at. */
const AGAIN_MS = 15_000;
/** A lesson with more steps than this is shown as a number, to keep to one line on a phone. */
const MOST_LEDS = 8;
const DAY = 86_400_000;

/**
 * One class as its teacher sees it (D-172): the code to write on the board,
 * the lesson of the day, and every nickname with the steps done in it, kept
 * up to date while the page is open. When several have been on one step for
 * some minutes, it says so.
 */
export function ClassBoard({
  room,
  others,
  onChanged,
}: {
  room: ClassSummary;
  /** The teacher's other classes in the same school, where a learner may be moved. */
  others: { id: string; name: string }[];
  onChanged: () => Promise<void>;
}) {
  const text = useT();
  const { t, number } = text;
  const [board, setBoard] = useState<Board | null>(null);
  /** An earlier lesson being looked at; null for today's. */
  const [earlier, setEarlier] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const answer = await call<Board>(
      `/v1/classes/${room.id}/board${earlier ? `?lesson=${earlier}` : ''}`,
    );
    if (answer.ok) setBoard(answer.value);
    setError(answer.ok ? null : answer.error);
  }, [room.id, earlier]);
  useEffect(() => {
    void load();
    const look = () => document.visibilityState === 'visible' && void load();
    const again = setInterval(look, AGAIN_MS);
    document.addEventListener('visibilitychange', look);
    return () => {
      clearInterval(again);
      document.removeEventListener('visibilitychange', look);
    };
  }, [load]);

  /** Does something to the class, and shows how it is then. */
  const act = async <T,>(path: string, body: unknown = {}) => {
    setBusy(true);
    const answer = await call<T>(`/v1/classes/${room.id}/${path}`, body);
    setBusy(false);
    if (answer.ok) await Promise.all([load(), onChanged()]);
    setError(answer.ok ? null : answer.error);
    return answer.ok ? answer.value : null;
  };
  const set = async (lessonId: string) => {
    if (!(await act('assignments', { lessonId }))) return;
    setEarlier(null);
  };

  const shown = board?.lessonId ?? null;
  const work = shown ? classwork(shown, text) : null;
  return (
    <section
      className="space-y-4 rounded-[var(--radius-card)] border border-line bg-surface p-4 sm:p-5"
      data-testid="class-board"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 className="text-xl font-bold">{room.name}</h2>
        <span className="text-sm text-ink-soft tabular-nums" data-testid="class-size">
          {t('classes.joined', { count: number(board?.learners.length ?? room.learners) })}
        </span>
      </div>
      {/* Side by side on a laptop: the code to copy out, and who is where. */}
      <div className="grid items-start gap-x-6 gap-y-4 lg:grid-cols-2">
        <div className="space-y-4">
          <JoinCode room={room} busy={busy} onNew={() => void act('join-code')} />
          <label className="block">
            <span className="mb-1 block text-sm text-ink-soft">{t('classes.today')}</span>
            <select
              data-testid="assign-lesson"
              className={input}
              disabled={!board || busy}
              value={board?.lessons[0] ?? ''}
              onChange={(event) => event.target.value && void set(event.target.value)}
            >
              {!board?.lessons.length && <option value="">{t('classes.pick')}</option>}
              <LessonOptions />
            </select>
          </label>
          {board && board.lessons.length > 1 && (
            <div
              className="flex gap-2 overflow-x-auto pb-1"
              role="group"
              data-testid="class-earlier"
            >
              {board.lessons.slice(0, 6).map((id, i) => (
                <button
                  key={id}
                  type="button"
                  className="chip min-h-11 shrink-0"
                  aria-pressed={shown === id}
                  onClick={() => setEarlier(i === 0 ? null : id)}
                >
                  {classwork(id, text).title}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="min-w-0 space-y-4">
          <Problem error={error} />
          {!board ? (
            !error && <p className="text-sm text-ink-soft">{t('account.loading')}</p>
          ) : board.learners.length === 0 ? (
            <p className="text-ink-soft" data-testid="class-empty">
              {t('classes.empty')}
            </p>
          ) : (
            <>
              <ul className="divide-y divide-line border-y border-line" data-testid="roster">
                {board.learners.map((learner) => (
                  <LearnerRow
                    key={learner.enrolment}
                    learner={learner}
                    steps={work?.steps ?? 0}
                    others={others}
                    act={act}
                  />
                ))}
              </ul>
              {work && <ClassNote board={board} />}
            </>
          )}
          <p className="text-xs text-ink-soft">{t('classes.sees')}</p>
        </div>
      </div>
      <EndClass onEnd={() => void act('archive')} />
    </section>
  );
}

/** Every lesson by its stage, and the circuits to mend. */
function LessonOptions() {
  const text = useT();
  const { t, locale } = text;
  const placed = new Set<string>();
  const option = (id: string, title: string) => {
    placed.add(id);
    return (
      <option key={id} value={id}>
        {title}
      </option>
    );
  };
  const stages = [...STAGES, LOGIC_STAGE].map((stage) => (
    <optgroup key={stage.id} label={t(`lessons.stage.${stage.id}`)}>
      {lessonsOf(stage).map((lesson) => option(lesson.id, lesson.title[locale]))}
    </optgroup>
  ));
  return (
    <>
      {stages}
      {LESSONS.filter((l) => !placed.has(l.id)).map((l) => option(l.id, l.title[locale]))}
      <optgroup label={t('repair.title')}>
        {REPAIRS.map((_, i) => option(repairWork(i + 1), classwork(repairWork(i + 1), text).title))}
      </optgroup>
    </>
  );
}

/** The code, written as on a slate for the classroom's board, with the address it is typed at. */
function JoinCode({ room, busy, onNew }: { room: ClassSummary; busy: boolean; onNew: () => void }) {
  const { t, number } = useT();
  const [asking, setAsking] = useState(false);
  const left = room.joinCodeExpiresAt ? Date.parse(room.joinCodeExpiresAt) - Date.now() : 0;
  const working = room.joinCode !== null && left > 0;
  const fresh = (
    <button
      type="button"
      data-testid="class-new-code"
      disabled={busy}
      className={working ? 'btn btn-danger' : 'btn btn-primary px-5'}
      onClick={() => {
        setAsking(false);
        onNew();
      }}
    >
      {t(working ? 'classes.confirmNewCode' : 'account.newCode')}
    </button>
  );
  if (!working) {
    return (
      <div
        className="space-y-3 rounded-[var(--radius-card)] bg-amber-soft p-4"
        data-testid="code-expired"
      >
        <p>{t('classes.codeEnded')}</p>
        {fresh}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <div className="rounded-[var(--radius-card)] bg-mat px-4 py-4 text-center text-chalk">
        <p className="text-sm text-chalk/80">{t('classes.write')}</p>
        <p className="mt-1 font-semibold break-words sm:text-lg" data-testid="join-address">
          {window.location.host}/join
        </p>
        <p
          data-testid="join-code-shown"
          className="my-1 font-mono text-4xl font-bold tracking-[0.12em] whitespace-nowrap sm:text-6xl lg:text-5xl"
        >
          {room.joinCode}
        </p>
        <p className="text-sm text-chalk/80">
          {t('classes.codeDays', { days: number(Math.max(1, Math.ceil(left / DAY))) })}
        </p>
      </div>
      {asking ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">{t('classes.newCodeAbout')}</span>
          {fresh}
          <button type="button" className="btn btn-quiet" onClick={() => setAsking(false)}>
            {t('owner.confirm.no')}
          </button>
        </div>
      ) : (
        <button
          type="button"
          data-testid="class-new-code-ask"
          className="btn btn-quiet -ml-2.5 min-h-11 text-sm"
          onClick={() => setAsking(true)}
        >
          {t('account.newCode')}
        </button>
      )}
    </div>
  );
}

/** A nickname and the steps done; pressed, what the teacher can do for that learner. */
function LearnerRow({
  learner,
  steps,
  others,
  act,
}: {
  learner: AtWork;
  steps: number;
  others: { id: string; name: string }[];
  act: <T>(path: string, body?: unknown) => Promise<T | null>;
}) {
  const { t, number } = useT();
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState<'key' | 'remove' | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const done = learner.done ? steps : Math.min(learner.steps, steps);
  const label = t('account.stepsDone', { done: number(done), total: number(steps) });
  const leds = Array.from({ length: steps }, (_, i): Led => (i < done ? 'on' : 'off'));
  const path = `learners/${learner.enrolment}`;
  const name = learner.pseudonym;
  return (
    <li data-testid="roster-learner" data-steps={done} data-done={learner.done}>
      <button
        type="button"
        data-testid="learner-open"
        aria-expanded={open}
        className="flex min-h-12 w-full items-center gap-3 py-2 text-left"
        onClick={() => setOpen(!open)}
      >
        <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
        {learner.done && (
          <span className="rounded-full bg-ok-soft px-2 py-0.5 text-xs font-medium text-ok">
            {t('account.lessonDone')}
          </span>
        )}
        {steps > MOST_LEDS ? (
          <span className="text-sm text-ink-soft tabular-nums">{label}</span>
        ) : (
          steps > 0 && <LedRow leds={leds} label={label} className="shrink-0 flex-nowrap" />
        )}
        <svg
          aria-hidden
          viewBox="0 0 24 24"
          className={`h-4 w-4 shrink-0 text-ink-faint ${open ? 'rotate-180' : ''}`}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M6 9.5l6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div className="space-y-3 pb-3" data-testid="learner-actions">
          <div className="flex flex-wrap items-center gap-2">
            {/* A new key stops the old one at once, and removing closes the account: both ask first. */}
            <button
              type="button"
              data-testid="new-learner-key-ask"
              className="btn btn-secondary"
              onClick={() => setAsking('key')}
            >
              {t('account.newKey')}
            </button>
            {others.length > 0 && (
              <select
                data-testid="move-to"
                aria-label={t('account.moveTo')}
                value=""
                className="field min-h-11 w-auto max-w-48"
                onChange={(event) =>
                  event.target.value && void act(`${path}/move`, { to: event.target.value })
                }
              >
                <option value="">{t('account.moveTo')}</option>
                {others.map((other) => (
                  <option key={other.id} value={other.id}>
                    {other.name}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              data-testid="learner-remove"
              className="btn btn-danger"
              onClick={() => setAsking('remove')}
            >
              {t('account.remove')}
            </button>
          </div>
          {asking === 'key' && (
            <button
              type="button"
              data-testid="confirm-new-learner-key"
              className="btn bg-mat px-4 text-chalk"
              onClick={async () => {
                const made = await act<{ key: string }>(`${path}/key`);
                setAsking(null);
                if (made) setKey(made.key);
              }}
            >
              {t('account.confirmNewKeyFor', { name })}
            </button>
          )}
          {asking === 'remove' && (
            <div className="space-y-2">
              <p className="text-sm text-ink-soft">{t('classes.removeAbout')}</p>
              <button
                type="button"
                data-testid="confirm-remove"
                className="btn bg-danger px-4 text-paper"
                onClick={() => void act(`${path}/remove`)}
              >
                {t('account.confirmRemove', { name })}
              </button>
            </div>
          )}
          {key && (
            <ShownOnce
              label={t('account.newKeyFor', { name })}
              value={key}
              testId="new-learner-key"
              note={t('account.newKeyNote')}
            />
          )}
        </div>
      )}
    </li>
  );
}

/** One line on how the class is getting on, and where to help. */
function ClassNote({ board }: { board: Board }) {
  const { t, number } = useT();
  const { learners } = board;
  const stuck = stuckAt(learners, board.now);
  const waiting = learners.filter((l) => !l.done && l.steps === 0).length;
  const line = stuck
    ? t('classes.stuck', { count: number(stuck.count), step: number(stuck.step) })
    : learners.every((l) => l.done)
      ? t('classes.allDone')
      : waiting > 0
        ? t('classes.notStarted', { count: number(waiting) })
        : t('classes.flowing');
  return (
    <p
      role="status"
      data-testid="class-note"
      data-stuck={stuck !== null}
      className={`rounded-[var(--radius-control)] px-3 py-2.5 ${
        stuck ? 'bg-amber-soft font-medium text-amber-deep' : 'bg-sunk text-ink-soft'
      }`}
    >
      {line}
    </p>
  );
}

/** Ends the class, after saying what that does. */
function EndClass({ onEnd }: { onEnd: () => void }) {
  const { t } = useT();
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button
        type="button"
        data-testid="class-end"
        className="btn btn-quiet -ml-2.5 min-h-11 text-sm"
        onClick={() => setAsking(true)}
      >
        {t('account.archive')}
      </button>
    );
  }
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <p className="text-sm">{t('classes.endAbout')}</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="class-end-confirm"
          className="btn bg-danger px-4 text-paper"
          onClick={onEnd}
        >
          {t('account.confirmArchive')}
        </button>
        <button type="button" className="btn btn-quiet" onClick={() => setAsking(false)}>
          {t('owner.confirm.no')}
        </button>
      </div>
    </div>
  );
}
