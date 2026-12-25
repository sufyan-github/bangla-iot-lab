import type { MessageKey } from '@banglalab/i18n';
import { useState } from 'react';
import type { CompileResult } from '../../api';
import { useT } from '../../i18n';
import { ESP32_BAUD, flashParts, uploadToEsp32 } from './esp32-rom';
import {
  OLD_BOOTLOADER_BAUD,
  UNO_BAUD,
  UploadError,
  uploadToUno,
  type UploadStage,
} from './stk500';
import { openBootloaderPort, webSerial } from './web-serial';

type Status =
  | { kind: 'idle' }
  | { kind: 'working'; stage: UploadStage | 'building'; fraction: number }
  | { kind: 'done'; bytes: number }
  | { kind: 'failed'; problem: string; detail?: string };

/** What to say of an ESP32, where it is not what is said of an UNO. */
const ESP32_PROBLEMS: Partial<Record<string, MessageKey>> = {
  'no-reply': 'realBoard.esp32.no-reply',
  'wrong-chip': 'realBoard.esp32.wrong-chip',
  'too-large': 'realBoard.esp32.too-large',
};

/**
 * Puts the program the lab built onto a real board plugged in by USB: an
 * UNO-compatible one (D-117), or an ESP32 (D-155). Shown once the program on
 * the lab's board is up to date.
 *
 * An UNO gets the very file the lab runs. An ESP32's program in the lab is
 * built for the lab's own model of the board, so for a real one the sketch is
 * built again, into real firmware, once the student has chosen the board.
 */
export function RealBoardUpload(
  props: { board: 'uno'; hex: string } | { board: 'esp32'; build: () => Promise<CompileResult> },
) {
  const esp32 = props.board === 'esp32';
  const { t, number } = useT();
  const [oldBootloader, setOldBootloader] = useState(false);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const serial = webSerial();
  const working = status.kind === 'working';

  const upload = async () => {
    if (!serial) return;
    let chosen;
    try {
      chosen = await serial.requestPort();
    } catch {
      // The student closed the browser's list without choosing.
      return;
    }
    let firmware: string;
    if (props.board === 'uno') firmware = props.hex;
    else {
      setStatus({ kind: 'working', stage: 'building', fraction: 0 });
      let built: CompileResult;
      try {
        built = await props.build();
      } catch (error) {
        const refusal = error instanceof Error ? error.message : '';
        setStatus({ kind: 'failed', problem: 'esp32.build-unavailable', detail: refusal });
        return;
      }
      if (!built.ok) {
        const [first] = built.diagnostics;
        const missing = /^(\S+\.h): No such file/.exec(first?.message ?? '');
        setStatus(
          built.reason === 'program-too-large'
            ? { kind: 'failed', problem: 'too-large' }
            : missing
              ? { kind: 'failed', problem: 'esp32.no-library', detail: missing[1] }
              : {
                  kind: 'failed',
                  problem: 'esp32.build-failed',
                  detail: first ? `${first.line}: ${first.message}` : built.reason,
                },
        );
        return;
      }
      firmware = built.hex;
    }
    setStatus({ kind: 'working', stage: 'connecting', fraction: 0 });
    let port;
    try {
      port = await openBootloaderPort(
        chosen,
        esp32 ? ESP32_BAUD : oldBootloader ? OLD_BOOTLOADER_BAUD : UNO_BAUD,
      );
    } catch {
      setStatus({ kind: 'failed', problem: 'busy' });
      return;
    }
    try {
      const progress = (stage: UploadStage, fraction: number) =>
        setStatus({ kind: 'working', stage, fraction });
      const result = esp32
        ? await uploadToEsp32(port, flashParts(firmware), progress)
        : await uploadToUno(port, firmware, progress);
      setStatus({ kind: 'done', bytes: result.bytes });
    } catch (error) {
      setStatus(
        error instanceof UploadError
          ? { kind: 'failed', problem: error.problem, detail: error.detail }
          : { kind: 'failed', problem: 'lost' },
      );
    } finally {
      await port.close();
    }
  };

  return (
    <section data-testid="real-board" className="rounded-xl border-2 border-line p-3">
      <h2 className="text-base font-semibold">{t('realBoard.title')}</h2>
      {!serial ? (
        <p data-testid="real-board-unsupported" className="mt-1 text-sm text-ink-soft">
          {t('realBoard.unsupported')}
        </p>
      ) : (
        <>
          <p className="mt-1 text-sm text-ink-soft">
            {t(esp32 ? 'realBoard.esp32.intro' : 'realBoard.intro')}
          </p>
          {!esp32 && (
            <fieldset className="mt-2" disabled={working}>
              <legend className="mb-1 text-sm text-ink-soft">{t('realBoard.kind')}</legend>
              <div className="flex flex-wrap gap-1.5" data-testid="real-board-kind">
                {[false, true].map((old) => (
                  <button
                    key={String(old)}
                    type="button"
                    aria-pressed={oldBootloader === old}
                    onClick={() => setOldBootloader(old)}
                    className="chip min-h-11 px-3 text-sm"
                  >
                    {t(old ? 'realBoard.kind.old' : 'realBoard.kind.uno')}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          <button
            type="button"
            data-testid="real-board-upload"
            disabled={working}
            onClick={() => void upload()}
            className="btn btn-secondary mt-3 min-h-11 w-full"
          >
            {t('realBoard.upload')}
          </button>
          <div
            aria-live="polite"
            className="mt-2 text-sm"
            data-testid="real-board-status"
            data-status={status.kind === 'failed' ? status.problem : status.kind}
          >
            {status.kind === 'working' &&
              (status.stage === 'building' ? (
                <p>{t('realBoard.esp32.building')}</p>
              ) : status.stage === 'connecting' ? (
                <p>{t('realBoard.connecting')}</p>
              ) : (
                <div>
                  <p>
                    {t(status.stage === 'checking' ? 'realBoard.checking' : 'realBoard.writing', {
                      percent: number(Math.round(status.fraction * 100)),
                    })}
                  </p>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-line">
                    <div
                      className="h-full bg-amber transition-[width]"
                      style={{ width: `${Math.round(status.fraction * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            {status.kind === 'done' && (
              <p className="rounded-lg border-l-4 border-ok bg-ok-soft px-3 py-2">
                {t('realBoard.done', { bytes: number(status.bytes) })}
              </p>
            )}
            {status.kind === 'failed' && (
              <p className="rounded-lg border-l-4 border-danger bg-danger-soft px-3 py-2">
                {t(
                  (esp32 && ESP32_PROBLEMS[status.problem]) ||
                    (`realBoard.${status.problem}` as MessageKey),
                  { detail: status.detail ?? '' },
                )}
              </p>
            )}
          </div>
          <p className="mt-2 text-xs text-ink-faint">{t('realBoard.note')}</p>
        </>
      )}
    </section>
  );
}
