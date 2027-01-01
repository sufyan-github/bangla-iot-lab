import {
  SHEET_GATES,
  SHEET_WIDE_GATES,
  sheetGateOutput,
  type LogicSheet,
  type SheetGate,
} from '@banglalab/shared';
import { gateAlone, gateCount, gateFromNands, gateInputs } from '@banglalab/simulation';
import { useMemo, useState } from 'react';
import { useT } from '../i18n';
import { SheetDiagram } from './SheetDiagram';
import { Card, Chips } from './ui';

const LETTERS = ['A', 'B', 'C', 'D'];

/** The chip on the breadboard that has this gate; the lab has none for XNOR and the buffer. */
const CHIPS: Partial<Record<SheetGate, { chip: string; count: number }>> = {
  AND: { chip: '74HC08', count: 4 },
  OR: { chip: '74HC32', count: 4 },
  NOT: { chip: '74HC04', count: 6 },
  NAND: { chip: '74HC00', count: 4 },
  NOR: { chip: '74HC02', count: 4 },
  XOR: { chip: '74HC86', count: 4 },
};

/** The gate as an equation, in the way the equations page reads them. */
export function gateEquation(gate: SheetGate, inputs: number): string {
  const letters = LETTERS.slice(0, gateInputs(gate, inputs));
  const all = {
    AND: letters.join(''),
    OR: letters.join(' + '),
    XOR: letters.join(' ⊕ '),
  };
  switch (gate) {
    case 'BUF':
      return 'Y = A';
    case 'NOT':
      return "Y = A'";
    case 'NAND':
      return `Y = (${all.AND})'`;
    case 'NOR':
      return `Y = (${all.OR})'`;
    case 'XNOR':
      return `Y = (${all.XOR})'`;
    default:
      return `Y = ${all[gate]}`;
  }
}

/**
 * Gates (D-162), the second step of the logic lab: one gate at a time, with
 * switches and a lamp, its rule, truth table, a use from daily life, its chip,
 * and the same gate from NAND gates alone; then all eight side by side for the
 * same inputs. Drawn with the logic sheet's own symbols. The gate is in the
 * address, to come back to after opening an account.
 */
export function GatesTab({
  onOpenSheet,
  onEquation,
}: {
  onOpenSheet: (sheet: LogicSheet, name: string, address: string) => void;
  onEquation: (equation: string) => void;
}) {
  const { t, number } = useT();
  const [start] = useState(() => {
    const asked = new URLSearchParams(window.location.search);
    return {
      gate: SHEET_GATES.find((g) => g === asked.get('gate')) ?? 'AND',
      inputs: [2, 3, 4].find((n) => String(n) === asked.get('inputs')) ?? 2,
    };
  });
  const [gate, setGate] = useState<SheetGate>(start.gate);
  const [wide, setWide] = useState(start.inputs);
  const [on, setOn] = useState<string[]>(['A']);
  const [nand, setNand] = useState(false);

  const inputs = gateInputs(gate, wide);
  const letters = LETTERS.slice(0, inputs);
  const alone = useMemo(() => gateAlone(gate, inputs), [gate, inputs]);
  const nands = useMemo(() => gateFromNands(gate, inputs), [gate, inputs]);
  const levels = letters.map((l) => on.includes(l));
  const y = sheetGateOutput(gate, levels);
  const row = levels.reduce((sum, level) => sum * 2 + (level ? 1 : 0), 0);
  const chip = CHIPS[gate];
  const canBeWide = (SHEET_WIDE_GATES as readonly string[]).includes(gate);
  // All eight for the same switches: the wide ones take as many as this gate does (two at least).
  const shared = LETTERS.slice(0, Math.max(2, inputs));

  const open = (sheet: LogicSheet, name: string) =>
    onOpenSheet(sheet, name, `/logic?tab=gates&gate=${gate}&inputs=${wide}`);
  const flip = (letter: string) =>
    setOn(on.includes(letter) ? on.filter((l) => l !== letter) : [...on, letter]);
  const switches = (of: readonly string[], testId: string) =>
    of.map((letter) => (
      <button
        key={letter}
        type="button"
        data-testid={`${testId}-${letter}`}
        aria-pressed={on.includes(letter)}
        onClick={() => flip(letter)}
        className={`min-h-11 min-w-16 rounded-lg border px-3 font-mono font-bold ${
          on.includes(letter) ? 'border-amber bg-amber text-graphite' : 'border-line-strong'
        }`}
      >
        {letter}={on.includes(letter) ? 1 : 0}
      </button>
    ));

  return (
    <div className="space-y-5" data-testid="logic-gates-tab">
      <p className="text-ink-soft">{t('gates.intro')}</p>
      <Chips
        label={t('gates.which')}
        testId="gates-gate"
        options={SHEET_GATES.map((g) => [g, g])}
        chosen={gate}
        onChoose={setGate}
      />

      <Card title={t(`gates.name.${gate}`)} testId="gates-one">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-xl text-lg" data-testid="gates-rule">
            {t(`gates.rule.${gate}`)}
          </p>
          <p className="font-mono text-xl font-bold" data-testid="gates-equation">
            {gateEquation(gate, inputs)}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('gates.switches')}>
            {switches(letters, 'gates-switch')}
          </div>
          {canBeWide && (
            <Chips
              label={t('gates.inputs')}
              testId="gates-inputs"
              options={[2, 3, 4].map((n) => [n, t('gates.inputsCount', { count: number(n) })])}
              chosen={inputs}
              onChoose={setWide}
            />
          )}
        </div>
        <div className="grid items-center gap-5 md:grid-cols-2">
          <div className="min-w-0 space-y-3">
            <div className="mx-auto max-w-sm">
              <SheetDiagram
                sheet={alone}
                on={on}
                label={t(`gates.name.${gate}`)}
                testId="gates-diagram"
              />
            </div>
            <p aria-live="polite" className="font-semibold" data-testid="gates-output">
              {t(y ? 'gates.lit' : 'gates.dark')}
            </p>
          </div>
          <div className="min-w-0">
            <p className="mb-1 text-sm text-ink-soft">{t('gates.table')}</p>
            <table className="w-full text-center font-mono" data-testid="gates-table">
              <thead>
                <tr className="border-b border-line-strong text-sm text-ink-soft">
                  {[...letters, 'Y'].map((name) => (
                    <th key={name} scope="col" className="py-1">
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: 1 << inputs }, (_, r) => {
                  const values = letters.map((_, i) => ((r >> (inputs - 1 - i)) & 1) === 1);
                  return (
                    <tr
                      key={r}
                      data-now={r === row}
                      className={r === row ? 'bg-amber-soft font-bold' : 'border-b border-line'}
                    >
                      {[...values, sheetGateOutput(gate, values)].map((value, i) => (
                        <td key={i} className="py-1">
                          {value ? 1 : 0}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-secondary"
            data-testid="gates-to-equation"
            onClick={() => onEquation(gateEquation(gate, inputs))}
          >
            {t('gates.toEquation')}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            data-testid="gates-to-sheet"
            onClick={() => open(alone, t(`gates.name.${gate}`))}
          >
            {t('gates.toSheet')}
          </button>
        </div>
      </Card>

      <div className="grid items-start gap-5 md:grid-cols-2">
        <Card title={t('gates.life')} testId="gates-life">
          <p>{t(`gates.life.${gate}`)}</p>
        </Card>
        <Card title={t('gates.chip')} testId="gates-chip">
          <p>
            {chip
              ? t('gates.chipHas', { ...chip, count: number(chip.count), gate })
              : t(gate === 'BUF' ? 'gates.chipBUF' : 'gates.chipXNOR')}
          </p>
          {inputs > 2 && <p className="text-sm text-ink-soft">{t('gates.chipTwo')}</p>}
        </Card>
      </div>

      {gate !== 'NAND' && (
        <Card title={t('gates.nand')} testId="gates-nand">
          <p data-testid="gates-nand-count">
            {t('gates.nandCount', { count: number(gateCount(nands)), gate })}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-secondary"
              aria-expanded={nand}
              data-testid="gates-nand-show"
              onClick={() => setNand(!nand)}
            >
              {t(nand ? 'gates.nandHide' : 'gates.nandShow')}
            </button>
            {nand && (
              <button
                type="button"
                className="btn btn-secondary"
                data-testid="gates-nand-sheet"
                onClick={() => open(nands, t('gates.nandName', { gate }))}
              >
                {t('gates.toSheet')}
              </button>
            )}
          </div>
          {nand && (
            <SheetDiagram
              sheet={nands}
              on={on}
              label={t('gates.nandName', { gate })}
              testId="gates-nand-diagram"
            />
          )}
        </Card>
      )}

      <Card title={t('gates.all')} testId="gates-all">
        <p className="text-sm text-ink-soft">{t('gates.allAbout')}</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('gates.switches')}>
          {switches(shared, 'gates-all-switch')}
        </div>
        <div className="grid grid-cols-4 gap-2 lg:grid-cols-8">
          {SHEET_GATES.map((g) => {
            const value = sheetGateOutput(
              g,
              shared.slice(0, gateInputs(g, shared.length)).map((l) => on.includes(l)),
            );
            return (
              <button
                key={g}
                type="button"
                data-testid={`gates-all-${g}`}
                data-value={value ? 1 : 0}
                onClick={() => setGate(g)}
                className={`rounded-lg border-2 py-2 text-center font-mono ${
                  value ? 'bg-amber text-graphite' : 'bg-sunk'
                } ${g === gate ? 'border-ink' : 'border-transparent'}`}
              >
                <span className="block text-xs">{g}</span>
                <span className="block text-xl font-bold">{value ? 1 : 0}</span>
              </button>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
