import { prehashPassword } from '@banglalab/shared/password';
import { LESSONS } from '@banglalab/lessons';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { SCHOOLS_OPEN } from '../api';
import { useT } from '../i18n';
import { LedRow, ledsFor } from '../shell/LedRow';
import { PageBand } from '../shell/PageBand';
import { ResumeLesson } from '../lessons/ResumeLesson';
import { saveWaiting } from './autosave';
import { settleUsage } from './usage';
import { projectStore } from '../storage/projects';
import { useMyProjects } from '../storage/useMyProjects';
import { classwork } from './classwork';
import { call, useAccount, type Me } from './client';
import { PlanCard, ProfileBand, ProfileStats } from './Profile';
import { LabPass } from './LabPass';
import { nextInAddress } from './next';
import { SignedOut } from './SignedOut';
import { AskForClasses, TeacherDashboard } from './Teacher';
import { TodayLesson } from './TodayLesson';
import { Field, Problem, input, primary, secondary, useSubmit } from './ui';

/** One's own password, and signing out on every device. */
function MyAccount({ withClose = true }: { withClose?: boolean }) {
  const { t } = useT();
  const signOut = useAccount((s) => s.signOut);
  const signInName = useAccount((s) => s.me?.user.signInName ?? '');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [changed, setChanged] = useState(false);
  const change = useSubmit();
  const everywhere = useSubmit();
  return (
    <section className="space-y-6" data-testid="my-account">
      <form
        className="space-y-3"
        onSubmit={async (event) => {
          event.preventDefault();
          setChanged(false);
          if (
            await change.submit('/v1/me/password', async () => ({
              current: await prehashPassword(current, signInName),
              next: await prehashPassword(next, signInName),
            }))
          ) {
            setChanged(true);
            setCurrent('');
            setNext('');
          }
        }}
      >
        <h2 className="text-lg font-semibold">{t('account.changePassword')}</h2>
        <Field label={t('account.currentPassword')}>
          <input
            data-testid="current-password"
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            required
            className={input}
          />
        </Field>
        <Field label={t('account.newPassword')}>
          <input
            data-testid="next-password"
            type="password"
            autoComplete="new-password"
            minLength={10}
            value={next}
            onChange={(e) => setNext(e.target.value)}
            required
            className={input}
          />
        </Field>
        <p className="text-sm text-ink-soft">{t('account.passwordRule')}</p>
        <Problem error={change.error} />
        {changed && (
          <p role="status" data-testid="password-changed" className="font-medium text-accent">
            {t('account.passwordChanged')}
          </p>
        )}
        <button
          type="submit"
          data-testid="change-password"
          disabled={change.busy}
          className={primary}
        >
          {t('account.changePassword')}
        </button>
      </form>
      <div className="space-y-2 border-t border-line pt-5">
        <h2 className="text-lg font-semibold">{t('account.signOutEverywhere')}</h2>
        <p className="text-sm text-ink-soft">{t('account.signOutEverywhereAbout')}</p>
        <Problem error={everywhere.error} />
        <button
          type="button"
          data-testid="sign-out-everywhere"
          disabled={everywhere.busy}
          className={secondary}
          onClick={async () => {
            // While the session still works: changes and use not yet sent reach the account.
            await Promise.all([saveWaiting(), settleUsage()]);
            if (await everywhere.submit('/v1/auth/sign-out-everywhere', {})) await signOut();
          }}
        >
          {t('account.signOutEverywhere')}
        </button>
      </div>
      {withClose && <CloseAccount withPassword />}
    </section>
  );
}

/**
 * Closing one's own account, for good. A password, if the account has one,
 * confirms it; a second press says what will happen.
 */
function CloseAccount({ withPassword }: { withPassword: boolean }) {
  const { t } = useT();
  const me = useAccount((s) => s.me)!;
  const refresh = useAccount((s) => s.refresh);
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState('');
  const close = useSubmit();
  const teaching = me.schools.some((s) => s.role === 'teacher');
  return (
    <div className="space-y-3 border-t border-line pt-5" data-testid="close-account">
      <h2 className="text-lg font-semibold">{t('account.close.title')}</h2>
      <p className="text-sm text-ink-soft">{t('account.close.about')}</p>
      {teaching && <p className="text-sm text-ink-soft">{t('account.close.teacherNote')}</p>}
      {!asking ? (
        <button
          type="button"
          data-testid="close-account-ask"
          className="btn btn-danger"
          onClick={() => setAsking(true)}
        >
          {t('account.close.ask')}
        </button>
      ) : (
        <form
          className="space-y-3"
          onSubmit={async (event) => {
            event.preventDefault();
            if (
              await close.submit('/v1/me/close', async () =>
                withPassword
                  ? { password: await prehashPassword(password, me.user.signInName ?? '') }
                  : {},
              )
            ) {
              // On a shared computer nothing of theirs is left behind.
              await projectStore.removeAll().catch(() => undefined);
              await refresh();
            }
          }}
        >
          {withPassword && (
            <Field label={t('account.currentPassword')}>
              <input
                data-testid="close-account-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className={input}
              />
            </Field>
          )}
          <Problem error={close.error} />
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              data-testid="close-account-confirm"
              disabled={close.busy}
              className="btn bg-danger px-4 text-paper"
            >
              {t('account.close.confirm')}
            </button>
            <button type="button" className="btn btn-quiet" onClick={() => setAsking(false)}>
              {t('owner.confirm.no')}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

interface LessonProgressRow {
  lessonId: string;
  steps: number;
  done: boolean;
}

/** A learner's own page: their progress, their classes and what is set there, and their key. */
function LearnerHome() {
  const text = useT();
  const { t, number, locale } = text;
  const me = useAccount((s) => s.me)!;
  const refresh = useAccount((s) => s.refresh);
  const [assigned, setAssigned] = useState<
    { id: string; lessonId: string; dueAt: string | null; className: string }[]
  >([]);
  const [progress, setProgress] = useState<LessonProgressRow[] | null>(null);
  const [code, setCode] = useState('');
  const [nickname, setNickname] = useState(me.user.displayName);
  const [joinedClass, setJoinedClass] = useState<string | null>(null);
  const [confirmKey, setConfirmKey] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);
  const join = useSubmit();
  const localProjects = useMyProjects();
  useEffect(() => {
    void call<{ assignments: typeof assigned }>('/v1/assignments').then((answer) => {
      if (answer.ok) setAssigned(answer.value.assignments);
    });
    void call<{ lessons: LessonProgressRow[] }>('/v1/me/progress').then((answer) => {
      setProgress(answer.ok ? answer.value.lessons : []);
    });
  }, [me.classes.length]);
  const title = (lessonId: string) =>
    LESSONS.find((l) => l.id === lessonId)?.title[locale] ?? lessonId;
  // Circuits mended for a class are on its board, not among the lessons here.
  const lessons = progress?.filter((row) => LESSONS.some((l) => l.id === row.lessonId)) ?? null;
  // The newest set in each class is today's; the rest are listed further down.
  const today = assigned.filter(
    (item, i) => assigned.findIndex((other) => other.className === item.className) === i,
  );
  const before = assigned.filter((item) => !today.includes(item));
  const done = (lessonId: string) => progress?.find((row) => row.lessonId === lessonId);

  return (
    <div className="space-y-6" data-testid="learner-home">
      {progress !== null &&
        today.map((item) => (
          <TodayLesson
            key={item.id}
            lessonId={item.lessonId}
            className={item.className}
            steps={done(item.lessonId)?.steps}
            done={done(item.lessonId)?.done}
          />
        ))}
      <ProfileStats me={me} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-semibold">{t('profile.learning')}</h2>
            <div className="flex flex-wrap gap-2">
              <Link to="/lessons" className={primary}>
                {t('account.goLessons')}
              </Link>
              <Link to="/" className={secondary}>
                {t('account.goProjects')}
              </Link>
            </div>
          </div>
          <ResumeLesson projects={localProjects.data ?? []} />
          <section className="space-y-2" data-testid="my-progress">
            <h2 className="text-lg font-semibold">{t('account.myProgress')}</h2>
            {lessons === null ? (
              <p className="text-sm text-ink-soft">{t('account.loading')}</p>
            ) : lessons.length === 0 ? (
              <p className="text-sm text-ink-soft">{t('account.noProgress')}</p>
            ) : (
              <ul className="space-y-2">
                {lessons.map((row) => {
                  const total = LESSONS.find((l) => l.id === row.lessonId)?.steps.length ?? 0;
                  const shown = row.done ? total : Math.min(row.steps, total);
                  return (
                    <li
                      key={row.lessonId}
                      data-testid="progress-lesson"
                      data-lesson={row.lessonId}
                      data-done={row.done}
                      className="rounded-[var(--radius-card)] border border-line bg-surface p-4"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="flex-1 font-semibold">{title(row.lessonId)}</span>
                        {row.done ? (
                          <span className="rounded-full bg-mat-soft px-2 py-0.5 text-xs font-medium text-accent">
                            {t('account.lessonDone')}
                          </span>
                        ) : (
                          <span className="text-sm text-ink-soft">
                            {t('account.stepsDone', { done: number(shown), total: number(total) })}
                          </span>
                        )}
                        <Link
                          to={`/lessons#${row.lessonId}`}
                          className="font-medium text-accent underline"
                        >
                          {t('account.openLesson')}
                        </Link>
                      </div>
                      {total > 0 && (
                        <LedRow
                          className="mt-2"
                          leds={ledsFor(shown, total)}
                          label={t('account.stepsDone', {
                            done: number(shown),
                            total: number(total),
                          })}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          {me.classes.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-lg font-semibold">{t('account.yourClasses')}</h2>
              <ul className="space-y-2">
                {me.classes.map((item) => (
                  <li
                    key={item.classId}
                    className="rounded-[var(--radius-card)] border border-line bg-surface p-4"
                  >
                    <span className="font-semibold">{item.className}</span> ·{' '}
                    {t('account.grade', { grade: number(item.grade) })}
                    <p className="text-sm text-ink-soft">
                      {t('account.youAre', { name: item.pseudonym })}
                    </p>
                  </li>
                ))}
              </ul>
              {before.length > 0 && (
                <>
                  <h2 className="pt-4 text-lg font-semibold">{t('classes.earlier')}</h2>
                  <ul className="space-y-2" data-testid="assigned-lessons">
                    {before.map((item) => {
                      const work = classwork(item.lessonId, text);
                      return (
                        <li
                          key={item.id}
                          className="flex flex-wrap items-center gap-2 rounded-[var(--radius-card)] border border-line bg-surface p-4"
                        >
                          <span className="flex-1 font-semibold">{work.title}</span>
                          {done(item.lessonId)?.done && (
                            <span className="rounded-full bg-ok-soft px-2 py-0.5 text-xs font-medium text-ok">
                              {t('account.lessonDone')}
                            </span>
                          )}
                          <Link to={work.to} className="font-medium text-accent underline">
                            {t('account.openLesson')}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </section>
          )}
          {/* Adults on their own have no classes to join: classes are for learners. */}
          {SCHOOLS_OPEN && me.user.kind === 'learner' && (
            <form
              data-testid="learner-join-class"
              className="space-y-3 rounded-[var(--radius-card)] border border-line bg-paper p-4"
              onSubmit={async (event) => {
                event.preventDefault();
                const done = await join.submit<{ className: string }>('/v1/join', {
                  code,
                  pseudonym: nickname,
                });
                if (done) {
                  setJoinedClass(done.className);
                  setCode('');
                  await refresh();
                }
              }}
            >
              <h2 className="text-lg font-semibold">{t('account.joinAClass')}</h2>
              <p className="text-sm text-ink-soft">{t('account.joinAClassAbout')}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('account.classCode')}>
                  <input
                    data-testid="learner-class-code"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    required
                    autoCapitalize="characters"
                    className={`${input} font-mono tracking-widest`}
                  />
                </Field>
                <Field label={t('account.pseudonym')}>
                  <input
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    required
                    minLength={2}
                    maxLength={24}
                    className={input}
                  />
                </Field>
              </div>
              <Problem error={join.error} />
              {joinedClass && (
                <p role="status" className="text-sm font-medium text-accent">
                  {t('account.joinedClass', { name: joinedClass })}
                </p>
              )}
              <button
                type="submit"
                data-testid="learner-class-submit"
                disabled={join.busy}
                className={secondary}
              >
                {t('account.join')}
              </button>
            </form>
          )}
        </div>
        <aside className="space-y-4">
          {me.user.account !== 'class' && <PlanCard me={me} />}
          {SCHOOLS_OPEN && me.user.kind === 'adult' && <AskForClasses />}
          <SecuritySection me={me} />
          {me.user.username && (
            <section className="space-y-1" data-testid="own-sign-in">
              <p className="font-medium">{t('account.signInName', { name: me.user.username })}</p>
              <p className="text-sm text-ink-soft">{t('account.ownForgot')}</p>
            </section>
          )}
          {/* A key is how a class learner signs in; others have a password. */}
          {me.user.account === 'class' && (
            <section className="space-y-2">
              <h2 className="text-lg font-semibold">{t('account.yourKeyTitle')}</h2>
              <p className="text-sm text-ink-soft">{t('account.newOwnKeyAbout')}</p>
              {newKey && (
                <div data-testid="own-new-key">
                  <LabPass
                    nickname={me.user.displayName}
                    className={me.classes[0]?.className}
                    passKey={newKey}
                  />
                </div>
              )}
              {confirmKey ? (
                <button
                  type="button"
                  data-testid="confirm-new-key"
                  className="btn min-h-9 bg-danger px-3 text-sm text-paper"
                  onClick={async () => {
                    const answer = await call<{ key: string }>('/v1/me/key', {});
                    setConfirmKey(false);
                    if (answer.ok) setNewKey(answer.value.key);
                  }}
                >
                  {t('account.confirmNewKey')}
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="new-own-key"
                  className={secondary}
                  onClick={() => setConfirmKey(true)}
                >
                  {t('account.makeNewKey')}
                </button>
              )}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

/**
 * Password, signing out everywhere and closing the account (D-149): each
 * folded until it is wanted, closing apart and in red.
 */
function SecuritySection({ me }: { me: Me }) {
  const { t } = useT();
  const hasPassword =
    (me.user.account === 'individual' && me.user.kind === 'adult') || Boolean(me.user.username);
  return (
    <section
      className="space-y-2 rounded-xl border border-line bg-surface p-4"
      data-testid="security-card"
    >
      <h2 className="text-lg font-semibold">{t('profile.security')}</h2>
      {hasPassword && (
        <details
          className="group rounded-lg border border-line p-3"
          data-testid="security-password"
        >
          <summary className="cursor-pointer font-medium">
            {t('profile.passwordAndDevices')}
          </summary>
          <div className="pt-3">
            <MyAccount withClose={false} />
          </div>
        </details>
      )}
      <details className="rounded-lg border border-danger/40 p-3" data-testid="security-close">
        <summary className="cursor-pointer font-medium text-danger">
          {t('account.close.title')}
        </summary>
        <div className="pt-3">
          <CloseAccount withPassword={hasPassword} />
        </div>
      </details>
    </section>
  );
}

/**
 * Accounts: a teacher signs in and manages classes; a learner joins a class
 * with its code and a nickname; anyone may open an account of their own
 * (D-096). The lab works without signing in.
 */
/**
 * Where to go once signed in: the page the sign-in wall or the lab office sent
 * the person from (?next=/lab/…), on this site only.
 */
function useGoBackOnceSignedIn(signedIn: boolean) {
  useEffect(() => {
    if (!signedIn) return;
    const next = nextInAddress();
    if (next) window.location.replace(next);
  }, [signedIn]);
}

export function AccountPage() {
  const { t } = useT();
  const { me, refresh, signOut } = useAccount();
  useEffect(() => void refresh(), [refresh]);
  useGoBackOnceSignedIn(Boolean(me));
  return (
    <main className="flex-1" data-testid="account-page">
      {me ? (
        <ProfileBand me={me} onSignOut={() => void signOut()} />
      ) : (
        <PageBand title={t('account.title')} />
      )}
      <div className={`mx-auto w-full space-y-6 px-4 py-6 ${me ? 'max-w-5xl' : 'max-w-3xl'}`}>
        {me === undefined ? (
          <p className="text-ink-soft">{t('account.loading')}</p>
        ) : me === null ? (
          <SignedOut />
        ) : me.user.account === 'staff' ? (
          // With schools closed (D-158) a teacher has only the account itself.
          SCHOOLS_OPEN ? (
            <TeacherDashboard account={<MyAccount />} />
          ) : (
            <div className="max-w-3xl">
              <MyAccount />
            </div>
          )
        ) : (
          <LearnerHome />
        )}
      </div>
    </main>
  );
}
