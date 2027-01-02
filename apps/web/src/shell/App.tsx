import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router';
import { LAB_ONLY, SCHOOLS_OPEN } from '../api';
import { useAccount } from '../account/client';
import { HomePage } from '../home/HomePage';
import { AccountPrompt } from '../account/AccountPrompt';
import { NEEDS_ACCOUNT, useVisitor } from '../account/visitor';
import { SharedPage } from '../share/SharedPage';
import { Footer } from './Footer';
import { PrivacyPage } from './PrivacyPage';
import { SignInWall } from './SignInWall';
import { FixCircuit, StartWork, TryExample } from './StartWork';
import { sendUsage, startUsage, track } from '../account/usage';
import { useLocale, useT } from '../i18n';
import { THEME_ORDER, useTheme, type ThemeChoice } from '../theme';
import { useOnline } from './useOnline';

// Every page but the home page loads when it is first opened, so no single
// file outgrows what the offline copy can hold. All of them are still fetched
// at install, so they open without a connection too.
const LabPage = lazy(() => import('../lab/LabPage').then((m) => ({ default: m.LabPage })));
const LessonsPage = lazy(() =>
  import('../lessons/LessonsPage').then((m) => ({ default: m.LessonsPage })),
);
const GlossaryPage = lazy(() =>
  import('../lessons/GlossaryPage').then((m) => ({ default: m.GlossaryPage })),
);
const LicencesPage = lazy(() =>
  import('./LicencesPage').then((m) => ({ default: m.LicencesPage })),
);
const Esp32Page = lazy(() => import('./Esp32Page').then((m) => ({ default: m.Esp32Page })));
const AccountPage = lazy(() =>
  import('../account/AccountPage').then((m) => ({ default: m.AccountPage })),
);
const EmailLinkPage = lazy(() =>
  import('../account/EmailLink').then((m) => ({ default: m.EmailLinkPage })),
);
const GuardianPage = lazy(() =>
  import('../account/EmailLink').then((m) => ({ default: m.GuardianPage })),
);
// D-147: the digital logic lab.
const LogicLabPage = lazy(() =>
  import('../logic/LogicLabPage').then((m) => ({ default: m.LogicLabPage })),
);
// D-146: paying for a paid account by bKash.
const PayPage = lazy(() => import('../account/PayPage').then((m) => ({ default: m.PayPage })));
// A build with no server shows this in place of every account page.
const LabOnlyPage = lazy(() => import('./LabOnlyPage').then((m) => ({ default: m.LabOnlyPage })));

/** Sun for light, moon for dark, and a half-filled circle for following the device. */
function ThemeIcon({ choice }: { choice: ThemeChoice }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      aria-hidden
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      {choice === 'light' && (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
        </>
      )}
      {choice === 'dark' && <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />}
      {choice === 'system' && (
        <>
          <circle cx="12" cy="12" r="8" />
          <path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" />
        </>
      )}
    </svg>
  );
}

/** The lab itself: it fills the window, with no foot, and on a phone no header. */
const IN_LAB = /^\/(lab|try|fix|s)\//;

function Header() {
  const { t, locale } = useT();
  const setLocale = useLocale((s) => s.setLocale);
  const theme = useTheme((s) => s.choice);
  const setTheme = useTheme((s) => s.setChoice);
  const online = useOnline();
  const me = useAccount((s) => s.me);
  const refresh = useAccount((s) => s.refresh);
  useEffect(() => void refresh(), [refresh]);
  const { pathname } = useLocation();
  const [menu, setMenu] = useState(false);
  // The menu closes when a page is chosen.
  useEffect(() => setMenu(false), [pathname]);
  // In the lab on a phone, the lab's own bar (with its way back) takes this one's place.
  const inLab = IN_LAB.test(pathname);
  const visitor = useVisitor();
  const link = ({ isActive }: { isActive: boolean }) =>
    `flex min-h-11 items-center rounded-lg px-3 text-sm font-medium whitespace-nowrap lg:max-xl:px-1.5 ${
      isActive ? 'bg-chalk/15 text-chalk' : 'text-chalk/75 hover:bg-chalk/10 hover:text-chalk'
    }`;
  const links = (
    <>
      <NavLink to="/" end className={link}>
        {t(visitor ? 'visitor.circuits' : 'nav.projects')}
      </NavLink>
      <NavLink to="/lessons" className={link} data-testid="nav-lessons">
        {t('nav.lessons')}
      </NavLink>
      <NavLink to="/logic" className={link} data-testid="nav-logic">
        {t('nav.logic')}
      </NavLink>
      <NavLink to="/glossary" className={link} data-testid="nav-glossary">
        {t('nav.glossary')}
      </NavLink>
      {/* A build with no accounts collects nothing to tell of. */}
      {!LAB_ONLY && (
        <NavLink to="/privacy" className={link} data-testid="nav-privacy">
          {t('nav.privacy')}
        </NavLink>
      )}
      {/* The lab office is its own app at /admin (D-146): a full page load, not a route. */}
      {me?.user.platformRole === 'platform_admin' && (
        <a href="/admin/" className={link({ isActive: false })} data-testid="nav-owner">
          {t('nav.owner')}
        </a>
      )}
    </>
  );

  return (
    <>
      <header className={`bg-band-deep text-chalk ${inLab ? 'max-lg:hidden' : ''}`}>
        <div className="flex h-12 items-center gap-1 px-3">
          <NavLink to="/" className="mr-3 flex shrink-0 items-center gap-2 font-semibold">
            <img src="/favicon.svg" alt="" width={26} height={26} />
            <span className="text-lg max-[420px]:sr-only">{t('app.name')}</span>
          </NavLink>
          {!menu && <nav className="hidden gap-0.5 lg:flex">{links}</nav>}
          <div className="ml-auto flex items-center gap-2">
            {/* For a visitor the way to an account stands out; on a phone it is in the menu. */}
            {visitor && (
              <Link
                to="/account?start=new"
                data-testid="nav-sign-up"
                className="flex min-h-9 items-center rounded-full bg-amber px-3.5 text-sm font-semibold text-graphite hover:brightness-105 max-sm:hidden"
              >
                {t('visitor.signUp')}
              </Link>
            )}
            {!LAB_ONLY && (
              <NavLink
                to={visitor ? '/account?start=sign-in' : '/account'}
                data-testid="nav-account"
                className={({ isActive }) =>
                  `flex min-h-9 max-w-32 items-center gap-2 truncate rounded-full max-[380px]:max-w-24 sm:max-w-40 lg:max-xl:max-w-28 border px-3 text-sm font-medium ${
                    isActive
                      ? 'border-chalk bg-chalk text-band-deep'
                      : 'border-chalk/35 hover:bg-chalk/10'
                  }`
                }
              >
                {me && (
                  <span
                    aria-hidden
                    className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-amber text-xs font-bold text-graphite"
                  >
                    {[...me.user.displayName][0]}
                  </span>
                )}
                <span className="truncate">{me ? me.user.displayName : t('nav.account')}</span>
              </NavLink>
            )}
            <button
              type="button"
              data-testid="language"
              lang={locale === 'bn' ? 'en' : 'bn'}
              aria-label={t('nav.language')}
              onClick={() => setLocale(locale === 'bn' ? 'en' : 'bn')}
              className="flex min-h-9 overflow-hidden rounded-full border border-chalk/35 text-xs font-semibold"
            >
              <span
                className={`grid place-items-center px-2.5 ${locale === 'bn' ? 'bg-chalk text-band-deep' : ''}`}
              >
                বাং
              </span>
              <span
                className={`grid place-items-center px-2.5 ${locale === 'en' ? 'bg-chalk text-band-deep' : ''}`}
              >
                EN
              </span>
            </button>
            <button
              type="button"
              data-testid="theme"
              data-theme-choice={theme}
              aria-label={t('nav.theme', { mode: t(`theme.${theme}`) })}
              title={t('nav.theme', { mode: t(`theme.${theme}`) })}
              onClick={() =>
                setTheme(THEME_ORDER[(THEME_ORDER.indexOf(theme) + 1) % THEME_ORDER.length]!)
              }
              className="grid h-9 w-9 place-items-center rounded-full border border-chalk/35 hover:bg-chalk/10"
            >
              <ThemeIcon choice={theme} />
            </button>
            <button
              type="button"
              data-testid="menu"
              aria-expanded={menu}
              aria-label={t('nav.menu')}
              onClick={() => setMenu(!menu)}
              className="grid h-11 w-11 place-items-center rounded-lg hover:bg-chalk/10 lg:hidden"
            >
              <svg
                viewBox="0 0 24 24"
                width="22"
                height="22"
                aria-hidden
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                {menu ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
              </svg>
            </button>
          </div>
        </div>
        {menu && (
          <nav className="flex flex-col gap-0.5 border-t border-chalk/15 px-3 py-2 lg:hidden">
            {links}
            {visitor && (
              <Link
                to="/account?start=new"
                className="btn btn-primary mt-1 min-h-11 sm:hidden"
                onClick={() => setMenu(false)}
              >
                {t('visitor.signUp')}
              </Link>
            )}
          </nav>
        )}
      </header>
      {/* Outside the header, so it shows in the lab on a phone too, where the header steps aside. */}
      {!online && (
        <p
          role="status"
          data-testid="offline-banner"
          className="bg-amber px-3 py-1 text-center text-sm font-medium text-graphite"
        >
          {t('status.offline')}
        </p>
      )}
    </>
  );
}

/** The old address of the lab office: it moved to its own app (D-146). */
function ToAdmin() {
  useEffect(() => window.location.replace('/admin/'), []);
  return null;
}

/**
 * Pages that are someone's own work: they need an account, and say so to a
 * visitor. Every other page is open to all (D-150).
 */
const WORK_PAGES = /^\/(lab|start)\//;

export function App() {
  const me = useAccount((s) => s.me);
  const { pathname } = useLocation();
  // D-146: usage for the owner, while someone is signed in.
  const userId = me?.user.id;
  useEffect(() => (userId ? startUsage(userId) : undefined), [userId]);
  useEffect(() => {
    if (!userId) return;
    track('page-open', pathname);
    void sendUsage();
  }, [pathname, userId]);
  const visitor = useVisitor();
  // Someone seen signed in here before: until the server answers, nothing flashes.
  if (NEEDS_ACCOUNT && me === undefined && !visitor && !pathname.startsWith('/account')) {
    return (
      <div className="flex h-dvh flex-col">
        <Header />
      </div>
    );
  }
  if (visitor && WORK_PAGES.test(pathname)) {
    return (
      <div className="flex h-dvh flex-col">
        <Header />
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <SignInWall />
        </div>
      </div>
    );
  }
  return (
    <div className="flex h-dvh flex-col">
      <Header />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <Suspense fallback={null}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/lab/:projectId" element={<LabPage />} />
            <Route path="/try/:example" element={<TryExample />} />
            <Route path="/fix/:number" element={<FixCircuit />} />
            <Route path="/s/:code" element={<SharedPage />} />
            <Route path="/start/:what/:id?" element={<StartWork />} />
            <Route path="/lessons" element={<LessonsPage />} />
            <Route path="/glossary" element={<GlossaryPage />} />
            <Route path="/logic" element={<LogicLabPage />} />
            <Route path="/licences" element={<LicencesPage />} />
            <Route path="/esp32" element={<Esp32Page />} />
            {LAB_ONLY ? (
              <>
                <Route path="/account/*" element={<LabOnlyPage />} />
                <Route path="/owner" element={<LabOnlyPage />} />
              </>
            ) : (
              <>
                <Route path="/privacy" element={<PrivacyPage />} />
                <Route path="/account" element={<AccountPage />} />
                {SCHOOLS_OPEN && (
                  <Route path="/join" element={<Navigate to="/account?start=class" replace />} />
                )}
                <Route path="/account/pay" element={<PayPage />} />
                <Route path="/owner" element={<ToAdmin />} />
                <Route path="/account/verify" element={<EmailLinkPage expected="verify-email" />} />
                <Route
                  path="/account/approve"
                  element={<EmailLinkPage expected="approve-learner" />}
                />
                <Route
                  path="/account/reset"
                  element={<EmailLinkPage expected="reset-password" />}
                />
                <Route path="/account/close" element={<EmailLinkPage expected="close-account" />} />
                <Route path="/account/guardian" element={<GuardianPage />} />
              </>
            )}
            <Route path="*" element={<HomePage />} />
          </Routes>
          {/* With the page, not before it: it would jump down as the page arrives. */}
          {!IN_LAB.test(pathname) && <Footer />}
        </Suspense>
      </div>
      <AccountPrompt />
    </div>
  );
}
