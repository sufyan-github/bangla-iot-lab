import { useState } from 'react';
import { useT } from '../i18n';
import { readMinterms, sumOfMinterms } from './minterms';
import { bitsOf } from './numbers';
import { Card, Chips } from './ui';

/**
 * An equation from a truth table (D-163): the student sets Y on each row, or
 * writes the rows' numbers (the minterms); either changes the other.
 */
export function FromTable({ onUse }: { onUse: (equation: string) => void }) {
  const { t, number } = useT();
  const [inputs, setInputs] = useState(3);
  const [ones, setOnes] = useState<readonly number[]>([3, 5, 6, 7]);
  const [text, setText] = useState('3, 5, 6, 7');
  const rows = 1 << inputs;
  const unread = readMinterms(text, inputs) === null;
  const equation = sumOfMinterms(ones, inputs);
  const flip = (row: number) => {
    const next = ones.includes(row)
      ? ones.filter((r) => r !== row)
      : [...ones, row].sort((a, b) => a - b);
    setOnes(next);
    setText(next.join(', '));
  };
  return (
    <Card title={t('logic.fromTable')} testId="logic-from-table">
      <Chips
        label={t('gates.inputs')}
        testId="table-inputs"
        options={[2, 3, 4].map((n) => [n, t('gates.inputsCount', { count: number(n) })])}
        chosen={inputs}
        onChoose={(n) => {
          const kept = ones.filter((row) => row < 1 << n);
          setInputs(n);
          setOnes(kept);
          setText(kept.join(', '));
        }}
      />
      <div className="grid items-start gap-5 md:grid-cols-2">
        <div className="min-w-0">
          <p className="mb-1 text-sm text-ink-soft">{t('logic.fromTableAbout')}</p>
          <table className="w-full text-center font-mono" data-testid="table-rows">
            <thead>
              <tr className="border-b border-line-strong text-sm text-ink-soft">
                {['m', ...'ABCD'.slice(0, inputs), 'Y'].map((name) => (
                  <th key={name} scope="col" className="py-1">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: rows }, (_, row) => (
                <tr key={row} className="border-b border-line">
                  <td className="text-sm text-ink-soft">{row}</td>
                  {bitsOf(row, inputs).map((bit, i) => (
                    <td key={i}>{bit}</td>
                  ))}
                  <td className="py-0.5">
                    <button
                      type="button"
                      data-testid={`table-y-${row}`}
                      aria-pressed={ones.includes(row)}
                      aria-label={t('logic.rowY', { row })}
                      onClick={() => flip(row)}
                      className={`min-h-9 w-14 rounded-lg border font-bold ${
                        ones.includes(row)
                          ? 'border-amber bg-amber text-graphite'
                          : 'border-line-strong bg-surface'
                      }`}
                    >
                      {ones.includes(row) ? 1 : 0}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="min-w-0 space-y-4">
          <label className="block">
            <span className="mb-1 block text-sm text-ink-soft">
              {t('logic.minterms', { most: rows - 1 })}
            </span>
            <span className="flex items-center gap-1 font-mono text-lg">
              Σm(
              <input
                data-testid="table-minterms"
                value={text}
                aria-invalid={unread}
                aria-describedby="minterms-problem"
                autoComplete="off"
                onChange={(event) => {
                  setText(event.target.value);
                  const read = readMinterms(event.target.value, inputs);
                  if (read) setOnes(read);
                }}
                className="field min-w-0 flex-1 font-mono"
              />
              )
            </span>
          </label>
          <p
            id="minterms-problem"
            aria-live="polite"
            data-testid="minterms-problem"
            className="font-medium text-danger empty:hidden"
          >
            {unread && t('logic.mintermsWrong', { most: rows - 1 })}
          </p>
          {ones.length === 0 || ones.length === rows ? (
            <p data-testid="table-always">{t('logic.always', { y: ones.length ? 1 : 0 })}</p>
          ) : (
            <div className={unread ? 'opacity-40' : ''}>
              <p className="text-sm text-ink-soft">{t('logic.tableGives')}</p>
              <p className="font-mono text-lg font-bold break-words" data-testid="table-equation">
                Y = {equation}
              </p>
            </div>
          )}
          {ones.length > 0 && ones.length < rows && !unread && (
            <button
              type="button"
              className="btn btn-primary px-5"
              data-testid="table-use"
              onClick={() => onUse(`Y = ${equation}`)}
            >
              {t('logic.useTable')}
            </button>
          )}
        </div>
      </div>
    </Card>
  );
}
