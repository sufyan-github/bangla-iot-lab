import { useNavigate } from 'react-router';
import { CONTACT } from '../shell/contact';
import type { SharedCircuit } from '../account/share';
import { track } from '../account/usage';
import { needsAccount } from '../account/visitor';
import { useT } from '../i18n';
import { projectStore } from '../storage/projects';

/** Makes the circuit of a link one's own, and gives its address. */
export async function copyShared(shared: SharedCircuit): Promise<string> {
  const project = await projectStore.create(shared.content);
  track('circuit-made');
  return `/lab/${project.id}`;
}

/** In place of "saved": a copy of one's own, for which a visitor opens an account first. */
export function CopyButton({ shared }: { shared: SharedCircuit }) {
  const { t } = useT();
  const navigate = useNavigate();
  if (!shared.copy) return null;
  return (
    <button
      type="button"
      data-testid="shared-copy"
      onClick={() => {
        if (needsAccount('change', `/s/${shared.code}?copy=1`)) return;
        void copyShared(shared).then((address) => navigate(address));
      }}
      className="btn btn-secondary shrink-0 px-3"
    >
      {/* On a phone there is room for the sign only, beside the run button. */}
      <span aria-hidden className="sm:hidden">
        ＋
      </span>
      <span className="max-sm:sr-only">{t('shared.copy')}</span>
    </button>
  );
}

/** Over the board of a circuit opened from a link (D-171): whose it is, and a way to tell of a bad one. */
export function SharedStrip({ shared }: { shared: SharedCircuit }) {
  const { t } = useT();
  const subject = encodeURIComponent(`Shared circuit ${shared.code}`);
  return (
    <p
      data-testid="shared-strip"
      className="flex shrink-0 flex-wrap items-center gap-x-4 border-b border-line bg-surface px-3 py-1.5 text-sm lg:px-4"
    >
      <span className="min-w-0 flex-1 truncate" data-testid="shared-by">
        {shared.by ? t('shared.by', { name: shared.by }) : t('shared.someone')}
      </span>
      <a
        href={`mailto:${CONTACT}?subject=${subject}`}
        className="inline-flex min-h-9 items-center text-ink-soft underline underline-offset-2"
      >
        {t('shared.report')}
      </a>
    </p>
  );
}
