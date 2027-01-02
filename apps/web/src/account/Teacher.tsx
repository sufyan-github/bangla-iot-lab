import { useEffect, useState, type ReactNode } from 'react';
import { useT } from '../i18n';
import { ClassBoard } from './ClassBoard';
import { call, useAccount, type ClassSummary } from './client';
import { Field, Problem, ShownOnce, input, primary, secondary, useSubmit } from './ui';

interface SchoolTeacher {
  userId: string;
  displayName: string;
  admin: boolean;
}
interface OpenInvite {
  id: string;
  expiresAt: string;
}

/** For a school's admin: its teachers, and codes that invite more. */
function SchoolTeachers({ schoolId, schoolName }: { schoolId: string; schoolName: string }) {
  const { t } = useT();
  const refresh = useAccount((s) => s.refresh);
  // Which teacher's action is waiting for a second press, and which action.
  const [confirming, setConfirming] = useState<{ id: string; what: 'remove' | 'admin' } | null>(
    null,
  );
  const [list, setList] = useState<{ teachers: SchoolTeacher[]; invites: OpenInvite[] } | null>(
    null,
  );
  const [shown, setShown] = useState<string | null>(null);
  const [resetLink, setResetLink] = useState<{ id: string; link: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const me = useAccount((s) => s.me);
  const { busy, error, submit } = useSubmit();
  const act = async <T,>(path: string) => {
    const answer = await call<T>(path, {});
    setActionError(answer.ok ? null : answer.error);
    return answer;
  };
  const load = async () => {
    const answer = await call<{ teachers: SchoolTeacher[]; invites: OpenInvite[] }>(
      `/v1/schools/${schoolId}/teachers`,
    );
    if (answer.ok) setList(answer.value);
  };
  // Loads again only when the school changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => void load(), [schoolId]);

  return (
    <section data-testid="school-teachers" className="space-y-3">
      <div>
        <h2 className="text-lg font-semibold">{t('account.teachers')}</h2>
        <p className="text-sm text-ink-soft">{schoolName}</p>
      </div>
      {list && (
        <ul className="divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface">
          {list.teachers.map((teacher) => (
            <li
              key={teacher.userId}
              data-testid="school-teacher"
              className="flex flex-wrap items-center gap-2 px-4 py-2.5"
            >
              <span className="flex-1">{teacher.displayName}</span>
              {teacher.userId !== me?.user.id && (
                <button
                  type="button"
                  data-testid="teacher-reset-link"
                  className="btn btn-quiet min-h-9 text-sm"
                  onClick={async () => {
                    const answer = await act<{ link: string }>(
                      `/v1/schools/${schoolId}/teachers/${teacher.userId}/reset-link`,
                    );
                    if (answer.ok) setResetLink({ id: teacher.userId, link: answer.value.link });
                  }}
                >
                  {t('account.resetLink')}
                </button>
              )}
              {teacher.admin ? (
                <span className="rounded-full bg-mat-soft px-2 py-0.5 text-xs font-medium text-accent">
                  {t('account.admin')}
                </span>
              ) : confirming?.id === teacher.userId ? (
                <button
                  type="button"
                  data-testid={`confirm-${confirming.what === 'admin' ? 'make-admin' : 'remove-teacher'}`}
                  className={`btn min-h-9 px-3 text-sm ${
                    // Light text on the dark green; dark text on red, which is light in dark mode.
                    confirming.what === 'admin' ? 'bg-mat text-chalk' : 'bg-danger text-paper'
                  }`}
                  onClick={async () => {
                    const action = confirming.what === 'admin' ? 'make-admin' : 'remove';
                    await act(`/v1/schools/${schoolId}/teachers/${teacher.userId}/${action}`);
                    setConfirming(null);
                    // Handing on the role ends this page's admin view.
                    if (action === 'make-admin') await refresh();
                    else await load();
                  }}
                >
                  {t(
                    confirming.what === 'admin'
                      ? 'account.confirmMakeAdmin'
                      : 'account.confirmRemoveTeacher',
                    { name: teacher.displayName },
                  )}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    data-testid="make-admin"
                    className="btn btn-quiet min-h-9 text-sm"
                    onClick={() => setConfirming({ id: teacher.userId, what: 'admin' })}
                  >
                    {t('account.makeAdmin')}
                  </button>
                  <button
                    type="button"
                    data-testid="remove-teacher"
                    className="btn btn-danger min-h-9 text-sm"
                    onClick={() => setConfirming({ id: teacher.userId, what: 'remove' })}
                  >
                    {t('account.remove')}
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {resetLink && (
        <LinkToHandOn
          link={resetLink.link}
          about={t('account.resetLinkAbout', {
            name: list?.teachers.find((x) => x.userId === resetLink.id)?.displayName ?? '',
          })}
        />
      )}
      <Problem error={actionError} />
      {shown && (
        <ShownOnce
          label={t('account.inviteShown')}
          value={shown}
          testId="invite-code-shown"
          note={t('account.inviteNote')}
        />
      )}
      {list && list.invites.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-ink-soft">{t('account.openInvites')}</h3>
          <ul className="mt-1 space-y-1">
            {list.invites.map((invite) => (
              <li
                key={invite.id}
                data-testid="open-invite"
                className="flex items-center gap-2 text-sm"
              >
                <span className="flex-1">
                  {t('account.inviteUntil', {
                    date: new Date(invite.expiresAt).toLocaleDateString(),
                  })}
                </span>
                <button
                  type="button"
                  data-testid="invite-withdraw"
                  className="btn btn-quiet min-h-9 text-sm"
                  onClick={async () => {
                    await act(`/v1/schools/${schoolId}/invites/${invite.id}/withdraw`);
                    setShown(null);
                    await load();
                  }}
                >
                  {t('account.withdraw')}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Problem error={error} />
      <button
        type="button"
        data-testid="invite-teacher"
        disabled={busy}
        className={secondary}
        onClick={async () => {
          const made = await submit<{ code: string }>(`/v1/schools/${schoolId}/invites`, {});
          if (made) {
            setShown(made.code);
            await load();
          }
        }}
      >
        {t('account.inviteTeacher')}
      </button>
    </section>
  );
}

/** A teacher already signed in joins another school with its admin's code. */
function JoinSchool() {
  const { t } = useT();
  const refresh = useAccount((s) => s.refresh);
  const [code, setCode] = useState('');
  const { busy, error, submit } = useSubmit();
  return (
    <form
      data-testid="join-school"
      className="space-y-2"
      onSubmit={async (event) => {
        event.preventDefault();
        if (await submit('/v1/invites/accept', { code })) {
          setCode('');
          await refresh();
        }
      }}
    >
      <h2 className="text-lg font-semibold">{t('account.joinSchool')}</h2>
      <p className="text-sm text-ink-soft">{t('account.joinSchoolAbout')}</p>
      <div className="flex flex-wrap gap-2">
        <input
          data-testid="join-school-code"
          aria-label={t('account.inviteCode')}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          required
          autoComplete="off"
          spellCheck={false}
          maxLength={40}
          className={`${input} max-w-72 flex-1 font-mono uppercase tracking-widest`}
        />
        <button
          type="submit"
          data-testid="join-school-submit"
          disabled={busy}
          className={secondary}
        >
          {t('account.join')}
        </button>
      </div>
      <Problem error={error} />
    </form>
  );
}
/** A link for someone to hand on by hand, with a way to copy it. */
function LinkToHandOn({ link, about }: { link: string; about: string }) {
  const { t } = useT();
  const [copied, setCopied] = useState(false);
  return (
    <div
      className="space-y-2 rounded-[var(--radius-control)] border border-line bg-paper p-3"
      data-testid="reset-link-shown"
    >
      <p className="text-sm">{about}</p>
      <p className="font-mono text-sm break-all" data-testid="reset-link-value">
        {link}
      </p>
      <button
        type="button"
        className="btn btn-secondary min-h-9 text-sm"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(link);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {
            // The link stays on screen to copy by hand.
          }
        }}
      >
        {copied ? t('account.copied') : t('account.copy')}
      </button>
    </div>
  );
}

const GRADES = [6, 7, 8, 9, 10, 11, 12];

/** Makes a class. Its teacher says first that the school's permission is there. */
function NewClass({ onMade }: { onMade: (id: string) => Promise<void> }) {
  const { t, number } = useT();
  const teaching = useAccount((s) => s.me)!.schools.filter(
    (s) => s.role === 'teacher' && s.schoolStatus === 'active',
  );
  const [schoolChoice, setSchoolChoice] = useState<string | null>(null);
  const school = teaching.find((s) => s.schoolId === schoolChoice) ?? teaching[0];
  const [form, setForm] = useState({ name: '', grade: 8, consent: false });
  const { busy, error, submit } = useSubmit();
  if (!school) return null;
  return (
    <form
      className="max-w-3xl space-y-3 rounded-[var(--radius-card)] border border-line bg-surface p-4"
      data-testid="new-class"
      onSubmit={async (event) => {
        event.preventDefault();
        const made = await submit<{ id: string }>('/v1/classes', {
          schoolId: school.schoolId,
          name: form.name,
          grade: form.grade,
          schoolConsent: form.consent,
        });
        if (made) await onMade(made.id);
      }}
    >
      <h2 className="text-lg font-semibold">{t('account.newClass')}</h2>
      {teaching.length > 1 && (
        <Field label={t('account.classSchool')}>
          <select
            data-testid="class-school"
            value={school.schoolId}
            onChange={(e) => setSchoolChoice(e.target.value)}
            className={input}
          >
            {teaching.map((s) => (
              <option key={s.schoolId} value={s.schoolId}>
                {s.schoolName}
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem]">
        <Field label={t('account.className')}>
          <input
            data-testid="class-name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            required
            pattern=".*\S.*"
            maxLength={60}
            className={input}
          />
        </Field>
        <Field label={t('account.gradeLabel')}>
          <select
            data-testid="class-grade"
            value={form.grade}
            onChange={(e) => setForm({ ...form, grade: Number(e.target.value) })}
            className={input}
          >
            {GRADES.map((grade) => (
              <option key={grade} value={grade}>
                {t('account.grade', { grade: number(grade) })}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          data-testid="class-consent"
          checked={form.consent}
          onChange={(e) => setForm({ ...form, consent: e.target.checked })}
          className="mt-1 h-5 w-5 shrink-0 accent-amber"
        />
        {t('account.consent')}
      </label>
      <Problem error={error} />
      <button
        type="submit"
        data-testid="class-submit"
        disabled={busy || !form.consent}
        className={primary}
      >
        {t('account.makeClass')}
      </button>
    </form>
  );
}

/** The teacher's classes (D-172): one open at a time, the newest first, and the way to make one. */
function Classes() {
  const { t } = useT();
  const active = useAccount((s) => s.me)!.schools.some(
    (s) => s.role === 'teacher' && s.schoolStatus === 'active',
  );
  const [classes, setClasses] = useState<ClassSummary[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const load = async () => {
    const answer = await call<{ classes: ClassSummary[] }>('/v1/classes');
    setFailed(answer.ok ? null : answer.error);
    if (answer.ok) setClasses(answer.value.classes);
  };
  useEffect(() => void load(), []);
  if (failed && !classes) return <Problem error={failed} />;
  if (!classes) return <p className="text-sm text-ink-soft">{t('account.loading')}</p>;
  const open = classes.find((c) => c.id === chosen) ?? classes[0];
  const form = (
    <NewClass
      onMade={async (id) => {
        await load();
        setChosen(id);
        setMaking(false);
      }}
    />
  );
  if (!open) return active ? form : null;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {classes.length > 1 &&
          classes.map((c) => (
            <button
              key={c.id}
              type="button"
              data-testid="class-item"
              aria-pressed={!making && c.id === open.id}
              className="chip min-h-11"
              onClick={() => {
                setChosen(c.id);
                setMaking(false);
              }}
            >
              {c.name}
            </button>
          ))}
        <button
          type="button"
          data-testid="class-add"
          aria-expanded={making}
          className="btn btn-quiet min-h-11"
          onClick={() => setMaking(!making)}
        >
          + {t('account.newClass')}
        </button>
      </div>
      {making ? (
        form
      ) : (
        <ClassBoard
          key={open.id}
          room={open}
          others={classes.filter((c) => c.id !== open.id && c.schoolId === open.schoolId)}
          onChanged={load}
        />
      )}
    </div>
  );
}

/** A teacher's page: their classes, their school's teachers, and their own account. */
export function TeacherDashboard({ account }: { account: ReactNode }) {
  const { t } = useT();
  const me = useAccount((s) => s.me)!;
  const running = me.schools.filter((s) => s.role === 'school_admin');
  const [tab, setTab] = useState<'classes' | 'school' | 'account'>('classes');
  const waiting = me.schools.filter(
    (s, i, all) =>
      s.schoolStatus !== 'active' && all.findIndex((o) => o.schoolId === s.schoolId) === i,
  );
  return (
    <div className="space-y-6">
      {waiting.map((s) => (
        <p
          key={s.schoolId}
          role="status"
          data-testid="school-waiting"
          data-status={s.schoolStatus}
          className="rounded-[var(--radius-card)] border-2 border-amber bg-amber-soft px-4 py-3"
        >
          {t(s.schoolStatus === 'pending' ? 'account.schoolPending' : 'account.schoolSuspended', {
            name: s.schoolName,
          })}
        </p>
      ))}
      <div className="flex gap-1 overflow-x-auto border-b border-line" role="tablist">
        {(['classes', 'school', 'account'] as const).map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            data-testid={`teacher-tab-${name}`}
            aria-selected={tab === name}
            onClick={() => setTab(name)}
            className={`-mb-px min-h-11 shrink-0 border-b-[3px] px-4 font-semibold ${
              tab === name
                ? 'border-amber text-ink'
                : 'border-transparent text-ink-soft hover:text-ink'
            }`}
          >
            {t(`account.tab.${name}`)}
          </button>
        ))}
      </div>
      {tab === 'account' && <div className="max-w-3xl">{account}</div>}
      {tab === 'school' && (
        <div className="max-w-3xl space-y-6">
          {running
            .filter((s) => s.schoolStatus === 'active')
            .map((s) => (
              <SchoolTeachers key={s.schoolId} schoolId={s.schoolId} schoolName={s.schoolName} />
            ))}
          <JoinSchool />
        </div>
      )}
      {tab === 'classes' && <Classes />}
    </div>
  );
}

/** An adult with an account of their own asks for classes: the lab approves their school first. */
export function AskForClasses() {
  const { t } = useT();
  const refresh = useAccount((s) => s.refresh);
  const [form, setForm] = useState({ schoolName: '', district: '' });
  const { busy, error, submit } = useSubmit();
  return (
    <details className="rounded-xl border border-line bg-surface p-4" data-testid="ask-classes">
      <summary className="cursor-pointer text-lg font-semibold">{t('classes.ask')}</summary>
      <form
        className="space-y-3 pt-3"
        onSubmit={async (event) => {
          event.preventDefault();
          if (
            await submit('/v1/schools', {
              schoolName: form.schoolName,
              ...(form.district ? { district: form.district } : {}),
            })
          )
            await refresh();
        }}
      >
        <p className="text-sm text-ink-soft">{t('classes.askAbout')}</p>
        <Field label={t('account.schoolName')}>
          <input
            data-testid="ask-school"
            value={form.schoolName}
            onChange={(e) => setForm({ ...form, schoolName: e.target.value })}
            required
            pattern=".*\S.*"
            maxLength={80}
            className={input}
          />
        </Field>
        <Field label={t('account.district')}>
          <input
            value={form.district}
            onChange={(e) => setForm({ ...form, district: e.target.value })}
            maxLength={60}
            className={input}
          />
        </Field>
        <Problem error={error} />
        <button type="submit" data-testid="ask-submit" disabled={busy} className={secondary}>
          {t('classes.askSend')}
        </button>
      </form>
    </details>
  );
}
