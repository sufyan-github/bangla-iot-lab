import type { MessageKey } from '@banglalab/i18n';
import { Link } from 'react-router';
import { SCHOOLS_OPEN } from '../api';
import { useT } from '../i18n';
import { PageBand } from './PageBand';

/** Where questions about someone's data go (D-157). */
const CONTACT = 'support@abusufyan.online';

/** Said only where there are classes (D-172). */
const classes = (...lines: MessageKey[]) => (SCHOOLS_OPEN ? lines : []);

/**
 * What the lab keeps of people, in plain words (D-157). Every line says what
 * the code does: when that changes (what is collected, how long it stays,
 * where it is kept), this page and the date on it change with it.
 */
const SECTIONS: readonly { title: MessageKey; lines: readonly MessageKey[] }[] = [
  {
    title: 'privacy.what',
    lines: [
      'privacy.what.visitor',
      'privacy.what.adult',
      'privacy.what.learner',
      ...classes('privacy.what.class', 'privacy.what.teacher'),
      'privacy.what.work',
      'privacy.what.usage',
      'privacy.what.payment',
      'privacy.what.password',
    ],
  },
  {
    title: 'privacy.why',
    lines: ['privacy.why.work', 'privacy.why.contact', 'privacy.why.usage', 'privacy.why.safety'],
  },
  {
    title: 'privacy.howLong',
    lines: [
      'privacy.howLong.free',
      'privacy.howLong.paid',
      ...classes('privacy.howLong.class'),
      'privacy.howLong.closed',
      'privacy.howLong.unfinished',
      'privacy.howLong.stays',
    ],
  },
  {
    title: 'privacy.where',
    lines: [
      'privacy.where.main',
      'privacy.where.email',
      'privacy.where.code',
      'privacy.where.device',
    ],
  },
  {
    title: 'privacy.who',
    lines: [
      'privacy.who.owner',
      ...classes('privacy.who.class'),
      'privacy.who.others',
      'privacy.who.link',
    ],
  },
  {
    title: 'privacy.never',
    lines: ['privacy.never.sell', 'privacy.never.track', 'privacy.never.place'],
  },
];

export function PrivacyPage() {
  const { t } = useT();
  return (
    <main className="flex-1" data-testid="privacy">
      <PageBand title={t('privacy.title')} intro={t('privacy.intro')} />
      <div className="mx-auto max-w-3xl space-y-8 px-4 py-8">
        {SECTIONS.map((section) => (
          <section key={section.title}>
            <h2 className="mb-2 text-xl font-bold">{t(section.title)}</h2>
            <ul className="list-disc space-y-1.5 pl-5">
              {section.lines.map((line) => (
                <li key={line}>{t(line)}</li>
              ))}
            </ul>
          </section>
        ))}
        <section>
          <h2 className="mb-2 text-xl font-bold">{t('privacy.rights')}</h2>
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              {t('privacy.rights.close')}{' '}
              <Link to="/account" className="font-medium text-accent underline">
                {t('privacy.rights.closeLink')}
              </Link>
            </li>
            <li>
              {t('privacy.rights.guardian')}{' '}
              <Link to="/account/guardian" className="font-medium text-accent underline">
                {t('privacy.rights.guardianLink')}
              </Link>
            </li>
            {classes('privacy.rights.class').map((line) => (
              <li key={line}>{t(line)}</li>
            ))}
            <li>
              {t('privacy.rights.ask')}{' '}
              <a
                href={`mailto:${CONTACT}`}
                className="font-medium text-accent underline"
                data-testid="privacy-contact"
              >
                {CONTACT}
              </a>
            </li>
          </ul>
        </section>
        <p className="border-t border-line pt-4 text-sm text-ink-soft">{t('privacy.changed')}</p>
      </div>
    </main>
  );
}
