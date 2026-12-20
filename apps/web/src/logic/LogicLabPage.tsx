import { emptyCircuit, type LogicSheet } from '@banglalab/shared';
import {
  circuitFromExpression,
  circuitFromTable,
  expressionValue,
  gateCount,
  parseExpression,
  simplestSum,
  simplestTerms,
} from '@banglalab/simulation';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { track } from '../account/usage';
import { useT } from '../i18n';
import { KMap } from '../lab/KMap';
import { PageBand } from '../shell/PageBand';
import { projectStore } from '../storage/projects';
import { SheetDiagram } from './SheetDiagram';

/**
 * The digital logic lab (D-147): a Boolean equation in, and out of it its
 * truth table (which the student may fill in and have checked), its simplest
 * form, the circuit exactly as the equation is written, drawn with the logic
 * sheet's own gate symbols, and, on request, the circuit of the simplest form.
 * Either circuit opens on the logic sheet to be run and changed.
 */
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const EXAMPLES = [
  "Y = A'B + AB' + AB",
  "Y = A'B + AB'",
  'Y = (A + B)(A + C)',
  "Y = A'B'C + A'BC + AB'C + ABC",
  'Y = A ⊕ B ⊕ C',
  "Y = (AB)' + C",
];

export function LogicLabPage() {
  const { t, number } = useT();
  const navigate = useNavigate();
  const [text, setText] = useState(EXAMPLES[0]!);
  const [shown, setShown] = useState(EXAMPLES[0]!);
  const [practice, setPractice] = useState(false);
  const [guesses, setGuesses] = useState<(boolean | null)[]>([]);
  const [checked, setChecked] = useState(false);
  const [showSimple, setShowSimple] = useState(false);
  const [nand, setNand] = useState(false);
  const [on, setOn] = useState<string[]>([]);

  const result = useMemo(() => {
    const parsed = parseExpression(shown);
    if (!parsed) return null;
    const { tree, inputs } = parsed;
    const outputs = Array.from({ length: 1 << inputs }, (_, row) =>
      expressionValue(tree, inputs, row),
    );
    return {
      inputs,
      outputs,
      letters: LETTERS.slice(0, inputs),
      simplest: simplestSum(inputs, outputs),
      terms: simplestTerms(inputs, outputs),
      original: circuitFromExpression(shown),
    };
  }, [shown]);
  const simple = useMemo(
    () =>
      result
        ? circuitFromTable({ inputs: result.inputs, outputs: result.outputs }, { nand })
        : null,
    [result, nand],
  );

  const show = (value: string) => {
    setText(value);
    setShown(value);
    setGuesses([]);
    setChecked(false);
    setShowSimple(false);
    setOn([]);
  };

  const openOnSheet = async (sheet: LogicSheet, name: string) => {
    const project = await projectStore.create({
      name,
      circuit: emptyCircuit(),
      programs: {},
      sheet,
    });
    track('circuit-made', 'logic-lab');
    navigate(`/lab/${project.id}?view=sheet`);
  };

  const rowValues = (row: number) =>
    result!.letters.map((l, i) => `${l}=${(row >> (result!.inputs - 1 - i)) & 1}`).join(', ');
  const wrong =
    checked && result ? result.outputs.flatMap((y, row) => (guesses[row] === y ? [] : [row])) : [];
  const originalGates = result?.original ? gateCount(result.original) : 0;
  const simpleGates = simple ? gateCount(simple) : 0;

  return (
    <main className="flex-1" data-testid="logic-lab">
      <PageBand title={t('logic.title')} intro={t('logic.intro')} width="max-w-5xl" />
      <div className="mx-auto w-full max-w-5xl space-y-6 px-4 py-6">
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            show(text);
          }}
        >
          <label className="block">
            <span className="mb-1 block text-sm text-ink-soft">{t('logic.equation')}</span>
            <div className="flex flex-wrap gap-2">
              <input
                data-testid="logic-equation"
                value={text}
                onChange={(e) => setText(e.target.value)}
                spellCheck={false}
                autoCapitalize="characters"
                className="field min-w-0 flex-[1_1_18rem] font-mono text-lg"
              />
              <button type="submit" className="btn btn-primary px-5" data-testid="logic-show">
                {t('logic.show')}
              </button>
            </div>
          </label>
          <p className="text-sm text-ink-soft">{t('logic.equationHelp')}</p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-ink-soft">{t('logic.examples')}</span>
            {EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                className="rounded-full border border-line px-3 py-1 font-mono text-sm hover:bg-sunk"
                onClick={() => show(example)}
              >
                {example.replace(/^Y = /, '')}
              </button>
            ))}
          </div>
        </form>

        {!result ? (
          <p role="alert" className="font-medium text-danger" data-testid="logic-error">
            {t('logic.cantRead')}
          </p>
        ) : (
          <>
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
              {/* The truth table, to read, or to fill in and have checked. */}
              <section className="space-y-3 rounded-xl border border-line bg-surface p-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-lg font-semibold">{t('logic.table')}</h2>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      data-testid="logic-practice"
                      checked={practice}
                      onChange={(e) => {
                        setPractice(e.target.checked);
                        setGuesses([]);
                        setChecked(false);
                      }}
                    />
                    {t('logic.practice')}
                  </label>
                </div>
                {practice && <p className="text-sm text-ink-soft">{t('logic.practiceAbout')}</p>}
                <div className="max-h-[28rem] overflow-y-auto">
                  <table className="w-full text-center font-mono" data-testid="logic-table">
                    <thead className="sticky top-0 bg-surface text-ink-soft">
                      <tr>
                        {result.letters.map((l) => (
                          <th key={l} className="px-2 py-1">
                            {l}
                          </th>
                        ))}
                        <th className="px-2 py-1">Y</th>
                        {checked && <th />}
                      </tr>
                    </thead>
                    <tbody>
                      {result.outputs.map((y, row) => (
                        <tr
                          key={row}
                          className={`border-t border-line ${wrong.includes(row) ? 'bg-danger-soft' : ''}`}
                        >
                          {result.letters.map((l, i) => (
                            <td key={l} className="px-2 py-1">
                              {(row >> (result.inputs - 1 - i)) & 1}
                            </td>
                          ))}
                          <td className="px-2 py-1">
                            {practice ? (
                              <button
                                type="button"
                                data-testid="logic-guess"
                                className="w-10 rounded border border-line-strong py-0.5 font-bold"
                                onClick={() => {
                                  const next = [...guesses];
                                  // Empty, then 0, then 1, then 0 again.
                                  next[row] =
                                    next[row] === undefined || next[row] === null
                                      ? false
                                      : !next[row];
                                  setGuesses(next);
                                  setChecked(false);
                                }}
                              >
                                {guesses[row] === undefined || guesses[row] === null
                                  ? '?'
                                  : guesses[row]
                                    ? 1
                                    : 0}
                              </button>
                            ) : (
                              <span className="font-bold">{y ? 1 : 0}</span>
                            )}
                          </td>
                          {checked && (
                            <td className={wrong.includes(row) ? 'text-danger' : 'text-ok'}>
                              {wrong.includes(row) ? '✗' : '✓'}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {practice && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      data-testid="logic-check"
                      className="btn btn-secondary w-full"
                      onClick={() => setChecked(true)}
                    >
                      {t('logic.check')}
                    </button>
                    {checked && (
                      <div role="status" data-testid="logic-verdict" className="space-y-1 text-sm">
                        {wrong.length === 0 ? (
                          <p className="font-semibold text-ok">{t('logic.allRight')}</p>
                        ) : (
                          <>
                            <p className="font-semibold text-danger">
                              {t('logic.someWrong', { count: number(wrong.length) })}
                            </p>
                            {wrong.slice(0, 4).map((row) => (
                              <p key={row} className="text-danger">
                                {t('logic.rowWrong', {
                                  values: rowValues(row),
                                  y: result.outputs[row] ? 1 : 0,
                                })}
                              </p>
                            ))}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* The simplest form, and its K-map when it has two to four inputs. */}
              <section className="space-y-3 rounded-xl border border-line bg-surface p-4">
                <h2 className="text-lg font-semibold">{t('logic.simple')}</h2>
                <p className="text-sm text-ink-soft">{t('logic.written')}</p>
                <p className="font-mono text-lg">{shown}</p>
                <p className="text-sm text-ink-soft">{t('logic.simpleIs')}</p>
                <p className="font-mono text-2xl font-bold text-ok" data-testid="logic-simplest">
                  Y = {result.simplest}
                </p>
                {result.original && simple && (
                  <p className="text-sm text-ink-soft" data-testid="logic-gates">
                    {simpleGates < originalGates
                      ? t('logic.gates', { from: number(originalGates), to: number(simpleGates) })
                      : t('logic.alreadySimple')}
                  </p>
                )}
                {result.inputs >= 2 && result.inputs <= 4 && (
                  <KMap inputs={result.inputs} outputs={result.outputs} terms={result.terms} />
                )}
              </section>
            </div>

            {/* Switches for both diagrams: the student sets A, B… and watches the gates. */}
            <section className="space-y-3 rounded-xl border border-line bg-surface p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">{t('logic.diagram')}</h2>
                <div className="flex flex-wrap items-center gap-2" data-testid="logic-switches">
                  <span className="text-sm text-ink-soft">{t('logic.switches')}</span>
                  {result.letters.map((l) => (
                    <button
                      key={l}
                      type="button"
                      aria-pressed={on.includes(l)}
                      className={`w-12 rounded-lg border py-1 font-mono font-bold ${
                        on.includes(l)
                          ? 'border-amber bg-amber text-graphite'
                          : 'border-line-strong'
                      }`}
                      onClick={() => setOn(on.includes(l) ? on.filter((x) => x !== l) : [...on, l])}
                    >
                      {l}={on.includes(l) ? 1 : 0}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-sm text-ink-soft">{t('logic.diagramAbout')}</p>
              {result.original ? (
                <SheetDiagram
                  sheet={result.original}
                  on={on}
                  label={t('logic.diagram')}
                  testId="logic-original"
                />
              ) : (
                <p className="text-danger">{t('logic.tooBig')}</p>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="logic-show-simple"
                  className="btn btn-primary px-5"
                  onClick={() => setShowSimple(!showSimple)}
                >
                  {showSimple ? t('logic.hideSimple') : t('logic.showSimple')}
                </button>
                {result.original && (
                  <button
                    type="button"
                    data-testid="logic-open-original"
                    className="btn btn-secondary"
                    onClick={() => void openOnSheet(result.original!, shown)}
                  >
                    {t('logic.openSheet')}
                  </button>
                )}
              </div>
            </section>

            {showSimple && (
              <section
                className="space-y-3 rounded-xl border border-line bg-surface p-4"
                data-testid="logic-simple-section"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-lg font-semibold">
                    {t('logic.simpleDiagram')}:{' '}
                    <span className="font-mono">Y = {result.simplest}</span>
                  </h2>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={nand}
                      onChange={(e) => setNand(e.target.checked)}
                      data-testid="logic-nand"
                    />
                    {t('logic.nand')}
                  </label>
                </div>
                {simple ? (
                  <>
                    <SheetDiagram
                      sheet={simple}
                      on={on}
                      label={t('logic.simpleDiagram')}
                      testId="logic-simple"
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      data-testid="logic-open-simple"
                      onClick={() => void openOnSheet(simple, `Y = ${result.simplest}`)}
                    >
                      {t('logic.openSheet')}
                    </button>
                  </>
                ) : (
                  <p className="text-danger">{t('logic.tooBig')}</p>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
