import {
  MAX_OBSERVATION_COLUMNS,
  MAX_OBSERVATION_NOTE,
  MAX_OBSERVATION_ROWS,
  isReadingColumn,
  splitColumn,
  type ObservationTable,
} from '@banglalab/shared';
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { useT } from '../i18n';
import { element, printSheet } from '../print';
import { downloadText, toCsv } from './csv';
import { columnsOf, inUnit, measureOf, tableRows, withReading } from './observations';
import { useLab } from './store';

/** How often the timer may add a row, in seconds of the lab's time. */
const EVERY = [1, 2, 5, 10, 30] as const;

/**
 * The timer that adds rows by itself: off, or every so many seconds. It runs
 * while the lab is open, whichever tab is showing, and is not kept with the project.
 */
export const useAutoReadings = create<{ every: number | null }>(() => ({ every: null }));

/** When the timer last added a row; a new interval counts on from it. */
let lastAuto = -Infinity;
/** Switches the timer on (every so many seconds) or off (null). */
function setAuto(every: number | null) {
  if (useAutoReadings.getState().every === null) lastAuto = -Infinity;
  useAutoReadings.setState({ every });
}

const change = (edit: (table: ObservationTable) => ObservationTable) => {
  const { observations, setObservations } = useLab.getState();
  setObservations(edit(observations));
};

/** When the circuit was last switched on, by the page's clock. */
let switchedOnAt = 0;
useLab.subscribe((state, before) => {
  if (state.running && !before.running) switchedOnAt = performance.now();
});

/**
 * The time a row is taken at, in milliseconds since the circuit was switched
 * on. A circuit that changes over time has the lab's own clock, which stops
 * when it is paused and slows when it cannot keep up; a steady circuit has
 * none, so the page's clock counts for it. Stopped, it is 0.
 */
function measuredTime(): number {
  const { running, timeDependent, labTimeMs } = useLab.getState();
  if (!running) return 0;
  return timeDependent ? labTimeMs : performance.now() - switchedOnAt;
}

/** Adds a row now, from the circuit as it is. */
function takeReading(auto = false) {
  const { circuit, result } = useLab.getState();
  change((table) => withReading(table, circuit, result, measuredTime(), auto));
}

/** How often the timer looks at the time, in milliseconds of the page's clock. */
const LOOK_EVERY = 200;

/**
 * Adds a row every so often while the circuit runs, by the time rows are
 * taken at (`measuredTime`), so a paused or slowed circuit is measured as it
 * would be on the bench. The first row is taken as the timer is switched on.
 */
export function useAutoReadingsTimer(): void {
  const every = useAutoReadings((s) => s.every);
  useEffect(() => {
    if (every === null) return;
    const tick = () => {
      const { running, paused, result, observations } = useLab.getState();
      // Switched on, the circuit has no values until its first measurement arrives.
      if (!running || paused || !result) return;
      if (observations.rows.length >= MAX_OBSERVATION_ROWS) {
        useAutoReadings.setState({ every: null });
        return;
      }
      const now = measuredTime();
      // The circuit was switched on again: its time starts from zero.
      if (now < lastAuto) lastAuto = -Infinity;
      if (now - lastAuto >= every * 1000) {
        lastAuto = now;
        takeReading(true);
      }
    };
    tick();
    const timer = window.setInterval(tick, LOOK_EVERY);
    return () => window.clearInterval(timer);
  }, [every]);
}

/** A column's heading: the part, what is measured, and the unit for the whole column. */
function useHeading() {
  const { t } = useT();
  return (column: string) => {
    const { part } = splitColumn(column);
    const measure = measureOf(column);
    const label = measure ? t(measure.label) : splitColumn(column).what;
    return { part, label, unit: measure?.unit ?? '' };
  };
}

/**
 * The observation table (D-120): what the student measured, a row at a time,
 * as in a practical notebook. Columns are chosen from the parts' readings and
 * settings; rows come from "Take a reading" or from the timer, and each can
 * have a note. It is saved with the project, and can be downloaded or printed.
 */
export function ObservationsPanel() {
  const table = useLab((s) => s.observations);
  const circuit = useLab((s) => s.circuit);
  /** The circuit has been measured: it is running, and its first values have arrived. */
  const measured = useLab((s) => s.result !== null);
  const name = useLab((s) => s.name);
  const every = useAutoReadings((s) => s.every);
  const { t, number, locale } = useT();
  const heading = useHeading();
  const [choosing, setChoosing] = useState(table.columns.length === 0);

  const present = new Set(circuit.components.map((c) => c.id));
  const parts = circuit.components.filter((c) => columnsOf(c).length > 0);
  const gone = table.columns.filter((column) => !present.has(splitColumn(column).part));
  const full = table.columns.length >= MAX_OBSERVATION_COLUMNS;
  const rowsFull = table.rows.length >= MAX_OBSERVATION_ROWS;

  const toggleColumn = (column: string) =>
    change((current) =>
      current.columns.includes(column)
        ? { ...current, columns: current.columns.filter((c) => c !== column) }
        : current.columns.length >= MAX_OBSERVATION_COLUMNS
          ? current
          : { ...current, columns: [...current.columns, column] },
    );

  const shown = (column: string, value: number | null | undefined) => {
    const scaled = inUnit(column, value);
    if (scaled === null) return '—';
    if (measureOf(column)?.yesNo) return t(scaled ? 'observe.yes' : 'observe.no');
    return number(scaled);
  };
  const headingText = (column: string) => {
    const { part, label, unit } = heading(column);
    return `${part} ${label}${unit ? ` (${unit})` : ''}`;
  };

  const download = () => {
    const header = [
      t('observe.serial'),
      `${t('observe.time')} (s)`,
      ...table.columns.map(headingText),
      t('observe.note'),
    ];
    const file = `${(name || 'lab').replace(/[\\/:*?"<>|]+/g, ' ').trim()} - ${t('observe.title')}.csv`;
    downloadText(file, toCsv(header, tableRows(table)));
  };

  const print = () => {
    const sheet = element('section');
    sheet.append(element('h1', t('observe.title')));
    const date = new Date().toLocaleDateString(locale === 'en' ? 'en-GB' : 'bn-BD');
    sheet.append(element('p', `${name} — ${t('observe.date', { date })}`, 'print-meta'));
    const grid = element('table');
    const head = element('tr');
    for (const text of [
      t('observe.serial'),
      `${t('observe.time')} (s)`,
      ...table.columns.map(headingText),
      t('observe.note'),
    ]) {
      head.append(element('th', text));
    }
    const thead = element('thead');
    thead.append(head);
    grid.append(thead);
    const body = element('tbody');
    table.rows.forEach((row, index) => {
      const line = element('tr');
      line.append(element('td', number(index + 1)));
      line.append(element('td', number(Number((row.at / 1000).toFixed(1)), 6)));
      for (const column of table.columns)
        line.append(element('td', shown(column, row.values[column])));
      line.append(element('td', row.note ?? '', 'print-note'));
      body.append(line);
    });
    grid.append(body);
    sheet.append(grid);
    printSheet(sheet);
  };

  return (
    <section className="border-b border-line px-4 py-4" data-testid="observations">
      <h2 className="mb-1 text-base font-semibold text-ink">{t('observe.title')}</h2>
      {table.rows.length === 0 && (
        <p className="mb-3 text-sm text-ink-soft">{t('observe.intro')}</p>
      )}

      <button
        type="button"
        data-testid="observe-choose"
        aria-expanded={choosing}
        onClick={() => setChoosing(!choosing)}
        className="btn btn-secondary mb-3 w-full justify-between"
      >
        <span>{t('observe.choose')}</span>
        <span className="text-sm text-ink-soft tabular-nums">
          {number(table.columns.length)}/{number(MAX_OBSERVATION_COLUMNS)}
        </span>
      </button>

      {choosing && (
        <div className="mb-4 space-y-3 rounded-xl bg-paper p-3" data-testid="observe-columns">
          {full && (
            <p className="text-sm text-ink-soft">
              {t('observe.full', { count: number(MAX_OBSERVATION_COLUMNS) })}
            </p>
          )}
          {parts.map((part) => (
            <div key={part.id}>
              <p className="mb-1.5 text-sm font-semibold">
                {part.id}{' '}
                <span className="font-normal text-ink-soft">{t(`part.${part.type}`)}</span>
              </p>
              <div className="flex flex-wrap gap-1.5">
                {columnsOf(part).map((column) => {
                  const chosen = table.columns.includes(column);
                  const { label, unit } = heading(column);
                  return (
                    <button
                      key={column}
                      type="button"
                      data-testid={`observe-col-${column}`}
                      aria-pressed={chosen}
                      disabled={!chosen && full}
                      onClick={() => toggleColumn(column)}
                      className="chip min-h-9 px-3 text-sm"
                    >
                      {label}
                      {unit && <span className="ml-1 opacity-70">{unit}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          {gone.map((column) => (
            <button
              key={column}
              type="button"
              data-testid={`observe-col-${column}`}
              aria-pressed
              title={t('observe.gone', { part: splitColumn(column).part })}
              onClick={() => toggleColumn(column)}
              className="chip min-h-9 px-3 text-sm"
            >
              {headingText(column)}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setChoosing(false)}
            className="btn btn-quiet"
            data-testid="observe-columns-done"
          >
            {t('observe.done')}
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="observe-take"
          disabled={table.columns.length === 0 || rowsFull}
          onClick={() => takeReading()}
          className="btn btn-primary"
        >
          {t('observe.take')}
        </button>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            data-testid="observe-auto"
            checked={every !== null}
            disabled={table.columns.length === 0 || rowsFull}
            onChange={(event) => setAuto(event.target.checked ? 2 : null)}
            className="h-5 w-5 accent-[var(--color-mat)]"
          />
          {t('observe.auto')}
        </label>
        {every !== null && (
          <label className="flex items-center gap-2 text-sm">
            <span className="sr-only">{t('observe.every')}</span>
            <select
              data-testid="observe-every"
              value={every}
              onChange={(event) => setAuto(Number(event.target.value))}
              className="field min-h-11 py-1 text-sm"
            >
              {EVERY.map((seconds) => (
                <option key={seconds} value={seconds}>
                  {t('observe.seconds', { n: number(seconds) })}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {every !== null && <p className="mt-1 text-xs text-ink-soft">{t('observe.autoHint')}</p>}
      {table.columns.length === 0 && (
        <p className="mt-2 text-sm text-ink-soft">{t('observe.noColumns')}</p>
      )}
      {!measured && table.columns.some(isReadingColumn) && (
        <p className="mt-2 text-sm text-ink-soft" data-testid="observe-off">
          {t('observe.offHint')}
        </p>
      )}
      {rowsFull && (
        <p className="mt-2 text-sm text-danger">
          {t('observe.rowsFull', { count: number(MAX_OBSERVATION_ROWS) })}
        </p>
      )}

      {table.columns.length > 0 && (
        <div className="mt-4 overflow-x-auto rounded-lg border border-line-strong">
          <table className="w-full border-collapse text-sm" data-testid="observe-table">
            <thead className="bg-paper">
              <tr>
                <th className="border-b border-line-strong px-2 py-1.5 font-semibold">
                  {t('observe.serial')}
                </th>
                <th className="border-b border-l border-line-strong px-2 py-1.5 font-semibold">
                  {t('observe.time')}
                  <span className="block text-xs font-normal text-ink-soft">(s)</span>
                </th>
                {table.columns.map((column) => {
                  const { part, label, unit } = heading(column);
                  return (
                    <th
                      key={column}
                      data-testid={`observe-head-${column}`}
                      className={`border-b border-l border-line-strong px-2 py-1.5 font-semibold ${
                        present.has(part) ? '' : 'text-ink-soft line-through'
                      }`}
                      title={present.has(part) ? undefined : t('observe.gone', { part })}
                    >
                      {part}
                      <span className="block text-xs font-normal">{label}</span>
                      {unit && (
                        <span className="block text-xs font-normal text-ink-soft">({unit})</span>
                      )}
                    </th>
                  );
                })}
                <th className="border-b border-l border-line-strong px-2 py-1.5 font-semibold">
                  {t('observe.note')}
                </th>
                <th className="border-b border-line-strong" aria-hidden />
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {table.rows.length === 0 && (
                <tr>
                  <td
                    colSpan={table.columns.length + 4}
                    className="px-2 py-3 text-center text-ink-soft"
                  >
                    {t('observe.empty')}
                  </td>
                </tr>
              )}
              {table.rows.map((row, index) => (
                <tr key={index} className="border-t border-line" data-testid="observe-row">
                  <td
                    className="px-2 py-1 text-center"
                    title={row.auto ? t('observe.autoRow') : undefined}
                  >
                    {number(index + 1)}
                    {row.auto && (
                      <span aria-hidden className="ml-0.5 text-ink-faint">
                        ·
                      </span>
                    )}
                  </td>
                  <td className="border-l border-line px-2 py-1 text-center">
                    {number(Number((row.at / 1000).toFixed(1)), 6)}
                  </td>
                  {table.columns.map((column) => (
                    <td
                      key={column}
                      data-column={column}
                      className="border-l border-line px-2 py-1 text-center"
                    >
                      {shown(column, row.values[column])}
                    </td>
                  ))}
                  <td className="border-l border-line px-1 py-0.5">
                    <input
                      type="text"
                      data-testid="observe-note"
                      aria-label={t('observe.noteLabel', { n: number(index + 1) })}
                      placeholder={index === 0 ? t('observe.notePlaceholder') : undefined}
                      maxLength={MAX_OBSERVATION_NOTE}
                      value={row.note ?? ''}
                      onChange={(event) => {
                        const note = event.target.value;
                        change((current) => ({
                          ...current,
                          rows: current.rows.map((r, i) => {
                            if (i !== index) return r;
                            const rest = { ...r };
                            delete rest.note;
                            return note ? { ...rest, note } : rest;
                          }),
                        }));
                      }}
                      className="min-h-9 w-36 rounded-md border border-transparent bg-transparent px-1.5 hover:border-line focus:border-line-strong"
                    />
                  </td>
                  <td className="px-0.5">
                    <button
                      type="button"
                      data-testid="observe-remove"
                      aria-label={t('observe.remove', { n: number(index + 1) })}
                      title={t('observe.remove', { n: number(index + 1) })}
                      onClick={() =>
                        change((current) => ({
                          ...current,
                          rows: current.rows.filter((_, i) => i !== index),
                        }))
                      }
                      className="grid h-9 w-9 place-items-center rounded-md text-ink-soft hover:bg-danger-soft hover:text-danger"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        width="16"
                        height="16"
                        fill="none"
                        stroke="currentColor"
                        aria-hidden
                      >
                        <path d="M6 6l12 12M18 6L6 18" strokeWidth="2" strokeLinecap="round" />
                      </svg>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {table.rows.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="observe-csv"
            onClick={download}
            className="btn btn-secondary"
          >
            {t('observe.csv')}
          </button>
          <button
            type="button"
            data-testid="observe-print"
            onClick={print}
            className="btn btn-secondary"
          >
            {t('observe.print')}
          </button>
          <button
            type="button"
            data-testid="observe-clear"
            onClick={() => {
              if (window.confirm(t('observe.clearConfirm'))) {
                setAuto(null);
                change((current) => ({ ...current, rows: [] }));
              }
            }}
            className="btn btn-danger ml-auto"
          >
            {t('observe.clear')}
          </button>
        </div>
      )}
    </section>
  );
}
