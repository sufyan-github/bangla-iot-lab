import { emptyCircuit, emptySheet, type LogicSheet } from '@banglalab/shared';
import { LESSONS, type Lesson } from '@banglalab/lessons';
import {
  circuitFromExpression,
  circuitFromTable,
  expressionValue,
  gateCount,
  parseExpression,
  simplestSum,
  simplestTerms,
  simplifySteps,
} from '@banglalab/simulation';
import { Suspense, lazy, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { track } from '../account/usage';
import { needsAccount, useVisitor } from '../account/visitor';
import { useT } from '../i18n';
import { KMap } from '../lab/KMap';
import { useAutosave, useProject } from '../lab/project-hooks';
import { useLab } from '../lab/store';
import { lessonProjects, startLesson } from '../lessons/start';
import { PageBand } from '../shell/PageBand';
import { useHashScroll } from '../shell/useHashScroll';
import { ShareButton } from '../share/ShareButton';
import { projectStore } from '../storage/projects';
import { useMyProjects } from '../storage/useMyProjects';
import { DevicesTab } from './DevicesTab';
import { FromTable } from './FromTable';
import { GatesTab } from './GatesTab';
import { NumbersTab } from './NumbersTab';
import { PracticeTab } from './PracticeTab';
import { PuzzleTab } from './PuzzleTab';
import { SheetDiagram } from './SheetDiagram';
import { StartTab } from './StartTab';
import { Steps } from './Steps';
import { Card, Chips, useChosenInSight } from './ui';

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

/** The first tab: an equation in, its table, simplest form and circuits out. */
function EquationTab({
  onOpenSheet,
}: {
  onOpenSheet: (sheet: LogicSheet, name: string, equation: string) => void;
}) {
  const { t, number } = useT();
  // ?eq= brings an equation back, as after opening an account from here (D-150).
  const [first] = useState(
    () => new URLSearchParams(window.location.search).get('eq')?.slice(0, 200) || EXAMPLES[0]!,
  );
  const [text, setText] = useState(first);
  const [shown, setShown] = useState(first);
  const [practice, setPractice] = useState(false);
  const [guesses, setGuesses] = useState<(boolean | null)[]>([]);
  const [checked, setChecked] = useState(false);
  const [showSimple, setShowSimple] = useState(false);
  const [nand, setNand] = useState(false);
  const [on, setOn] = useState<string[]>([]);
  const [way, setWay] = useState<'write' | 'table'>(() =>
    new URLSearchParams(window.location.search).get('way') === 'table' ? 'table' : 'write',
  );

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

  const rowValues = (row: number) =>
    result!.letters.map((l, i) => `${l}=${(row >> (result!.inputs - 1 - i)) & 1}`).join(', ');
  const wrong =
    checked && result ? result.outputs.flatMap((y, row) => (guesses[row] === y ? [] : [row])) : [];
  const originalGates = result?.original ? gateCount(result.original) : 0;
  const simpleGates = simple ? gateCount(simple) : 0;

  const ways = (
    <Chips
      label={t('logic.way')}
      testId="logic-way"
      options={[
        ['write', t('logic.way.write')],
        ['table', t('logic.way.table')],
      ]}
      chosen={way}
      onChoose={setWay}
    />
  );
  if (way === 'table')
    return (
      <div className="space-y-6" data-testid="logic-equation-tab">
        {ways}
        <FromTable
          onUse={(equation) => {
            show(equation);
            setWay('write');
          }}
        />
      </div>
    );

  return (
    <div className="space-y-6" data-testid="logic-equation-tab">
      {ways}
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

          <StepByStep key={shown} given={shown} />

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
                      on.includes(l) ? 'border-amber bg-amber text-graphite' : 'border-line-strong'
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
                  onClick={() => onOpenSheet(result.original!, shown, shown)}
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
                    onClick={() => onOpenSheet(simple, `Y = ${result.simplest}`, shown)}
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
  );
}

// The lab's own logic sheet editor, loaded when its tab is first opened.
const SheetView = lazy(() => import('../lab/SheetView').then((m) => ({ default: m.SheetView })));

const TABS = [
  'start',
  'numbers',
  'gates',
  'puzzle',
  'equation',
  'devices',
  'sheet',
  'practice',
  'mine',
] as const;
type Tab = (typeof TABS)[number];
/** Tabs anyone may use; the others are someone's own work. */
const OPEN_TABS: readonly Tab[] = [
  'start',
  'numbers',
  'gates',
  'puzzle',
  'equation',
  'devices',
  'practice',
];

/** The equation made smaller by the laws, one step at a time as the student asks (D-163). */
function StepByStep({ given }: { given: string }) {
  const { t } = useT();
  const steps = useMemo(() => simplifySteps(given), [given]);
  const [open, setOpen] = useState(0);
  if (!steps) return null;
  const written = given.includes('=') ? given.slice(given.indexOf('=') + 1).trim() : given;
  const done = open >= steps.length;
  return (
    <Card title={t('simplify.title')} testId="logic-steps">
      <p className="text-sm text-ink-soft">
        {t(steps.length === 0 ? 'simplify.none' : 'simplify.about')}
      </p>
      <div aria-live="polite">
        <Steps given={written} steps={steps.slice(0, open)} />
      </div>
      {steps.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {done ? (
            <p className="font-semibold text-ok" data-testid="simplify-done">
              {t('simplify.done')}
            </p>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-primary px-5"
                data-testid="simplify-next"
                onClick={() => setOpen(open + 1)}
              >
                {t('simplify.next')}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                data-testid="simplify-all"
                onClick={() => setOpen(steps.length)}
              >
                {t('simplify.allSteps')}
              </button>
            </>
          )}
          {open > 0 && (
            <button
              type="button"
              className="btn btn-secondary"
              data-testid="simplify-again"
              onClick={() => setOpen(0)}
            >
              {t('simplify.again')}
            </button>
          )}
        </div>
      )}
    </Card>
  );
}

/** Lessons of the digital logic track, as the lessons page groups them. */
const LOGIC_LESSONS: readonly Lesson[] = LESSONS.filter(
  (lesson) =>
    lesson.sheet === true ||
    lesson.parts.some((id) => /^(74hc|cd4511|seven-segment|clock-555)/.test(id)),
);

/**
 * The digital logic lab (D-147, D-148), in tabs: a way in for each level and
 * gate puzzles (D-166); numbers (D-161); gates (D-162); from an equation; digital devices (D-167);
 * practice (D-163); the logic sheet itself, the same editor as the lab's, on a circuit of its own;
 * and the student's logic circuits with the logic lessons. The tab and the
 * circuit are in the address (?tab=sheet&p=…), so a page reload or a link
 * comes back to the same place.
 */
export function LogicLabPage() {
  const { t, locale } = useT();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const asked: Tab =
    TABS.find((x) => x === params.get('tab')) ??
    // An equation brought in the address, as after opening an account from its tab.
    (params.has('eq') ? 'equation' : 'start');
  // A level's path leads to one card of a page.
  useHashScroll();
  const projectId = params.get('p') ?? undefined;
  const visitor = useVisitor();
  // The sheet and the saved circuits are work: a visitor stays with the rest.
  const tab: Tab = visitor && !OPEN_TABS.includes(asked) ? 'start' : asked;
  const row = useChosenInSight<HTMLDivElement>(tab);
  const go = (next: Tab, id = projectId) => setParams(id ? { tab: next, p: id } : { tab: next });

  /** A circuit of its own for the sheet: from the equation tab, or blank. */
  const newSheet = async (sheet: LogicSheet, name: string) => {
    const project = await projectStore.create({
      name,
      circuit: emptyCircuit(),
      programs: {},
      sheet,
    });
    track('circuit-made', 'logic-lab');
    go('sheet', project.id);
  };

  return (
    <main className="flex-1" data-testid="logic-lab">
      <PageBand slim title={t('logic.title')} width="max-w-6xl" />
      <div className="mx-auto w-full max-w-6xl space-y-5 px-4 py-4">
        <div
          ref={row}
          role="tablist"
          aria-label={t('logic.title')}
          className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-sunk p-1 sm:flex-wrap"
        >
          {TABS.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              data-testid={`logic-tab-${id}`}
              onClick={() => {
                if (OPEN_TABS.includes(id) || !needsAccount('sheet', `/logic?tab=${id}`)) go(id);
              }}
              className={`min-h-10 rounded-lg px-4 text-sm font-semibold whitespace-nowrap ${
                tab === id ? 'bg-surface text-ink shadow-sm' : 'text-ink-soft hover:text-ink'
              }`}
            >
              {t(`logic.tab.${id}`)}
            </button>
          ))}
        </div>
        {tab === 'start' && (
          <StartTab
            onGo={(to) => {
              // The sheet is work of one's own, and asks for an account.
              if (!to.includes('tab=sheet') || !needsAccount('sheet', to)) navigate(to);
            }}
          />
        )}
        {tab === 'puzzle' && (
          <PuzzleTab
            onOpenSheet={(sheet, name, address) => {
              if (!needsAccount('sheet', address)) void newSheet(sheet, name);
            }}
          />
        )}
        {tab === 'numbers' && (
          <NumbersTab
            onOpenSheet={(sheet, name, address) => {
              if (!needsAccount('sheet', address)) void newSheet(sheet, name);
            }}
          />
        )}
        {tab === 'gates' && (
          <GatesTab
            onOpenSheet={(sheet, name, address) => {
              if (!needsAccount('sheet', address)) void newSheet(sheet, name);
            }}
            onEquation={(eq) => setParams({ tab: 'equation', eq })}
          />
        )}
        {tab === 'equation' && (
          <EquationTab
            onOpenSheet={(sheet, name, equation) => {
              if (!needsAccount('sheet', `/logic?eq=${encodeURIComponent(equation)}`))
                void newSheet(sheet, name);
            }}
          />
        )}
        {tab === 'devices' && (
          <DevicesTab
            // A link from the practice page names a device.
            key={params.get('device')}
            onOpenSheet={(sheet, name, address) => {
              if (!needsAccount('sheet', address)) void newSheet(sheet, name);
            }}
          />
        )}
        {tab === 'sheet' &&
          (projectId ? (
            <SheetTab
              key={projectId}
              projectId={projectId}
              onNew={() => void newSheet(emptySheet(), t('logic.untitled'))}
            />
          ) : (
            <div className="space-y-4 rounded-xl border border-line bg-surface p-6 text-center">
              <p className="text-ink-soft">{t('logic.sheetEmpty')}</p>
              <div className="flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  className="btn btn-primary px-5"
                  data-testid="logic-new-sheet"
                  onClick={() => void newSheet(emptySheet(), t('logic.untitled'))}
                >
                  {t('logic.newSheet')}
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => go('mine')}>
                  {t('logic.tab.mine')}
                </button>
              </div>
            </div>
          ))}
        {tab === 'practice' && <PracticeTab />}
        {tab === 'mine' && (
          <MineTab
            onOpen={(id) => go('sheet', id)}
            onLesson={(projectIdOfLesson) => navigate(`/lab/${projectIdOfLesson}`)}
            locale={locale}
          />
        )}
      </div>
    </main>
  );
}

/**
 * The lab's own logic sheet, on one circuit, opened and saved as the lab does:
 * to the device at once and to the account by itself (D-146).
 */
function SheetTab({ projectId, onNew }: { projectId: string; onNew: () => void }) {
  const { t } = useT();
  const status = useProject(projectId);
  useAutosave(status === 'ready');
  const name = useLab((s) => s.name);
  const setName = useLab((s) => s.setName);
  const saveState = useLab((s) => s.saveState);
  if (status === 'loading') return <p className="text-ink-soft">{t('account.loading')}</p>;
  if (status === 'missing') return <p className="text-danger">{t('logic.missing')}</p>;
  return (
    <section className="space-y-3" data-testid="logic-sheet-tab">
      <div className="flex flex-wrap items-center gap-3">
        <input
          aria-label={t('logic.sheetName')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={80}
          className="field min-w-0 flex-[1_1_14rem] font-semibold"
        />
        <span className="text-sm text-ink-soft" data-testid="logic-save-state">
          {saveState === 'saving'
            ? t('logic.saving')
            : saveState === 'error'
              ? t('logic.saveError')
              : t('logic.saved')}
        </span>
        <button type="button" className="btn btn-secondary" onClick={onNew}>
          {t('logic.newSheet')}
        </button>
        <ShareButton projectId={projectId} className="btn btn-secondary" />
        <Link to={`/lab/${projectId}?view=sheet`} className="btn btn-secondary">
          {t('logic.openInLab')}
        </Link>
      </div>
      <Suspense fallback={<p className="text-ink-soft">{t('account.loading')}</p>}>
        <SheetView />
      </Suspense>
    </section>
  );
}

/** The student's circuits with something on the logic sheet, and the logic lessons. */
function MineTab({
  onOpen,
  onLesson,
  locale,
}: {
  onOpen: (id: string) => void;
  onLesson: (projectId: string) => void;
  locale: 'bn' | 'en';
}) {
  const { t, relativeTime, number } = useT();
  const projects = useMyProjects();
  const mine = (projects.data ?? []).filter(
    (p) => !p.lesson && (p.sheet?.elements.length ?? 0) > 0,
  );
  const latest = lessonProjects(projects.data ?? []);
  return (
    <div className="space-y-8" data-testid="logic-mine-tab">
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{t('logic.mine')}</h2>
        {mine.length === 0 ? (
          <p className="text-ink-soft">{t('logic.mineEmpty')}</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {mine.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  data-testid="logic-mine-item"
                  onClick={() => onOpen(p.id)}
                  className="w-full rounded-xl border border-line bg-surface p-4 text-left hover:border-line-strong"
                >
                  <span className="block font-semibold">{p.name}</span>
                  <span className="text-sm text-ink-soft">
                    {t('logic.mineMeta', {
                      gates: number(p.sheet!.elements.length),
                      when: relativeTime(p.updatedAt),
                    })}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{t('lessons.track.logic')}</h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {LOGIC_LESSONS.map((lesson) => {
            const started = latest.get(lesson.id);
            return (
              <li key={lesson.id}>
                <button
                  type="button"
                  data-testid="logic-lesson"
                  onClick={async () =>
                    onLesson(started?.id ?? (await startLesson(lesson, lesson.title[locale])).id)
                  }
                  className="w-full rounded-xl border border-line bg-surface p-4 text-left hover:border-line-strong"
                >
                  <span className="block font-semibold">{lesson.title[locale]}</span>
                  <span className="text-sm text-ink-soft">
                    {started ? t('logic.lessonContinue') : t('logic.lessonStart')}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
