import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useAccount } from '../account/client';
import { openShared, type SharedCircuit } from '../account/share';
import { useVisitor } from '../account/visitor';
import { useT } from '../i18n';
import { copyShared } from './SharedStrip';

const LabPage = lazy(() => import('../lab/LabPage').then((m) => ({ default: m.LabPage })));

/**
 * /s/<code>: a circuit from someone's link (D-171), to look at and run with no
 * account. With ?copy=1, as on coming back from opening an account, it is
 * copied at once and the copy opens.
 */
export function SharedPage() {
  const { code = '' } = useParams();
  const [params] = useSearchParams();
  const { t } = useT();
  const navigate = useNavigate();
  const visitor = useVisitor();
  const me = useAccount((s) => s.me);
  const [found, setFound] = useState<{ code: string; circuit?: SharedCircuit; error?: string }>();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let gone = false;
    void openShared(code).then((answer) => {
      if (gone) return;
      setFound(answer.ok ? { code, circuit: answer.value } : { code, error: answer.error });
    });
    return () => {
      gone = true;
    };
  }, [code, tries]);

  const circuit = found?.code === code ? found.circuit : undefined;
  const error = found?.code === code ? found.error : undefined;
  const copying = params.get('copy') === '1' && !visitor && Boolean(me) && circuit?.copy === true;
  const copied = useRef(false);
  useEffect(() => {
    // Once, also when React runs effects twice in development.
    if (!copying || copied.current) return;
    copied.current = true;
    void copyShared(circuit!).then((address) => navigate(address, { replace: true }));
  }, [copying, circuit, navigate]);

  if (circuit && !copying)
    return (
      <Suspense fallback={null}>
        <LabPage key={code} shared={circuit} />
      </Suspense>
    );
  return (
    <main className="mx-auto max-w-xl flex-1 px-4 py-16 text-center" data-testid="shared-page">
      {error ? (
        <div role="alert" data-testid="shared-error" data-error={error}>
          <h1 className="text-2xl font-bold">
            {t(
              error === 'link-closed'
                ? 'shared.closed'
                : error === 'no-such-link'
                  ? 'shared.none'
                  : error === 'offline'
                    ? 'shared.offline'
                    : 'shared.cannotOpen',
            )}
          </h1>
          <p className="mt-2 text-ink-soft">
            {t(error === 'offline' ? 'shared.offlineAbout' : 'shared.askAgain')}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            {error === 'offline' && (
              <button
                type="button"
                className="btn btn-primary min-h-12 px-6"
                onClick={() => setTries(tries + 1)}
              >
                {t('shared.tryAgain')}
              </button>
            )}
            <Link to="/" className="btn btn-secondary min-h-12 px-6">
              {t('shared.home')}
            </Link>
          </div>
        </div>
      ) : (
        <p role="status">{t('lab.loading')}</p>
      )}
    </main>
  );
}
