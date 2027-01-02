import { LESSONS } from '@banglalab/lessons';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useT } from '../i18n';
import { bandButton } from '../shell/PageBand';
import { call, type Me } from './client';

/**
 * The profile (D-149): who is signed in, their plan, and their learning at a
 * glance, above the rest of the account page.
 */

/** A date in the language the lab is shown in. */
function useDate() {
  const { locale } = useT();
  return (iso: string, long = false) =>
    new Date(iso).toLocaleDateString(locale === 'bn' ? 'bn-BD' : 'en-GB', {
      day: 'numeric',
      month: long ? 'long' : 'short',
      year: 'numeric',
    });
}

/** What kind of account this is, in words a student knows. */
function accountKind(me: Me): 'staff' | 'adult' | 'learner' | 'class' {
  if (me.user.account === 'staff') return 'staff';
  if (me.user.account === 'class') return 'class';
  return me.user.kind === 'adult' ? 'adult' : 'learner';
}

/** The band at the top of the account page for someone signed in. */
export function ProfileBand({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const { t } = useT();
  const date = useDate();
  const paid = me.user.plan === 'paid' && me.user.paidUntil;
  const initial = [...me.user.displayName.trim()][0]?.toUpperCase() ?? '?';
  return (
    <div className="band" data-testid="profile-band">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-4 px-4 py-7">
        <span
          aria-hidden
          className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-amber text-2xl font-extrabold text-graphite"
        >
          {initial}
        </span>
        <div className="min-w-0 flex-[1_1_14rem]">
          <h1 className="truncate text-2xl font-extrabold sm:text-3xl" data-testid="signed-in-as">
            {me.user.displayName}
          </h1>
          <p className="truncate text-sm text-chalk/80">
            {[me.user.signInName, t(`profile.kind.${accountKind(me)}`)].filter(Boolean).join(' · ')}
          </p>
        </div>
        {/* A class's learners are children in school: nothing is sold to them. */}
        {me.user.account !== 'class' && (
          <span
            data-testid="profile-plan"
            className={`rounded-full px-3 py-1 text-sm font-semibold ${
              paid ? 'bg-ok-soft text-ok' : 'bg-amber-soft text-amber-deep'
            }`}
          >
            {paid ? t('profile.paidUntil', { date: date(me.user.paidUntil!) }) : t('profile.free')}
          </span>
        )}
        <div className="flex flex-wrap gap-2">
          {me.user.account !== 'class' && (
            <Link
              to="/account/pay"
              data-testid="to-pay"
              className="btn min-h-11 bg-amber px-4 font-semibold text-graphite hover:brightness-95"
            >
              {paid ? t('profile.extend') : t('profile.upgrade')}
            </Link>
          )}
          <button type="button" data-testid="sign-out" onClick={onSignOut} className={bandButton}>
            {t('account.signOut')}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Three figures: lessons finished, circuits kept in the account, and since when. */
export function ProfileStats({ me }: { me: Me }) {
  const { t, number } = useT();
  const date = useDate();
  const [lessonsDone, setLessonsDone] = useState<number | null>(null);
  const [circuits, setCircuits] = useState<number | null>(null);
  useEffect(() => {
    void call<{ lessons: { lessonId: string; done: boolean }[] }>('/v1/me/progress').then(
      (answer) =>
        setLessonsDone(
          answer.ok
            ? answer.value.lessons.filter((l) => l.done && LESSONS.some((x) => x.id === l.lessonId))
                .length
            : 0,
        ),
    );
    void call<{ projects: unknown[] }>('/v1/projects').then((answer) =>
      setCircuits(answer.ok ? answer.value.projects.length : 0),
    );
  }, []);
  const since = me.user.memberSince ? date(me.user.memberSince, true) : '—';
  const figure = (label: string, value: string, testId: string) => (
    <div className="rounded-xl border border-line bg-surface p-4" data-testid={testId}>
      <dt className="text-sm text-ink-soft">{label}</dt>
      <dd className="mt-1 text-2xl font-bold tabular-nums">{value}</dd>
    </div>
  );
  return (
    <dl className="grid gap-3 sm:grid-cols-3" data-testid="profile-stats">
      {figure(
        t('profile.stats.lessons'),
        lessonsDone === null
          ? '…'
          : t('profile.stats.lessonsOf', {
              done: number(lessonsDone),
              total: number(LESSONS.length),
            }),
        'stat-lessons',
      )}
      {figure(
        t('profile.stats.circuits'),
        circuits === null ? '…' : number(circuits),
        'stat-circuits',
      )}
      {figure(t('profile.stats.since'), since, 'stat-since')}
    </dl>
  );
}

/** The plan, and the latest payment's state, with the way to pay. */
export function PlanCard({ me }: { me: Me }) {
  const { t } = useT();
  const date = useDate();
  const [last, setLast] = useState<
    | { trxId: string; status: 'pending' | 'approved' | 'refused'; note: string | null }
    | null
    | undefined
  >(undefined);
  useEffect(() => {
    void call<{
      requests: {
        trxId: string;
        status: 'pending' | 'approved' | 'refused';
        note: string | null;
      }[];
    }>('/v1/payments').then((answer) =>
      setLast(answer.ok ? (answer.value.requests[0] ?? null) : null),
    );
  }, []);
  const paid = me.user.plan === 'paid' && me.user.paidUntil;
  return (
    <section
      className="space-y-2 rounded-xl border border-line bg-surface p-4"
      data-testid="plan-card"
    >
      <h2 className="text-lg font-semibold">{t('profile.plan')}</h2>
      <p className="text-sm">
        {paid ? t('profile.planPaid', { date: date(me.user.paidUntil!) }) : t('profile.planFree')}
      </p>
      {last && (
        <p className="text-sm text-ink-soft">
          {t('profile.lastPayment', { trx: last.trxId, status: t(`pay.status.${last.status}`) })}
          {last.note ? `: ${last.note}` : ''}
        </p>
      )}
      <Link to="/account/pay" className="inline-block font-medium text-accent underline">
        {paid ? t('profile.extend') : t('profile.upgrade')}
      </Link>
    </section>
  );
}
