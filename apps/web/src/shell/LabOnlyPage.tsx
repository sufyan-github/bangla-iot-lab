import { Link } from 'react-router';
import { useT } from '../i18n';
import { PageBand } from './PageBand';

/**
 * In a build of the lab with no server (`VITE_LAB_ONLY=1`), every account
 * page shows this instead: what this version has, and what it does not yet.
 */
export function LabOnlyPage() {
  const { t } = useT();
  return (
    <main className="flex-1" data-testid="lab-only-page">
      <PageBand title={t('labOnly.title')} />
      <div className="mx-auto max-w-3xl px-4 pb-8">
        <section className="mt-8 rounded-[var(--radius-card)] border border-line bg-surface p-5">
          <p>{t('labOnly.text')}</p>
          <Link
            to="/"
            className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-amber px-4 font-semibold text-graphite hover:brightness-105"
          >
            {t('labOnly.home')}
          </Link>
        </section>
      </div>
    </main>
  );
}
