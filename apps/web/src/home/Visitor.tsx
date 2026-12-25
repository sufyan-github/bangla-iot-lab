import { Link } from 'react-router';
import { needsAccount } from '../account/visitor';
import { useT } from '../i18n';

/** The home page's first words to a visitor (D-150): look round first, an account when you start. */
export function VisitorHero() {
  const { t } = useT();
  const outline = 'btn min-h-12 border-2 border-chalk/50 px-5 text-lg text-chalk hover:bg-chalk/10';
  return (
    <>
      <h1 className="text-3xl leading-tight font-extrabold sm:text-[2.75rem]">
        {t('app.tagline')}
      </h1>
      <p className="mt-3 max-w-xl text-lg text-chalk/80">{t('visitor.pitch')}</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link
          to="/try/uno"
          data-testid="visitor-try"
          className="btn btn-primary min-h-12 px-6 text-lg"
        >
          <span aria-hidden>▶</span>
          {t('visitor.try')}
        </Link>
        <button
          type="button"
          data-testid="new-project"
          onClick={() => needsAccount('circuit', '/start/new')}
          className={outline}
        >
          <span aria-hidden>＋</span>
          {t('home.new')}
          <Lock />
        </button>
        <Link to="/logic" data-testid="home-logic" className={outline}>
          <span aria-hidden>⊕</span>
          {t('home.logic')}
        </Link>
      </div>
    </>
  );
}

function Lock() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3" />
    </svg>
  );
}

/** What can be done straight away, and what an account is for. */
export function VisitorGuide() {
  const { t } = useT();
  const list = (title: string, items: string[], look: string, mark: string) => (
    <div>
      <h2 className={`mb-2 font-bold ${look}`}>{title}</h2>
      <ul className="space-y-1.5">
        {items.map((item) => (
          <li key={item} className="flex gap-2">
            <span aria-hidden className={look}>
              {mark}
            </span>
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <section
      data-testid="visitor-guide"
      className="mb-8 grid gap-6 rounded-[var(--radius-card)] border border-line bg-surface p-5 sm:grid-cols-2"
    >
      {list(
        t('visitor.free'),
        [
          t('visitor.free.examples'),
          t('visitor.free.lessons'),
          t('visitor.free.logic'),
          t('visitor.free.glossary'),
        ],
        'text-ok',
        '✓',
      )}
      {list(
        t('visitor.account'),
        [
          t('visitor.account.circuits'),
          t('visitor.account.change'),
          t('visitor.account.lessons'),
          t('visitor.account.sheet'),
        ],
        'text-amber-deep',
        '＋',
      )}
    </section>
  );
}
