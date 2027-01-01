import { Link } from 'react-router';
import { LAB_ONLY } from '../api';
import { useT } from '../i18n';

/** Where anyone may write about the lab (D-170). */
const CONTACT = 'sufyan.tech.nexus@gmail.com';

/**
 * The foot of every page but the lab itself (D-170): who makes the lab, where
 * to write, and the pages nobody needs every day.
 */
export function Footer() {
  const { t } = useT();
  const link = 'inline-flex min-h-9 items-center underline-offset-4 hover:underline';
  return (
    <footer className="shrink-0 bg-band-deep text-chalk" data-testid="footer">
      <div className="mx-auto grid max-w-5xl gap-x-10 gap-y-6 px-4 py-8 sm:grid-cols-2 lg:grid-cols-[1.3fr_1.3fr_1fr]">
        <div className="sm:max-lg:col-span-2">
          <p className="flex items-center gap-2 text-lg font-semibold">
            <img src="/favicon.svg" alt="" width={26} height={26} />
            {t('app.name')}
          </p>
          <p className="mt-1 max-w-xs text-sm text-chalk/80">{t('app.tagline')}</p>
        </div>
        <div>
          <h2 className="text-sm font-normal text-chalk/75">{t('footer.madeBy')}</h2>
          <ul className="mt-1.5 space-y-1 font-semibold" data-testid="footer-makers">
            <li>{t('footer.iotlabs')}</li>
            <li>{t('footer.ecotech')}</li>
            <li>{t('footer.nexus')}</li>
          </ul>
        </div>
        <div>
          <h2 className="text-sm font-normal text-chalk/75">{t('footer.contact')}</h2>
          <a
            href={`mailto:${CONTACT}`}
            className={`${link} font-semibold break-all`}
            data-testid="footer-mail"
          >
            {CONTACT}
          </a>
          <p className="flex flex-wrap gap-x-5">
            <Link to="/licences" className={link} data-testid="footer-licences">
              {t('nav.licences')}
            </Link>
            {/* A build with no accounts collects nothing to tell of. */}
            {!LAB_ONLY && (
              <Link to="/privacy" className={link} data-testid="footer-privacy">
                {t('nav.privacy')}
              </Link>
            )}
          </p>
        </div>
      </div>
    </footer>
  );
}
