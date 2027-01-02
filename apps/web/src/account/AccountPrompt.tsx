import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { SCHOOLS_OPEN } from '../api';
import { useT } from '../i18n';
import { useAccountPrompt } from './visitor';

/** Asks a visitor to open an account, over the page they are on, when they start to make something. */
export function AccountPrompt() {
  const { t } = useT();
  const { work, next, close } = useAccountPrompt();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const box = dialog.current;
    if (work && box && !box.open) box.showModal();
    if (!work && box?.open) box.close();
  }, [work]);
  const to = (start: string) => `/account?start=${start}&next=${encodeURIComponent(next)}`;
  return (
    <dialog
      ref={dialog}
      data-testid="account-prompt"
      aria-labelledby="account-prompt-title"
      onClose={close}
      // A press beside the box, which lands on the dialog itself, puts it away.
      onClick={(event) => event.target === dialog.current && close()}
      className="m-auto w-[min(24rem,calc(100vw-2rem))] rounded-xl border border-line bg-surface p-0 text-ink backdrop:bg-black/50"
    >
      {work && (
        <div className="space-y-4 p-6 text-center">
          <h2 id="account-prompt-title" className="text-xl font-bold">
            {t(`prompt.${work}`)}
          </h2>
          <p className="text-ink-soft">{t('prompt.about')}</p>
          <div className="grid gap-2">
            <Link
              to={to('new')}
              onClick={close}
              className="btn btn-primary min-h-12"
              data-testid="prompt-new"
            >
              {t('visitor.signUp')}
            </Link>
            <Link
              to={to('sign-in')}
              onClick={close}
              className="btn btn-secondary min-h-11"
              data-testid="prompt-sign-in"
            >
              {t('prompt.signIn')}
            </Link>
            {SCHOOLS_OPEN && (
              <Link
                to={to('class')}
                onClick={close}
                className="btn btn-secondary min-h-11"
                data-testid="prompt-class"
              >
                {t('classes.haveCode')}
              </Link>
            )}
            <button
              type="button"
              onClick={close}
              className="btn btn-quiet min-h-11"
              data-testid="prompt-later"
            >
              {t('prompt.later')}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
