import type { MessageKey } from '@banglalab/i18n';
import { useCallback, useEffect, useState } from 'react';
import { PageBand } from '../shell/PageBand';
import { useT } from '../i18n';
import { call, useAccount } from './client';
import { Field, input, primary, secondary, useSubmit } from './ui';

/**
 * Paying for a paid account by bKash, checked by hand (D-146). The page shows
 * the owner's bKash number and prices, as set in the lab office; the student
 * sends money with bKash's Send Money and types the TrxID from bKash's
 * message. The owner checks it against the bKash statement and approves it,
 * or sends it back with a reason, which shows here.
 */
interface PayInfo {
  open: boolean;
  bkashNumber: string | null;
  prices: { months: number; amount: number }[];
  plan: 'free' | 'paid';
  paidUntil: string | null;
  requests: {
    id: string;
    trxId: string;
    amount: number;
    months: number;
    status: 'pending' | 'approved' | 'refused';
    note: string | null;
    createdAt: string;
  }[];
}

const PAY_ERRORS = ['trx-already-used', 'no-such-price', 'too-many-waiting', 'payments-closed'];

export function PayPage() {
  const { t, number } = useT();
  const me = useAccount((s) => s.me);
  const refresh = useAccount((s) => s.refresh);
  const [info, setInfo] = useState<PayInfo | null>(null);
  const [months, setMonths] = useState<number | null>(null);
  const [trxId, setTrxId] = useState('');
  const [sent, setSent] = useState(false);
  const [copied, setCopied] = useState(false);
  const pay = useSubmit();

  const load = useCallback(async () => {
    const answer = await call<PayInfo>('/v1/payments');
    if (!answer.ok) return;
    setInfo(answer.value);
    setMonths((current) => current ?? answer.value.prices[0]?.months ?? null);
  }, []);
  useEffect(() => void load(), [load]);

  const price = info?.prices.find((p) => p.months === months) ?? null;
  const date = (iso: string) => new Date(iso).toLocaleDateString();

  return (
    <main className="flex-1" data-testid="pay-page">
      <PageBand title={t('pay.title')}>
        {info && (
          <span
            data-testid="pay-plan"
            className={`rounded-full px-3 py-1 text-sm font-medium ${
              info.plan === 'paid' ? 'bg-ok-soft text-ok' : 'bg-amber-soft text-amber-deep'
            }`}
          >
            {info.plan === 'paid' && info.paidUntil
              ? t('pay.paid', { date: date(info.paidUntil) })
              : t('pay.free')}
          </span>
        )}
      </PageBand>
      <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6">
        <p className="text-ink-soft">{t('pay.about')}</p>
        {!me || !info ? (
          <p className="text-ink-soft">{t('account.loading')}</p>
        ) : !info.open || !info.bkashNumber ? (
          <p className="rounded-lg bg-sunk p-4" data-testid="pay-closed">
            {t('pay.closed')}
          </p>
        ) : (
          <section className="space-y-5 rounded-xl border border-line bg-surface p-5">
            <div className="grid gap-3 sm:grid-cols-2" role="radiogroup">
              {info.prices.map((p) => (
                <button
                  key={p.months}
                  type="button"
                  role="radio"
                  aria-checked={p.months === months}
                  data-testid="pay-price"
                  onClick={() => setMonths(p.months)}
                  className={`rounded-lg border p-3 text-left ${
                    p.months === months ? 'border-mat border-2' : 'border-line'
                  }`}
                >
                  <span className="block text-sm text-ink-soft">
                    {t('pay.months', { months: number(p.months) })}
                  </span>
                  <span className="text-2xl font-bold tabular-nums">৳{number(p.amount)}</span>
                </button>
              ))}
            </div>
            <ol className="list-decimal space-y-3 pl-5">
              <li>{t('pay.step1')}</li>
              <li>
                {t('pay.step2', { amount: number(price?.amount ?? 0) })}{' '}
                <span className="font-mono text-lg font-semibold" data-testid="pay-number">
                  {info.bkashNumber}
                </span>{' '}
                <button
                  type="button"
                  className={`${secondary} ml-1 px-3 py-1 text-sm`}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(info.bkashNumber!);
                      setCopied(true);
                    } catch {
                      // No clipboard here: the number is on the page to copy by hand.
                    }
                  }}
                >
                  {copied ? t('pay.copied') : t('pay.copy')}
                </button>
              </li>
              <li>{t('pay.step3')}</li>
            </ol>
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={async (event) => {
                event.preventDefault();
                setSent(false);
                if (!months) return;
                if (await pay.submit('/v1/payments', { trxId: trxId.trim(), months })) {
                  setSent(true);
                  setTrxId('');
                  await load();
                  await refresh();
                }
              }}
            >
              <div className="min-w-0 flex-[1_1_14rem]">
                <Field label={t('pay.trx')}>
                  <input
                    data-testid="pay-trx"
                    value={trxId}
                    onChange={(e) => setTrxId(e.target.value.toUpperCase())}
                    required
                    minLength={8}
                    maxLength={12}
                    pattern="[A-Za-z0-9 ]{8,14}"
                    autoCapitalize="characters"
                    autoComplete="off"
                    spellCheck={false}
                    className={`${input} font-mono tracking-wider`}
                  />
                </Field>
              </div>
              <button
                type="submit"
                data-testid="pay-submit"
                disabled={pay.busy}
                className={primary}
              >
                {t('pay.submit')}
              </button>
            </form>
            {pay.error && (
              <p role="alert" data-testid="pay-problem" className="text-sm font-medium text-danger">
                {t(
                  `pay.error.${PAY_ERRORS.includes(pay.error) ? pay.error : 'other'}` as MessageKey,
                )}
              </p>
            )}
            {sent && (
              <p role="status" data-testid="pay-sent" className="font-medium text-ok">
                {t('pay.sent')}
              </p>
            )}
          </section>
        )}
        {info && info.requests.length > 0 && (
          <section className="space-y-2" data-testid="pay-requests">
            <h2 className="text-lg font-semibold">{t('pay.requests')}</h2>
            <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
              {info.requests.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <span className="font-mono">
                    {r.trxId} · ৳{number(r.amount)} ·{' '}
                    {t('pay.months', { months: number(r.months) })}
                  </span>
                  <span
                    className={`text-sm font-medium ${
                      r.status === 'approved'
                        ? 'text-ok'
                        : r.status === 'pending'
                          ? 'text-amber-deep'
                          : 'text-danger'
                    }`}
                  >
                    {t(`pay.status.${r.status}`)}
                    {r.note ? `: ${r.note}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </main>
  );
}
