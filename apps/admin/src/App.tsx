import { Button } from '@cloudflare/kumo';
import { ArrowSquareOut, Moon, Sun, Translate } from '@phosphor-icons/react';
import { useLocale, useT } from './i18n';
import OwnerPage from './OwnerPage';
import { THEME_ORDER, useTheme } from './theme';

/** The office's frame: a bar with the way back to the lab, language and colours. */
export function App() {
  const { t, locale } = useT();
  const setLocale = useLocale((s) => s.setLocale);
  const choice = useTheme((s) => s.choice);
  const setChoice = useTheme((s) => s.setChoice);
  const next = THEME_ORDER[(THEME_ORDER.indexOf(choice) + 1) % THEME_ORDER.length]!;
  return (
    <div className="min-h-screen">
      <header className="border-b border-kumo-line">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <a href="/" className="font-semibold">
            {t('app.name')}
          </a>
          <span className="text-kumo-subtle">·</span>
          <span className="text-kumo-subtle">{t('owner.title')}</span>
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
            <a href="/" className="inline-flex items-center gap-1 text-sm text-kumo-link">
              {t('admin.backToLab')} <ArrowSquareOut aria-hidden />
            </a>
          </div>
        </div>
      </header>
      <OwnerPage />
    </div>
  );
}
