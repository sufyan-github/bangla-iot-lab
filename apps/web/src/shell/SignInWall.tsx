import { Link, useLocation } from 'react-router';
import { primary, secondary } from '../account/ui';
import { useT } from '../i18n';

/**
 * What a page of someone's own work shows to a visitor who opens its address
 * (D-146, D-150). Each button opens the account page at its step, and signing
 * in brings the person back here. In the rest of the lab the same is asked in
 * a box over the page (AccountPrompt), when they start to make something.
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
