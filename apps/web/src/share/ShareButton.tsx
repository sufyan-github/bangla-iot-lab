import { useEffect, useRef, useState } from 'react';
import {
  closeShare,
  currentShare,
  notUploaded,
  shareAddress,
  shareCircuit,
  type Share,
} from '../account/share';
import { useAccount } from '../account/client';
import { useT } from '../i18n';
import { projectStore, type ProjectRecord } from '../storage/projects';

const ShareIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" aria-hidden>
    <path
      d="M8.5 10.7l7-4M8.5 13.3l7 4M6 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM18 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM18 21a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z"
      strokeWidth="1.9"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Shares a circuit of one's own by a link (D-171): a button, and the window it
 * opens. Only for someone signed in, as the link is kept with their account.
 */
export function ShareButton({
  projectId,
  className,
  iconOnly = false,
}: {
  projectId: string;
  className: string;
  iconOnly?: boolean;
}) {
  const { t } = useT();
  const me = useAccount((s) => s.me);
  const [open, setOpen] = useState(false);
  if (!me) return null;
  return (
    <>
      <button
        type="button"
        data-testid="share"
        aria-haspopup="dialog"
        aria-label={t('share.button')}
        onClick={() => setOpen(true)}
        className={className}
      >
        <ShareIcon />
        {!iconOnly && <span>{t('share.button')}</span>}
      </button>
      {open && (
        <ShareWindow
          projectId={projectId}
          learner={me.user.kind === 'learner'}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function ShareWindow({
  projectId,
  learner,
  onClose,
}: {
  projectId: string;
  learner: boolean;
  onClose: () => void;
}) {
  const { t, relativeTime } = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const [project, setProject] = useState<ProjectRecord | null>(null);
  const [share, setShare] = useState<Share | null>(null);
  const [copy, setCopy] = useState(true);
  const [name, setName] = useState(false);
  const [state, setState] = useState<'looking' | 'ready' | 'busy'>('looking');
  const [said, setSaid] = useState<{ text: string; bad?: boolean } | null>(null);
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    dialog.current?.showModal();
    let gone = false;
    void (async () => {
      const found = (await projectStore.get(projectId)) ?? null;
      const answer = found ? await currentShare(found) : null;
      if (gone) return;
      setProject(found);
      if (answer?.ok && answer.value) {
        setShare(answer.value);
        setCopy(answer.value.copy);
        setName(answer.value.name);
      }
      setState('ready');
    })();
    return () => {
      gone = true;
    };
  }, [projectId]);

  const failed = (error: string) =>
    setSaid({
      bad: true,
      text: t(
        error === 'offline'
          ? 'share.offline'
          : error === 'too-large'
            ? 'share.tooLarge'
            : 'share.failed',
      ),
    });
  const make = async () => {
    setState('busy');
    setSaid(null);
    const answer = await shareCircuit(projectId, { copy, name });
    setState('ready');
    if (!answer.ok) return failed(answer.error);
    setSaid(share ? { text: t('share.updated') } : null);
    setShare(answer.value);
    setProject((await projectStore.get(projectId)) ?? project);
  };
  const close = async () => {
    const now = await projectStore.get(projectId);
    if (!now?.cloudId) return;
    setState('busy');
    const answer = await closeShare(now);
    setState('ready');
    if (!answer.ok) return failed(answer.error);
    setShare(null);
    setQr(null);
    setSaid({ text: t('share.closed') });
  };
  const address = share && shareAddress(share.code);
  const message = project ? t('share.message', { name: project.name }) : '';
  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(address!);
      setSaid({ text: t('share.copied') });
    } catch {
      setSaid({ bad: true, text: t('share.copyByHand') });
    }
  };
  const showQr = async () => {
    if (qr) return setQr(null);
    const { default: qrcode } = await import('qrcode-generator');
    const code = qrcode(0, 'M');
    code.addData(address!);
    code.make();
    const size = code.getModuleCount();
    setQr(
      Array.from({ length: size * size }, (_, i) => [i % size, Math.floor(i / size)] as const)
        .filter(([x, y]) => code.isDark(y, x))
        .map(([x, y]) => `M${x + 4} ${y + 4}h1v1h-1z`)
        .join('') + `|${size + 8}`,
    );
  };
  const waiting = project ? notUploaded(project) : [];
  const [path, size] = qr?.split('|') ?? [];
  const option =
    'flex min-h-11 cursor-pointer items-start gap-3 py-1 [&_input]:mt-1 [&_input]:h-5 [&_input]:w-5 [&_input]:shrink-0';

  return (
    <dialog
      ref={dialog}
      data-testid="share-window"
      aria-labelledby="share-title"
      onClose={onClose}
      // A press beside the box, which lands on the dialog itself, puts it away.
      onClick={(event) => event.target === dialog.current && dialog.current.close()}
      className="m-auto w-[min(27rem,calc(100vw-1.5rem))] rounded-xl border border-line bg-surface p-0 text-left text-base text-ink backdrop:bg-black/50"
    >
      <div className="space-y-3 p-5">
        <div className="flex items-start gap-3">
          <h2 id="share-title" className="min-w-0 flex-1 text-xl font-bold break-words">
            {t('share.title', { name: project?.name ?? '' })}
          </h2>
          <button
            type="button"
            aria-label={t('share.close')}
            onClick={() => dialog.current?.close()}
            className="-mt-1 -mr-2 grid h-11 w-11 shrink-0 place-items-center rounded-lg text-2xl text-ink-soft hover:bg-paper"
          >
            ×
          </button>
        </div>

        {state === 'looking' ? (
          <p className="text-ink-soft">{t('account.loading')}</p>
        ) : (
          <>
            <div>
              <label className={option}>
                <input
                  type="checkbox"
                  data-testid="share-copy"
                  checked={copy}
                  onChange={(event) => setCopy(event.target.checked)}
                />
                <span>
                  {t('share.allowCopy')}
                  <span className="block text-sm text-ink-soft">{t('share.allowCopyAbout')}</span>
                </span>
              </label>
              {/* A learner's name is never shown, and the server would not. */}
              {!learner && (
                <label className={option}>
                  <input
                    type="checkbox"
                    data-testid="share-name"
                    checked={name}
                    onChange={(event) => setName(event.target.checked)}
                  />
                  <span>
                    {t('share.showName')}
                    <span className="block text-sm text-ink-soft">{t('share.showNameAbout')}</span>
                  </span>
                </label>
              )}
            </div>
            <p className="rounded-lg bg-sunk px-3 py-2 text-sm">{t('share.careful')}</p>
            {waiting.length > 0 && (
              <p
                data-testid="share-not-uploaded"
                className="rounded-lg border-l-4 border-amber bg-amber-soft px-3 py-2 text-sm"
              >
                {t('share.notUploaded')}
              </p>
            )}

            {share && address && (
              <div className="space-y-3" data-testid="share-made">
                <div className="flex items-center gap-2">
                  <input
                    readOnly
                    data-testid="share-address"
                    aria-label={t('share.address')}
                    value={address}
                    onFocus={(event) => event.target.select()}
                    className="field min-w-0 flex-1 font-mono text-sm"
                  />
                  <button
                    type="button"
                    data-testid="share-copy-address"
                    onClick={() => void copyAddress()}
                    className="btn btn-primary min-h-11 shrink-0 px-4"
                  >
                    {t('share.copy')}
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(`${message} ${address}`)}`}
                    target="_blank"
                    rel="noreferrer"
                    data-testid="share-whatsapp"
                    className="btn btn-secondary min-h-11 px-4"
                  >
                    WhatsApp
                  </a>
                  {/* The phone's own list: Messenger, mail and whatever else is on it. */}
                  {typeof navigator.share === 'function' && (
                    <button
                      type="button"
                      onClick={() =>
                        void navigator
                          .share({ title: project?.name, text: message, url: address })
                          .catch(() => undefined)
                      }
                      className="btn btn-secondary min-h-11 px-4"
                    >
                      {t('share.otherApps')}
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="share-qr"
                    aria-expanded={qr !== null}
                    onClick={() => void showQr()}
                    className="btn btn-secondary min-h-11 px-4"
                  >
                    QR
                  </button>
                </div>
                {path && (
                  // Black on white in dark mode too, or a phone cannot read it.
                  <svg
                    viewBox={`0 0 ${size} ${size}`}
                    role="img"
                    aria-label={t('share.qrLabel')}
                    data-testid="share-qr-picture"
                    shapeRendering="crispEdges"
                    className="mx-auto block w-56 rounded-lg"
                  >
                    <rect width="100%" height="100%" fill="#fff" />
                    <path d={path} fill="#000" />
                  </svg>
                )}
                <p className="text-sm text-ink-soft">
                  {t('share.asOf', { time: relativeTime(Date.parse(share.updatedAt)) })}
                </p>
              </div>
            )}

            <p
              aria-live="polite"
              data-testid="share-said"
              className={`font-medium empty:hidden ${said?.bad ? 'text-danger' : 'text-ok'}`}
            >
              {said?.text}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="share-make"
                disabled={state === 'busy' || !project}
                onClick={() => void make()}
                className={`btn min-h-12 flex-1 px-4 ${share ? 'btn-secondary' : 'btn-primary'}`}
              >
                {t(state === 'busy' ? 'share.working' : share ? 'share.update' : 'share.make')}
              </button>
              {share && (
                <button
                  type="button"
                  data-testid="share-stop"
                  disabled={state === 'busy'}
                  onClick={() => void close()}
                  className="btn btn-danger min-h-12 px-4"
                >
                  {t('share.stop')}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
