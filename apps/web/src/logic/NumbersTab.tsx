import { numberSheet, sumSheet } from '@banglalab/simulation';
import type { LogicSheet } from '@banglalab/shared';
import { useState, type ReactNode } from 'react';
import { useT } from '../i18n';
import {
  BASES,
  WIDTHS,
  addBits,
  bcdOf,
  bitsOf,
  digitGroups,
  flipped,
  grayOf,
  halvings,
  inFours,
  largest,
  negative,
  placesOf,
  plainDigits,
  readNumber,
  valueOf,
  written,
  type Base,
  type Width,
} from './numbers';

/**
 * Numbers (D-161), the first step of the logic lab: a number in one base and
 * out of it the others, each with how it is worked out; adding and subtracting
 * bit by bit; negative numbers; BCD and Gray code. Digits are the ones chips
 * and programs use, whatever the page's language; Bangla ones may be typed.
 *
 * What is being looked at is in the address (n, base, bits, a, b, op), so that
 * someone who must first open an account to run a circuit comes back to it.
 */
export function NumbersTab({
  onOpenSheet,
}: {
  onOpenSheet: (sheet: LogicSheet, name: string, address: string) => void;
}) {
  const { t } = useT();
  const [start] = useState(() => {
    const asked = new URLSearchParams(window.location.search);
    const width = WIDTHS.find((w) => String(w) === asked.get('bits')) ?? 8;
    const base = BASES.find((b) => String(b) === asked.get('base')) ?? 10;
    const number = (name: string, otherwise: number) => {
      const read = readNumber(asked.get(name) ?? '', 10, width);
      return 'value' in read ? read.value : otherwise;
    };
    return {
      width: width as Width,
      base: base as Base,
      n: number('n', width === 4 ? 13 : 45),
      a: number('a', 5),
      b: number('b', 3),
      op: asked.get('op') === '-' ? ('-' as const) : ('+' as const),
    };
  });
  const [width, setWidth] = useState(start.width);
  const [base, setBase] = useState(start.base);
  const [value, setValue] = useState(start.n);
  const [text, setText] = useState(() => written(start.n, start.base, start.width));
  const [first, setFirst] = useState(String(start.a));
  const [second, setSecond] = useState(String(start.b));
  const [op, setOp] = useState(start.op);
  const [minus, setMinus] = useState(5);

  const read = readNumber(text, base, width);
  const problem = 'error' in read ? read.error : null;
  const show = (next: number, as: Base = base, wide: number = width) => {
    setValue(next);
    setText(written(next, as, wide));
  };
  const a = readNumber(first, 10, width);
  const b = readNumber(second, 10, width);
  const sum = 'value' in a && 'value' in b ? { a: a.value, b: b.value } : null;

  const address = (change: Record<string, string | number>) =>
    `/logic?${new URLSearchParams(
      Object.entries({
        tab: 'numbers',
        bits: width,
        base,
        n: value,
        ...(sum ? { ...sum, op } : {}),
        ...change,
      }).map(([key, v]) => [key, String(v)]),
    )}`;

  const chooseWidth = (next: Width) => {
    const top = largest(next);
    setWidth(next);
    show(Math.min(value, top), base, next);
    // What no longer fits becomes the biggest that does.
    for (const [typed, set] of [
      [first, setFirst],
      [second, setSecond],
    ] as const)
      if (Number(plainDigits(typed)) > top) set(String(top));
    setMinus(Math.min(minus, 2 ** (next - 1)));
  };

  return (
    <div className="space-y-5" data-testid="logic-numbers-tab">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-ink-soft">{t('numbers.intro')}</p>
        <Chips
          label={t('numbers.width')}
          testId="numbers-width"
          options={WIDTHS.map((w) => [w, t('numbers.bits', { count: w })])}
          chosen={width}
          onChoose={chooseWidth}
        />
      </div>

      <Card title={t('numbers.convert')} testId="numbers-convert">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="mb-1 block text-sm text-ink-soft">
              {t('numbers.type', { most: written(largest(width), base, width) })}
            </span>
            <input
              data-testid="numbers-input"
              value={text}
              aria-invalid={problem !== null}
              aria-describedby="numbers-problem"
              inputMode={base === 16 ? 'text' : 'numeric'}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => {
                setText(event.target.value);
                const next = readNumber(event.target.value, base, width);
                if ('value' in next) setValue(next.value);
              }}
              className="field w-60 max-w-full font-mono text-lg"
            />
          </label>
          <Chips
            label={t('numbers.base')}
            testId="numbers-base"
            options={BASES.map((x) => [x, t(`numbers.base.${x}`)])}
            chosen={base}
            onChoose={(next) => {
              setBase(next);
              show(value, next);
            }}
          />
        </div>
        <Wrong id="numbers-problem" testId="numbers-problem">
          {problem &&
            t(`numbers.error.${problem}`, {
              base: t(`numbers.base.${base}`),
              most: written(largest(width), base, width),
              count: width,
            })}
        </Wrong>

        {/* While what is typed makes no number, the last one is kept, but faded. */}
        <div className={`space-y-4 ${problem ? 'opacity-40' : ''}`}>
          <div>
            <p className="mb-2 text-sm text-ink-soft">{t('numbers.press')}</p>
            <div className="grid max-w-xl grid-cols-8 gap-1.5" data-testid="numbers-bits">
              {bitsOf(value, width).map((bit, i) => {
                const place = 2 ** (width - 1 - i);
                return (
                  <div key={place} className="min-w-0 text-center">
                    <span className="block font-mono text-xs text-ink-soft" aria-hidden>
                      {place}
                    </span>
                    <button
                      type="button"
                      data-testid={`numbers-bit-${place}`}
                      aria-pressed={bit === 1}
                      aria-label={t('numbers.place', { place })}
                      onClick={() => show(bit ? value - place : value + place)}
                      className={`min-h-11 w-full rounded-lg border font-mono text-lg font-bold ${
                        bit
                          ? 'border-amber bg-amber text-graphite'
                          : 'border-line-strong bg-surface'
                      }`}
                    >
                      {bit}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4" data-testid="numbers-all">
            {BASES.map((x) => (
              <Shown key={x} name={t(`numbers.base.${x}`)} testId={`numbers-as-${x}`}>
                {written(value, x, width)}
              </Shown>
            ))}
          </dl>

          <How value={value} base={base} width={width} />

          <button
            type="button"
            className="btn btn-secondary"
            data-testid="numbers-open-number"
            onClick={() =>
              onOpenSheet(
                numberSheet(value, width),
                t('numbers.sheetNumber', { value }),
                address({}),
              )
            }
          >
            {t('numbers.openNumber')}
          </button>
        </div>
      </Card>

      <Card title={t('numbers.sum')} testId="numbers-sum">
        <div className="flex flex-wrap items-center gap-2">
          <input
            aria-label={t('numbers.first')}
            data-testid="numbers-a"
            value={first}
            inputMode="numeric"
            aria-invalid={'error' in a}
            aria-describedby="numbers-sum-problem"
            onChange={(event) => setFirst(event.target.value)}
            className="field w-28 font-mono text-lg"
          />
          <Chips
            label={t('numbers.op')}
            testId="numbers-op"
            options={[
              ['+', '+'],
              ['-', '−'],
            ]}
            chosen={op}
            onChoose={setOp}
          />
          <input
            aria-label={t('numbers.second')}
            data-testid="numbers-b"
            value={second}
            inputMode="numeric"
            aria-invalid={'error' in b}
            aria-describedby="numbers-sum-problem"
            onChange={(event) => setSecond(event.target.value)}
            className="field w-28 font-mono text-lg"
          />
        </div>
        <Wrong id="numbers-sum-problem" testId="numbers-sum-problem">
          {!sum && t('numbers.error.sum', { most: largest(width) })}
        </Wrong>
        {sum && (
          <>
            {op === '+' ? (
              <Adding {...sum} width={width} />
            ) : (
              <Subtracting {...sum} width={width} />
            )}
            {/* The sheet's adder takes eight bits at most. */}
            {width !== 16 && (
              <button
                type="button"
                className="btn btn-secondary"
                data-testid="numbers-open-sum"
                onClick={() =>
                  onOpenSheet(
                    sumSheet(sum.a, sum.b, width, op),
                    `${sum.a} ${op === '+' ? '+' : '−'} ${sum.b}`,
                    address({}),
                  )
                }
              >
                {t(op === '+' ? 'numbers.openAdder' : 'numbers.openSubtractor', { count: width })}
              </button>
            )}
          </>
        )}
      </Card>

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Card title={t('numbers.negative')} testId="numbers-negative">
          <p className="text-sm text-ink-soft">
            {t('numbers.negativeAbout', {
              least: `−${2 ** (width - 1)}`,
              most: 2 ** (width - 1) - 1,
              count: width,
            })}
          </p>
          <label className="flex items-center gap-3">
            <span className="w-20 shrink-0 font-mono text-lg font-bold">−{minus}</span>
            <input
              type="range"
              data-testid="numbers-minus"
              aria-label={t('numbers.negative')}
              aria-valuetext={`−${minus}`}
              min={1}
              max={2 ** (width - 1)}
              value={minus}
              onChange={(event) => setMinus(Number(event.target.value))}
              className="min-h-11 min-w-0 flex-1 accent-amber"
            />
          </label>
          <Negative n={minus} width={width} />
        </Card>
        <Card title={t('numbers.codes')} testId="numbers-codes">
          <p className="text-sm text-ink-soft">{t('numbers.codesAbout', { value })}</p>
          <dl className={`grid gap-2 ${problem ? 'opacity-40' : ''}`}>
            <Shown name={t('numbers.bcd')} testId="numbers-bcd">
              {bcdOf(value)}
            </Shown>
            <Shown name={t('numbers.gray')} testId="numbers-gray">
              {grayOf(value, width)}
            </Shown>
          </dl>
        </Card>
      </div>
    </div>
  );
}

/** How the number came out in the other bases, by the way it was written. */
function How({ value, base, width }: { value: number; base: Base; width: number }) {
  const { t } = useT();
  const places = placesOf(value, width);
  const inPlaces = (
    <p className="font-mono text-lg break-words">
      {places.join(' + ') || 0} = <b>{value}</b>
    </p>
  );
  const groups = (of: 8 | 16) => (
    <div className="overflow-x-auto">
      <table className="font-mono" data-testid={`numbers-groups-${of}`}>
        <tbody>
          {(base === of ? (['digit', 'bits'] as const) : (['bits', 'digit'] as const)).map(
            (row) => (
              <tr key={row}>
                {digitGroups(value, of, width).map((group, i) => (
                  <td
                    key={i}
                    className={`px-3 py-1 text-center text-lg ${row === 'digit' ? 'font-bold' : 'text-ink-soft'}`}
                  >
                    {group[row]}
                  </td>
                ))}
              </tr>
            ),
          )}
        </tbody>
      </table>
    </div>
  );
  const steps: [string, ReactNode][] =
    base === 10
      ? [
          [
            t('numbers.how.divide'),
            <div key="d" className="overflow-x-auto">
              <table className="font-mono" data-testid="numbers-halvings">
                <tbody>
                  {halvings(value).map((step, i) => (
                    <tr key={i}>
                      <td className="py-0.5 pr-4 text-right">{step.from} ÷ 2</td>
                      <td className="py-0.5 pr-4">= {step.to}</td>
                      <td className="py-0.5 pr-2 font-sans text-sm text-ink-soft">
                        {t('numbers.left')}
                      </td>
                      <td className="py-0.5 font-bold text-amber-deep">{step.left}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>,
          ],
          [t('numbers.how.toHex'), groups(16)],
        ]
      : base === 2
        ? [
            [t('numbers.how.places'), inPlaces],
            [t('numbers.how.toHex'), groups(16)],
          ]
        : [
            [t(base === 16 ? 'numbers.how.fromHex' : 'numbers.how.fromOctal'), groups(base)],
            [t('numbers.how.places'), inPlaces],
          ];
  return (
    <section className="space-y-3 rounded-lg bg-sunk p-3" data-testid="numbers-how">
      <h3 className="font-semibold">{t('numbers.how')}</h3>
      <ol className="grid gap-4 md:grid-cols-2">
        {steps.map(([title, body]) => (
          <li key={title} className="min-w-0 space-y-1">
            <p className="text-sm text-ink-soft">{title}</p>
            {body}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Rows of bits under one another, each with what it is. */
function BitRows({
  rows,
  testId,
}: {
  rows: {
    name: string;
    cells: readonly (string | number)[];
    kind?: 'carry' | 'result';
    testId?: string;
  }[];
  testId: string;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="font-mono text-lg" data-testid={testId}>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.name}
              data-testid={row.testId}
              className={
                row.kind === 'carry'
                  ? 'text-amber-deep'
                  : row.kind === 'result'
                    ? 'border-t-2 border-line-strong font-bold'
                    : ''
              }
            >
              <th
                scope="row"
                className="py-1 pr-4 text-left font-sans text-sm font-normal whitespace-nowrap text-ink-soft"
              >
                {row.name}
              </th>
              {row.cells.map((cell, i) => (
                <td key={i} className="min-w-6 px-1 py-1 text-center">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Adding({ a, b, width }: { a: number; b: number; width: number }) {
  const { t } = useT();
  const sum = addBits(a, b, width);
  return (
    <div className="space-y-2">
      <BitRows
        testId="numbers-adding"
        rows={[
          {
            name: t('numbers.carry'),
            cells: sum.carries.map((carry) => (carry ? 1 : '')),
            kind: 'carry',
          },
          { name: String(a), cells: ['', ...sum.a] },
          { name: `+ ${b}`, cells: ['', ...sum.b] },
          {
            name: `= ${a + b}`,
            cells: [sum.carryOut || '', ...sum.sum],
            kind: 'result',
            testId: 'numbers-result',
          },
        ]}
      />
      {sum.carryOut === 1 && (
        <p className="text-sm text-ink-soft" data-testid="numbers-note">
          {t('numbers.overflow', { count: width, sum: a + b })}
        </p>
      )}
    </div>
  );
}

function Subtracting({ a, b, width }: { a: number; b: number; width: number }) {
  const { t } = useT();
  const turned = flipped(bitsOf(b, width));
  const sum = addBits(a, valueOf(turned), width, 1);
  return (
    <div className="space-y-2">
      <p className="text-sm text-ink-soft">{t('numbers.subtractAbout')}</p>
      <BitRows
        testId="numbers-subtracting"
        rows={[
          {
            name: t('numbers.carry'),
            cells: sum.carries.map((carry, i) => (carry && i < width ? 1 : '')),
            kind: 'carry',
          },
          { name: String(a), cells: ['', ...sum.a] },
          { name: t('numbers.turned', { value: b }), cells: ['', ...turned] },
          { name: '+ 1', cells: ['', ...Array<string>(width - 1).fill(''), 1] },
          {
            name: `= ${a - b < 0 ? '−' : ''}${Math.abs(a - b)}`,
            cells: ['', ...sum.sum],
            kind: 'result',
            testId: 'numbers-result',
          },
        ]}
      />
      <p className="text-sm text-ink-soft" data-testid="numbers-note">
        {sum.carryOut
          ? t('numbers.noBorrow')
          : t('numbers.borrow', { bits: inFours(sum.sum), value: b - a })}
      </p>
    </div>
  );
}

function Negative({ n, width }: { n: number; width: number }) {
  const { t } = useT();
  const { bits, inverted, result } = negative(n, width);
  return (
    <BitRows
      testId="numbers-negative-steps"
      rows={[
        { name: t('numbers.negative.write', { value: n }), cells: [...bits] },
        { name: t('numbers.negative.flip'), cells: [...inverted] },
        {
          name: t('numbers.negative.add'),
          cells: [...result],
          kind: 'result',
          testId: 'numbers-negative-result',
        },
      ]}
    />
  );
}

function Card({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <section
      className="min-w-0 space-y-4 rounded-xl border border-line bg-surface p-4"
      data-testid={testId}
    >
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Shown({ name, testId, children }: { name: string; testId: string; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg bg-sunk px-3 py-2">
      <dt className="text-sm text-ink-soft">{name}</dt>
      <dd className="font-mono text-lg font-bold break-words" data-testid={testId}>
        {children}
      </dd>
    </div>
  );
}

/** What is wrong with a field: in its place from the start, so that it is read out when it fills. */
function Wrong({ id, testId, children }: { id: string; testId: string; children: ReactNode }) {
  return (
    <p
      id={id}
      aria-live="polite"
      data-testid={testId}
      className="font-medium text-danger empty:hidden"
    >
      {children}
    </p>
  );
}

function Chips<T extends string | number>({
  label,
  options,
  chosen,
  onChoose,
  testId,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  chosen: T;
  onChoose: (value: T) => void;
  testId: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5" data-testid={testId}>
      {options.map(([value, name]) => (
        <button
          key={value}
          type="button"
          className="chip"
          data-testid={`${testId}-${value}`}
          aria-pressed={chosen === value}
          onClick={() => onChoose(value)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
