import { Button } from '@cloudflare/kumo';
import { ArrowSquareOut, Moon, SignOut, Sun, Translate } from '@phosphor-icons/react';
import { useAccount } from './client';
import { useLocale, useT } from './i18n';
import OwnerPage from './OwnerPage';
import { THEME_ORDER, useTheme } from './theme';

/** Cloudflare Access's own address for signing out (D-175). */
const SIGN_OUT = '/cdn-cgi/access/logout';

/** The office's frame: a bar with who is here, the lab, language, colours and the way out. */
export function App() {
  const { t, locale } = useT();
  const setLocale = useLocale((s) => s.setLocale);
  const choice = useTheme((s) => s.choice);
  const setChoice = useTheme((s) => s.setChoice);
  const me = useAccount((s) => s.me);
  const next = THEME_ORDER[(THEME_ORDER.indexOf(choice) + 1) % THEME_ORDER.length]!;
  return (
    <div className="min-h-screen">
      <header className="border-b border-kumo-line">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <span className="font-semibold max-sm:hidden">{t('app.name')}</span>
          <span className="text-kumo-subtle max-sm:hidden">·</span>
          <span className="whitespace-nowrap text-kumo-subtle">{t('owner.title')}</span>
          <div className="ml-auto flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              icon={Translate}
              onClick={() => setLocale(locale === 'bn' ? 'en' : 'bn')}
            >
              {locale === 'bn' ? 'English' : 'বাংলা'}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              shape="square"
              icon={choice === 'dark' ? Sun : Moon}
              aria-label={t('nav.theme', { mode: t(`theme.${choice}`) })}
              onClick={() => setChoice(next)}
            />
            {me && (
              <a
                href={me.lab}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-sm whitespace-nowrap text-kumo-link"
              >
                <span className="max-sm:sr-only">{t('admin.backToLab')}</span>
                <ArrowSquareOut size={18} aria-hidden />
              </a>
            )}
            <a
              href={SIGN_OUT}
              data-testid="office-sign-out"
              title={me?.owner.email}
              className="inline-flex items-center gap-1 text-sm whitespace-nowrap text-kumo-link"
            >
              <span className="max-sm:sr-only">{t('account.signOut')}</span>
              <SignOut size={18} aria-hidden />
            </a>
          </div>
        </div>
      </header>
      <OwnerPage />
    </div>
  );
}
