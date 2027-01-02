import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  prehashPassword,
} from '@banglalab/shared/password';
import { normalisePhone } from '@banglalab/shared/phone';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { SCHOOLS_OPEN } from '../api';
import { useT } from '../i18n';
import { useAccount } from './client';
import { LabPass } from './LabPass';
import { nextInAddress, rememberNext } from './next';
import { TodayLesson } from './TodayLesson';
import { Field, Problem, input, primary, secondary, useSubmit } from './ui';

/**
 * The account page for someone signed out (D-096). One question first, "how
 * will you come in?", then one form at a time:
 *
 * - I have an account: an email (adults, teachers) or a sign-in name (learners
 *   with their own account), and a password;
 * - a new account, in two pages (D-150): who they are, then a password. 18 or
 *   older with an email and a mobile number; under 18 with a guardian's email
 *   to approve; or a teacher, for a school;
 * - a class code or a lab pass: a class learner, who has no email.
 *
 * The ways in for teachers and classes show only while schools are open (D-158).
 *
 * Every sign-in asks whether to stay signed in on this device; unticked, the
 * session ends when the browser closes, which is right on a shared computer.
 */
type Step =
  | { name: 'entry' }
  | { name: 'sign-in' }
  | { name: 'forgot' }
  | { name: 'new-adult' }
  | { name: 'new-learner' }
  | { name: 'new-teacher' }
  | { name: 'class' }
  | { name: 'check-email'; email: string }
  | { name: 'ask-guardian'; email: string; username: string };

export function SignedOut() {
  const { t } = useT();
  // Links from the rest of the lab open the page at a step: ?start=sign-in, new or class.
  const [step, setStep] = useState<Step>(() => {
    const start = new URLSearchParams(window.location.search).get('start');
    if (start === 'new') return { name: 'new-adult' };
    if (start === 'sign-in' || (start === 'class' && SCHOOLS_OPEN)) return { name: start };
    return { name: 'entry' };
  });
  const go = (next: Step['name']) => setStep({ name: next } as Step);

  if (step.name === 'entry') {
    return (
      <div className="space-y-4" data-testid="entry">
        <p className="text-ink-soft">{t('account.about')}</p>
        <h2 className="text-xl font-semibold">{t('account.entryTitle')}</h2>
        <div className="space-y-3">
          <Choice
            testId="entry-sign-in"
            icon="key"
            title={t('account.entry.signIn')}
            about={t('account.entry.signInAbout')}
            onClick={() => go('sign-in')}
          />
          <Choice
            testId="entry-new"
            icon="new"
            title={t('account.entry.new')}
            about={t('account.entry.newAbout')}
            onClick={() => go('new-adult')}
          />
          {SCHOOLS_OPEN && (
            <Choice
              testId="entry-class"
              icon="class"
              title={t('account.entry.class')}
              about={t('account.entry.classAbout')}
              onClick={() => go('class')}
            />
          )}
        </div>
        <Link
          to="/account/guardian"
          data-testid="entry-guardian"
          className="btn btn-quiet -ml-2.5 text-sm"
        >
          {t('account.entry.guardian')}
        </Link>
      </div>
    );
  }

  const back = (to: Step['name'] = 'entry') => (
    <button
      type="button"
      data-testid="account-back"
      className="btn btn-quiet -ml-2.5 min-h-9 text-sm"
      onClick={() => go(to)}
    >
      ‹ {t('account.back')}
    </button>
  );

  return (
    <div className="space-y-4">
      {step.name === 'new-learner' || step.name === 'new-teacher' ? back('new-adult') : back()}
      <Sheet>
        {step.name === 'sign-in' && (
          <SignInForm onForgot={() => go('forgot')} onClass={() => go('class')} />
        )}
        {step.name === 'forgot' && <ForgotForm />}
        {step.name === 'new-adult' && (
          <AdultForm onSent={(email) => setStep({ name: 'check-email', email })} onOther={go} />
        )}
        {step.name === 'new-learner' && (
          <LearnerForm
            onSent={(email, username) => setStep({ name: 'ask-guardian', email, username })}
          />
        )}
        {step.name === 'new-teacher' && (
          <TeacherSignUp onSent={(email) => setStep({ name: 'check-email', email })} />
        )}
        {step.name === 'class' && <ClassEntry />}
        {step.name === 'check-email' && (
          <Sent
            title={t('account.checkEmailTitle')}
            text={t('account.checkEmail', { email: step.email })}
            identifier={step.email}
          />
        )}
        {step.name === 'ask-guardian' && (
          <Sent
            title={t('account.askGuardianTitle')}
            text={t('account.askGuardian', { email: step.email, username: step.username })}
            identifier={step.username}
          />
        )}
      </Sheet>
    </div>
  );
}

function Sheet({ children }: { children: ReactNode }) {
  return (
    <section className="rounded-[var(--radius-card)] border border-line bg-surface p-5 shadow-[var(--shadow-raised)]">
      {children}
    </section>
  );
}

/** Drawings for the ways in: a key, a person joining, a class. */
const CHOICE_ICONS = {
  key: 'M14.5 9.5a4 4 0 1 1-1.2-2.9M14.5 9.5L20 15m-3-3l2 2m-4 0l2 2',
  new: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c.8-3.4 3.2-5 6-5s5.2 1.6 6 5M18 8v6M15 11h6',
  class: 'M4 5h16v10H4zM8 19l4-4 4 4M7.5 9h4M7.5 12h7',
} as const;

/** One way in: a whole row to press, with its drawing and a line saying what it is for. */
function Choice({
  title,
  about,
  icon,
  onClick,
  testId,
}: {
  title: string;
  about?: string;
  icon: keyof typeof CHOICE_ICONS;
  onClick: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className="group flex w-full items-center gap-4 rounded-[var(--radius-card)] border border-line bg-surface p-3 text-left shadow-[0_1px_0_rgb(0_0_0/0.04)] transition-colors hover:border-amber sm:p-4"
    >
      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-[var(--radius-control)] bg-sunk text-ink-soft group-hover:bg-amber-soft group-hover:text-amber-deep">
        <svg
          viewBox="0 0 24 24"
          width="26"
          height="26"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d={CHOICE_ICONS[icon]} />
        </svg>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-lg leading-snug font-semibold">{title}</span>
        {about && <span className="block text-sm text-ink-soft">{about}</span>}
      </span>
      <svg
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
        className="shrink-0 text-ink-faint group-hover:text-ink"
      >
        <path d="M9.5 6l6 6-6 6" />
      </svg>
    </button>
  );
}

/** "Keep me signed in on this device", unticked by default. */
function KeepSignedIn({
  checked,
  onChange,
  testId,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  testId: string;
}) {
  const { t } = useT();
  return (
    <label className="flex items-start gap-2 text-sm">
      <input
        type="checkbox"
        data-testid={testId}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-1 h-5 w-5 shrink-0 accent-amber"
      />
      <span>{t('account.keep')}</span>
    </label>
  );
}

function SignInForm({ onForgot, onClass }: { onForgot: () => void; onClass: () => void }) {
  const { t } = useT();
  const refresh = useAccount((s) => s.refresh);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [keep, setKeep] = useState(false);
  const signIn = useSubmit();
  const resend = useSubmit();
  const [resent, setResent] = useState(false);
  const waiting = signIn.error === 'email-not-verified' || signIn.error === 'awaiting-guardian';
  const send = async (event: FormEvent) => {
    event.preventDefault();
    setResent(false);
    if (
      await signIn.submit('/v1/auth/sign-in', async () => ({
        identifier,
        password: await prehashPassword(password, identifier),
        keep,
      }))
    )
      await refresh();
  };
  return (
    <form onSubmit={send} className="space-y-3" data-testid="sign-in-form">
      <h2 className="text-xl font-semibold">{t('account.signInTitle')}</h2>
      <Field label={t('account.identifier')}>
        <input
          data-testid="signin-identifier"
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          required
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          className={input}
        />
      </Field>
      <Field label={t('account.password')}>
        <input
          data-testid="signin-password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          className={input}
        />
      </Field>
      <KeepSignedIn checked={keep} onChange={setKeep} testId="signin-keep" />
      <Problem error={signIn.error} />
      {waiting && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-testid="signin-resend"
            className={secondary}
            disabled={resend.busy}
            onClick={async () => {
              if (await resend.submit('/v1/auth/resend', { identifier })) setResent(true);
            }}
          >
            {t('account.resend')}
          </button>
          {resent && (
            <span role="status" className="text-sm text-accent">
              {t('account.resent')}
            </span>
          )}
          <Problem error={resend.error} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          data-testid="signin-submit"
          disabled={signIn.busy}
          className={primary}
        >
          {t('account.signIn')}
        </button>
        <button
          type="button"
          data-testid="signin-forgot"
          className="btn btn-quiet min-h-9 text-sm"
          onClick={onForgot}
        >
          {t('account.forgot')}
        </button>
        {SCHOOLS_OPEN && (
          <button
            type="button"
            data-testid="signin-class"
            className="btn btn-quiet min-h-9 text-sm"
            onClick={onClass}
          >
            {t('account.entry.class')}
          </button>
        )}
      </div>
    </form>
  );
}

function ForgotForm() {
  const { t } = useT();
  const [identifier, setIdentifier] = useState('');
  const [sent, setSent] = useState(false);
  const ask = useSubmit();
  return (
    <form
      className="space-y-3"
      onSubmit={async (event) => {
        event.preventDefault();
        if (await ask.submit('/v1/auth/forgot-password', { identifier })) setSent(true);
      }}
    >
      <h2 className="text-xl font-semibold">{t('account.forgotTitle')}</h2>
      <p className="text-sm text-ink-soft">
        {t('account.forgotAbout')}
        {SCHOOLS_OPEN && ` ${t('account.forgotInClass')}`}
      </p>
      <Field label={t('account.identifier')}>
        <input
          data-testid="forgot-identifier"
          value={identifier}
          onChange={(e) => {
            setIdentifier(e.target.value);
            setSent(false);
          }}
          required
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          className={input}
        />
      </Field>
      {sent && !ask.error && (
        <div role="status" data-testid="forgot-sent" className="space-y-1">
          <p className="font-medium text-accent">{t('account.linkSent')}</p>
          <p className="text-sm text-ink-soft">{t('account.linkSentHelp')}</p>
        </div>
      )}
      <Problem error={ask.error} />
      <button
        type="submit"
        data-testid="forgot-submit"
        disabled={ask.busy}
        className={sent ? secondary : primary}
      >
        {t(sent ? 'account.sendAgain' : 'account.sendLink')}
      </button>
    </form>
  );
}

/** "Step 1 of 2", with a bar for each page of a sign-up (D-150). */
function SignUpHead({ page, title }: { page: 1 | 2; title: string }) {
  const { t, number } = useT();
  return (
    <div className="space-y-2">
      <p className="text-sm text-ink-soft" data-testid="signup-page" data-page={page}>
        {t('signup.page', { page: number(page), pages: number(2) })}
      </p>
      <div aria-hidden className="flex gap-1.5">
        <span className="h-1.5 flex-1 rounded-full bg-amber" />
        <span className={`h-1.5 flex-1 rounded-full ${page === 2 ? 'bg-amber' : 'bg-line'}`} />
      </div>
      <h2 className="text-xl font-semibold">{title}</h2>
    </div>
  );
}

/** A rule for the password and whether what is typed keeps to it yet. */
function Rule({ kept, children }: { kept: boolean; children: ReactNode }) {
  return (
    <p className={`text-sm ${kept ? 'font-medium text-ok' : 'text-ink-soft'}`}>
      <span aria-hidden>{kept ? '✓' : '○'}</span> {children}
    </p>
  );
}

/** The second page of a sign-up: a password, typed twice. */
function PasswordPage({
  identifier,
  testId,
  busy,
  error,
  onBack,
  onChosen,
}: {
  /** The email or sign-in name, for the browser's password manager to keep it with. */
  identifier: string;
  testId: 'adult' | 'learner';
  busy: boolean;
  error: string | null;
  onBack: () => void;
  onChosen: (password: string) => void;
}) {
  const { t, number } = useT();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [shown, setShown] = useState(false);
  const [tried, setTried] = useState(false);
  const longEnough = password.length >= MIN_PASSWORD_LENGTH;
  const same = password !== '' && password === again;
  const type = shown ? 'text' : 'password';
  return (
    <form
      className="space-y-3"
      data-testid="password-page"
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (longEnough && same) onChosen(password);
      }}
    >
      <SignUpHead page={2} title={t('signup.passwordTitle')} />
      <input type="text" autoComplete="username" value={identifier} readOnly hidden />
      <div className="relative">
        <Field label={t('account.password')}>
          <input
            data-testid={`${testId}-password`}
            type={type}
            autoComplete="new-password"
            minLength={MIN_PASSWORD_LENGTH}
            maxLength={MAX_PASSWORD_LENGTH}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoFocus
            className={`${input} pr-12`}
          />
        </Field>
        <button
          type="button"
          data-testid="show-password"
          aria-label={t('signup.show')}
          title={t('signup.show')}
          aria-pressed={shown}
          onClick={() => setShown(!shown)}
          className="absolute right-0 bottom-0 grid h-11 w-11 place-items-center text-ink-soft hover:text-ink"
        >
          <svg
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
            <circle cx="12" cy="12" r="3" />
            {shown && <path d="M4 4l16 16" />}
          </svg>
        </button>
      </div>
      <Rule kept={longEnough}>
        {t('signup.longEnough', { count: number(MIN_PASSWORD_LENGTH) })}
      </Rule>
      <Field label={t('signup.again')}>
        <input
          data-testid={`${testId}-password-again`}
          type={type}
          autoComplete="new-password"
          value={again}
          onChange={(e) => setAgain(e.target.value)}
          required
          className={input}
        />
      </Field>
      <Rule kept={same}>{t('signup.same')}</Rule>
      {tried && !same && again !== '' && (
        <p role="alert" data-testid="passwords-differ" className="text-sm font-medium text-danger">
          {t('signup.differ')}
        </p>
      )}
      <Problem error={error} />
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" data-testid={`${testId}-submit`} disabled={busy} className={primary}>
          {t('account.create')}
        </button>
        <button
          type="button"
          data-testid="signup-back"
          className="btn btn-quiet min-h-9 text-sm"
          onClick={onBack}
        >
          ‹ {t('signup.back')}
        </button>
      </div>
    </form>
  );
}

/** What becomes of what they are about to type (D-157); beside the form, so that it is not lost. */
function PrivacyLink() {
  const { t } = useT();
  return (
    <p className="text-sm">
      <a
        href="/privacy"
        target="_blank"
        rel="noopener"
        data-testid="signup-privacy"
        className="font-medium text-accent underline"
      >
        {t('signup.privacy')}
      </a>
    </p>
  );
}

/** An adult: who they are, then a password (D-150). */
function AdultForm({
  onSent,
  onOther,
}: {
  onSent: (email: string) => void;
  /** Under 18, or a teacher for a school: other forms. */
  onOther: (step: 'new-learner' | 'new-teacher') => void;
}) {
  const { t } = useT();
  const [page, setPage] = useState<1 | 2>(1);
  const [form, setForm] = useState({ displayName: '', email: '', phone: '' });
  const [wrongPhone, setWrongPhone] = useState(false);
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) =>
    setForm({ ...form, [key]: event.target.value });
  const made = useSubmit();
  if (page === 2) {
    return (
      <PasswordPage
        identifier={form.email}
        testId="adult"
        busy={made.busy}
        error={made.error}
        onBack={() => setPage(1)}
        onChosen={async (password) => {
          const done = await made.submit('/v1/auth/register', async () => ({
            ...form,
            password: await prehashPassword(password, form.email),
            adult: true,
          }));
          if (!done) return;
          // The emailed link brings them back to what they were about to do.
          rememberNext(nextInAddress());
          onSent(form.email);
        }}
      />
    );
  }
  return (
    <form
      className="space-y-3"
      data-testid="adult-form"
      onSubmit={(event) => {
        event.preventDefault();
        const phone = normalisePhone(form.phone);
        setWrongPhone(phone === null);
        if (phone !== null) setPage(2);
      }}
    >
      <SignUpHead page={1} title={t('signup.whoTitle')} />
      <Field label={t('signup.name')}>
        <input
          data-testid="adult-name"
          value={form.displayName}
          onChange={set('displayName')}
          required
          pattern=".*\S.*"
          maxLength={80}
          autoComplete="name"
          className={input}
        />
      </Field>
      <Field label={t('account.email')}>
        <input
          data-testid="adult-email"
          type="email"
          autoComplete="email"
          value={form.email}
          onChange={set('email')}
          required
          className={input}
        />
      </Field>
      <Field label={t('signup.phone')}>
        <input
          data-testid="adult-phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="01XXXXXXXXX"
          value={form.phone}
          onChange={set('phone')}
          required
          maxLength={30}
          className={input}
        />
      </Field>
      {wrongPhone && <Problem error="bad-phone" />}
      <p className="text-sm text-ink-soft">{t('signup.whoAbout')}</p>
      <PrivacyLink />
      <button type="submit" data-testid="adult-next" className={primary}>
        {t('signup.next')}
      </button>
      <div className="space-y-1 border-t border-line pt-3 text-sm">
        <p className="text-ink-soft">{t('signup.adultOnly')}</p>
        <button
          type="button"
          data-testid="new-learner"
          className="btn btn-quiet -ml-2.5 min-h-9 text-sm"
          onClick={() => onOther('new-learner')}
        >
          {t('signup.under18')}
        </button>
        {SCHOOLS_OPEN && (
          <button
            type="button"
            data-testid="new-teacher"
            className="btn btn-quiet min-h-9 text-sm"
            onClick={() => onOther('new-teacher')}
          >
            {t('account.teacherChoice')}
          </button>
        )}
      </div>
    </form>
  );
}

/** A learner under 18: a nickname, a sign-in name and a guardian's email; then a password. */
function LearnerForm({ onSent }: { onSent: (email: string, username: string) => void }) {
  const { t } = useT();
  const [page, setPage] = useState<1 | 2>(1);
  const [form, setForm] = useState({ username: '', pseudonym: '', guardianEmail: '' });
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) =>
    setForm({ ...form, [key]: event.target.value });
  const made = useSubmit();
  // A sign-in name someone else has is put right on the first page, where it was typed.
  const nameTaken = made.error === 'username-taken';
  useEffect(() => {
    if (nameTaken) setPage(1);
  }, [nameTaken]);
  if (page === 2) {
    return (
      <PasswordPage
        identifier={form.username}
        testId="learner"
        busy={made.busy}
        error={made.error}
        onBack={() => setPage(1)}
        onChosen={async (password) => {
          if (
            await made.submit('/v1/auth/register-learner', async () => ({
              ...form,
              password: await prehashPassword(password, form.username),
            }))
          )
            onSent(form.guardianEmail, form.username.toLowerCase());
        }}
      />
    );
  }
  return (
    <form
      className="space-y-3"
      data-testid="learner-form"
      onSubmit={(event) => {
        event.preventDefault();
        setPage(2);
      }}
    >
      <SignUpHead page={1} title={t('signup.whoTitle')} />
      <p className="text-sm text-ink-soft">{t('account.learnerAbout')}</p>
      <Field label={t('account.pseudonym')}>
        <input
          data-testid="learner-pseudonym"
          value={form.pseudonym}
          onChange={set('pseudonym')}
          required
          minLength={2}
          maxLength={24}
          className={input}
        />
      </Field>
      <p className="text-sm text-ink-soft">{t('account.nicknameOwnRule')}</p>
      <Field label={t('account.username')}>
        <input
          data-testid="learner-username"
          value={form.username}
          onChange={set('username')}
          required
          pattern="[A-Za-z0-9][A-Za-z0-9._\-]{2,23}"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          className={`${input} font-mono`}
        />
      </Field>
      {nameTaken && <Problem error="username-taken" />}
      <p className="text-sm text-ink-soft">{t('account.usernameRule')}</p>
      <Field label={t('account.guardianEmail')}>
        <input
          data-testid="learner-guardian"
          type="email"
          value={form.guardianEmail}
          onChange={set('guardianEmail')}
          required
          className={input}
        />
      </Field>
      <PrivacyLink />
      <button type="submit" data-testid="learner-next" className={primary}>
        {t('signup.next')}
      </button>
    </form>
  );
}

/** After signing up: what to do next, and a way to have the email sent again. */
function Sent({ title, text, identifier }: { title: string; text: string; identifier: string }) {
  const { t } = useT();
  const resend = useSubmit();
  const [resent, setResent] = useState(false);
  return (
    <div className="space-y-3" data-testid="check-email" role="status">
      <h2 className="text-xl font-semibold">{title}</h2>
      <p>{text}</p>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={secondary}
          disabled={resend.busy}
          onClick={async () => {
            if (await resend.submit('/v1/auth/resend', { identifier })) setResent(true);
          }}
        >
          {t('account.resend')}
        </button>
        {resent && <span className="text-sm text-accent">{t('account.resent')}</span>}
      </div>
      <Problem error={resend.error} />
    </div>
  );
}

/**
 * A teacher's account, for a school: a new school (which waits for the lab's
 * approval) or one whose admin sent an invitation. The email is confirmed by
 * a link before the first sign-in.
 */
function TeacherSignUp({ onSent }: { onSent: (email: string) => void }) {
  const { t } = useT();
  const [invited, setInvited] = useState(false);
  const [form, setForm] = useState({
    inviteCode: '',
    email: '',
    password: '',
    displayName: '',
    schoolName: '',
    district: '',
  });
  const { busy, error, submit } = useSubmit();
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) =>
    setForm({ ...form, [key]: event.target.value });
  const send = async (event: FormEvent) => {
    event.preventDefault();
    const { email, password, displayName, inviteCode, schoolName, district } = form;
    const done = await submit('/v1/auth/sign-up', async () => {
      const hashed = await prehashPassword(password, email);
      return invited
        ? { email, password: hashed, displayName, inviteCode }
        : { email, password: hashed, displayName, schoolName, district: district || undefined };
    });
    if (done) onSent(email);
  };
  return (
    <form onSubmit={send} className="space-y-3" data-testid="teacher-form">
      <h2 className="text-xl font-semibold">{t('account.teacherSignUp')}</h2>
      <Field label={t('account.displayName')}>
        <input
          data-testid="teacher-name"
          value={form.displayName}
          onChange={set('displayName')}
          required
          maxLength={80}
          className={input}
        />
      </Field>
      <div className="flex flex-wrap gap-2" role="group">
        <button
          type="button"
          className="chip"
          aria-pressed={!invited}
          onClick={() => setInvited(false)}
        >
          {t('account.newSchool')}
        </button>
        <button
          type="button"
          className="chip"
          data-testid="teacher-invited"
          aria-pressed={invited}
          onClick={() => setInvited(true)}
        >
          {t('account.haveInvite')}
        </button>
      </div>
      {invited ? (
        <Field label={t('account.inviteCode')}>
          <input
            data-testid="teacher-invite"
            value={form.inviteCode}
            onChange={set('inviteCode')}
            required
            autoComplete="off"
            spellCheck={false}
            maxLength={40}
            className={`${input} font-mono uppercase tracking-widest`}
          />
        </Field>
      ) : (
        <>
          <Field label={t('account.schoolName')}>
            <input
              data-testid="teacher-school"
              value={form.schoolName}
              onChange={set('schoolName')}
              required
              maxLength={80}
              className={input}
            />
          </Field>
          <Field label={t('account.district')}>
            <input
              value={form.district}
              onChange={set('district')}
              maxLength={60}
              className={input}
            />
          </Field>
        </>
      )}
      <Field label={t('account.email')}>
        <input
          data-testid="teacher-email"
          type="email"
          autoComplete="email"
          value={form.email}
          onChange={set('email')}
          required
          className={input}
        />
      </Field>
      <Field label={t('account.password')}>
        <input
          data-testid="teacher-password"
          type="password"
          autoComplete="new-password"
          minLength={10}
          value={form.password}
          onChange={set('password')}
          required
          className={input}
        />
      </Field>
      <p className="text-sm text-ink-soft">{t('account.passwordRule')}</p>
      <Problem error={error} />
      <button type="submit" data-testid="teacher-submit" disabled={busy} className={primary}>
        {t('account.signUp')}
      </button>
    </form>
  );
}

interface Joined {
  key: string;
  className: string;
  /** What the class is on today, if its teacher has set something. */
  lessonId: string | null;
}

/** A class learner: join with the class's code, or come back with the key on the lab pass. */
function ClassEntry() {
  const { t } = useT();
  const refresh = useAccount((s) => s.refresh);
  const [code, setCode] = useState('');
  const [pseudonym, setPseudonym] = useState('');
  const [key, setKey] = useState('');
  const [keep, setKeep] = useState(false);
  /** Coming back with the key, in place of joining anew. */
  const [back, setBack] = useState(false);
  const [joined, setJoined] = useState<Joined | null>(null);
  const join = useSubmit();
  const signIn = useSubmit();
  if (joined) {
    return (
      <div className="space-y-4" data-testid="joined">
        <div>
          <h2 className="text-2xl font-bold">{t('account.welcome', { name: pseudonym })}</h2>
          <p className="text-ink-soft">{t('account.joined', { name: joined.className })}</p>
        </div>
        {joined.lessonId && <TodayLesson lessonId={joined.lessonId} isNew />}
        <LabPass nickname={pseudonym} className={joined.className} passKey={joined.key} />
        <button
          type="button"
          data-testid="joined-continue"
          onClick={() => void refresh()}
          className={joined.lessonId ? secondary : primary}
        >
          {t('account.continue')}
        </button>
      </div>
    );
  }
  // The name is someone's: perhaps this learner's own, from another day.
  const nameTaken = join.error === 'pseudonym-taken';
  const keyForm = (
    <form
      className="space-y-3"
      data-testid="key-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (await signIn.submit('/v1/auth/key', { key, keep })) await refresh();
      }}
    >
      <Field label={t('account.key')}>
        <input
          data-testid="key-input"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          required
          maxLength={30}
          placeholder="XXXX-XXXX-XXXX"
          autoCapitalize="characters"
          autoComplete="current-password"
          spellCheck={false}
          className={`${input} font-mono tracking-widest`}
        />
      </Field>
      <p className="text-sm text-ink-soft">{t('classes.keyAbout')}</p>
      {back && <KeepSignedIn checked={keep} onChange={setKeep} testId="key-keep" />}
      {/* A class's code is two groups of letters, a key three. */}
      <Problem
        error={
          signIn.error === 'wrong-key' && key.replace(/[^0-9a-z]/gi, '').length <= 8
            ? 'code-not-key'
            : signIn.error
        }
      />
      <button type="submit" data-testid="key-submit" disabled={signIn.busy} className={primary}>
        {t('classes.comeBack')}
      </button>
    </form>
  );
  if (back) {
    return (
      <div className="space-y-4">
        <h2 className="text-xl font-semibold">{t('account.keySignIn')}</h2>
        {keyForm}
        <button
          type="button"
          data-testid="to-join"
          className="btn btn-quiet -ml-2.5 min-h-11 text-sm"
          onClick={() => setBack(false)}
        >
          {t('classes.toJoin')}
        </button>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <form
        className="space-y-3"
        onSubmit={async (event) => {
          event.preventDefault();
          const done = await join.submit<Joined>('/v1/join', { code, pseudonym, keep });
          if (done) setJoined(done);
        }}
      >
        <div>
          <h2 className="text-xl font-semibold">{t('account.joinClass')}</h2>
          <p className="text-sm text-ink-soft">{t('classes.nothingElse')}</p>
        </div>
        <Field label={t('account.classCode')}>
          <input
            data-testid="join-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
            maxLength={20}
            placeholder="XXXX-XXXX"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            className={`${input} font-mono tracking-widest`}
          />
        </Field>
        <Field label={t('account.pseudonym')}>
          <input
            data-testid="join-pseudonym"
            value={pseudonym}
            onChange={(e) => setPseudonym(e.target.value)}
            required
            minLength={2}
            maxLength={24}
            className={input}
          />
        </Field>
        <p className="text-sm text-ink-soft">{t('account.pseudonymRule')}</p>
        <KeepSignedIn checked={keep} onChange={setKeep} testId="join-keep" />
        {!nameTaken && <Problem error={join.error} />}
        {nameTaken && (
          <p role="alert" data-testid="account-problem" className="text-sm font-medium text-danger">
            {t('classes.nameThere', { name: pseudonym.trim() })}
          </p>
        )}
        <button
          type="submit"
          data-testid="join-submit"
          disabled={join.busy}
          className={nameTaken ? secondary : primary}
        >
          {t('account.join')}
        </button>
      </form>
      {nameTaken ? (
        <section className="space-y-3 rounded-[var(--radius-card)] border-2 border-amber p-4">
          <h3 className="font-semibold">{t('classes.isItYou')}</h3>
          {keyForm}
        </section>
      ) : (
        <button
          type="button"
          data-testid="have-key"
          className="btn btn-quiet -ml-2.5 min-h-11 text-sm"
          onClick={() => setBack(true)}
        >
          {t('classes.wasHere')}
        </button>
      )}
    </div>
  );
}
