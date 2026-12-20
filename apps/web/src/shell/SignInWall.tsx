import { Link, useLocation } from 'react-router';
import { primary, secondary } from '../account/ui';
import { useT } from '../i18n';

/**
 * What every page of the lab shows to someone not signed in (D-146): the lab
 * is used with an account, so the owner knows who uses it. Each button opens
 * the account page at its step, and sign-in brings the person back here.
 */
export function SignInWall() {
  const { t } = useT();
  const { pathname, search } = useLocation();
  const next = encodeURIComponent(pathname + search);
  const to = (start: string) => `/account?start=${start}&next=${next}`;
  return (
    <main className="grid flex-1 place-items-center px-4 py-10" data-testid="sign-in-wall">
      <div className="w-full max-w-md space-y-5 rounded-xl border border-line bg-surface p-6 text-center">
        <h1 className="text-2xl font-bold">{t('gate.title')}</h1>
        <p className="text-ink-soft">{t('gate.text')}</p>
        <div className="grid gap-3">
          <Link to={to('sign-in')} className={primary} data-testid="wall-sign-in">
            {t('account.entry.signIn')}
          </Link>
          <Link to={to('new')} className={secondary} data-testid="wall-new">
            {t('account.entry.new')}
          </Link>
          <Link to={to('class')} className={secondary} data-testid="wall-class">
            {t('account.entry.class')}
          </Link>
        </div>
        <p className="text-sm text-ink-soft">{t('gate.freeNote')}</p>
      </div>
    </main>
  );
}
