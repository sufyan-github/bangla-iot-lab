import type { LogicSheet } from '@banglalab/shared';
import {
  DEVICES,
  DEVICE_CLOCK,
  DEVICE_FORMS,
  devicePins,
  deviceSheet,
  evaluateSheet,
  type Device,
  type SheetState,
} from '@banglalab/simulation';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useT } from '../i18n';
import { DeviceQuiz } from './DeviceQuiz';
import { SheetDiagram } from './SheetDiagram';
import { Card, Chips } from './ui';

const CLOCKED: readonly Device[] = ['register', 'counter'];
/** How many presses of the clock are kept in sight. */
const KEPT = 8;

/** What the lamps of a circuit show, in the order named: '1' and '0'. */
const lampsOf = (sheet: LogicSheet, state: SheetState, names: readonly string[]) =>
  names.map((name) => {
    const lamp = sheet.elements.find((e) => e.kind === 'output' && e.label === name)!;
    return state.levels[`${lamp.id}.a`] === true;
  });
const bitsOf = (lit: readonly boolean[]) => lit.map(Number).join('');

/** One press of the clock: down, and up again. */
function pulse(sheet: LogicSheet, before: SheetState): SheetState {
  const held = {
    ...sheet,
    elements: sheet.elements.map((e) => (e.label === DEVICE_CLOCK ? { ...e, on: true } : e)),
  };
  return evaluateSheet(sheet, 0, evaluateSheet(held, 0, before));
}

/** What each output is, as an equation in the way the equations page writes them. */
function equationsOf(device: Device, form: string): string[] {
  const { inputs, outputs } = devicePins(device, form);
  switch (device) {
    case 'half':
      return ['S = A ⊕ B', 'C = AB'];
    case 'full':
      return ['S = A ⊕ B ⊕ Cin', 'Cout = AB + Cin(A ⊕ B)'];
    case 'encoder':
      return outputs.map((name, o) => {
        const place = 1 << (outputs.length - 1 - o);
        return `${name} = ${inputs.filter((_, i) => i & place).join(' + ')}`;
      });
    case 'decoder':
      return outputs.map(
        (name, o) =>
          `${name} = ${inputs.map((l, i) => ((o >> (inputs.length - 1 - i)) & 1 ? l : `${l}'`)).join('')}`,
      );
    default:
      return [];
  }
}

/**
 * Digital devices (D-167): adders, an encoder, a decoder, registers and a
 * counter, each worked by hand, with its truth table or what its clock has
 * done so far, and the gates inside it lit as they are. What the page shows is
 * read from that circuit, the same that opens on the logic sheet. The device is
 * in the address, to come back to after opening an account.
 */
export function DevicesTab({
  onOpenSheet,
}: {
  onOpenSheet: (sheet: LogicSheet, name: string, address: string) => void;
}) {
  const { t } = useT();
  const [start] = useState(() => {
    const asked = new URLSearchParams(window.location.search);
    const device = DEVICES.find((d) => d === asked.get('device')) ?? 'half';
    const forms: readonly string[] = DEVICE_FORMS[device];
    return { device, form: forms.find((f) => f === asked.get('form')) ?? usual(device) };
  });
  const [device, setDevice] = useState<Device>(start.device);
  const [form, setForm] = useState<string>(start.form);

  return (
    <div className="space-y-5" data-testid="logic-devices-tab" data-device={device}>
      <Chips
        label={t('devices.which')}
        testId="devices-device"
        options={DEVICES.map((d) => [d, t(`devices.name.${d}`)])}
        chosen={device}
        onChoose={(next) => {
          setDevice(next);
          setForm(usual(next));
        }}
      />
      <Worked
        key={`${device}-${form}`}
        device={device}
        form={form}
        onForm={setForm}
        onOpenSheet={onOpenSheet}
      />
      <DeviceQuiz key={device} device={device} />
    </div>
  );
}

/** The form a device opens in: the smaller encoder and decoder, the widest counter. */
const usual = (device: Device): string =>
  device === 'counter' ? '4' : (DEVICE_FORMS[device][0] as string);

function Worked({
  device,
  form,
  onForm,
  onOpenSheet,
}: {
  device: Device;
  form: string;
  onForm: (form: string) => void;
  onOpenSheet: (sheet: LogicSheet, name: string, address: string) => void;
}) {
  const { t, number } = useT();
  const { inputs, outputs } = useMemo(() => devicePins(device, form), [device, form]);
  const clocked = CLOCKED.includes(device);
  const [on, setOn] = useState<string[]>(() => inputs.slice(0, 1));
  const sheet = useMemo(() => deviceSheet(device, form, on), [device, form, on]);
  // What the flip-flops hold, and what they held after each press of the clock.
  const empty = () => ({
    state: evaluateSheet(deviceSheet(device, form), 0),
    count: 0,
    past: [{ at: 0, bits: '0'.repeat(outputs.length) }],
  });
  const [held, setHeld] = useState(empty);
  const [running, setRunning] = useState(false);
  const state = useMemo(
    () => evaluateSheet(sheet, 0, clocked ? held.state : undefined),
    [sheet, clocked, held],
  );
  const lit = lampsOf(sheet, state, outputs);
  const bits = bitsOf(lit);
  const value = parseInt(bits, 2);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setHeld((was) => ticked(was, sheet, outputs)), 900);
    return () => clearInterval(timer);
  }, [running, sheet, outputs]);

  const flip = (name: string) => {
    const was = on.includes(name);
    // An encoder has one line pressed at a time.
    if (device === 'encoder') setOn(was ? [] : [name]);
    else setOn(was ? on.filter((x) => x !== name) : [...on, name]);
  };
  const isOn = (name: string) => (on.includes(name) ? 1 : 0);
  const says = (() => {
    switch (device) {
      case 'half':
      case 'full':
        return t('devices.says.add', { sum: `${inputs.map(isOn).join(' + ')} = ${value}`, bits });
      case 'encoder':
        return on[0]
          ? t('devices.says.encoder', { line: on[0], bits })
          : t('devices.says.encoderNone', { bits });
      case 'decoder':
        return t('devices.says.decoder', {
          bits: inputs.map(isOn).join(''),
          line: `D${lit.indexOf(true)}`,
        });
      case 'register':
        return t(form === 'shift' ? 'devices.says.shift' : 'devices.says.register', { bits });
      case 'counter':
        return t('devices.says.counter', {
          value: number(value),
          states: number(2 ** outputs.length),
          last: number(2 ** outputs.length - 1),
        });
    }
  })();
  const forms: readonly string[] = DEVICE_FORMS[device];
  // From left to right where there is room for it, and from top to bottom where not.
  const across = inputs.length > 3 ? '' : 'sm:flex-row';
  // The picture's size follows the circuit's, so that a gate is as big in every one.
  const cells = Math.max(...sheet.elements.map((e) => e.x)) + 7;
  const equations = equationsOf(device, form);
  const formName = (f: string) =>
    device === 'register'
      ? t(f === 'shift' ? 'devices.form.shift' : 'devices.form.parallel')
      : device === 'counter'
        ? t('devices.form.bits', { count: number(Number(f)) })
        : device === 'encoder'
          ? t('devices.form.encoder', {
              lines: number(Number(f)),
              bits: number(Math.log2(Number(f))),
            })
          : t('devices.form.decoder', {
              lines: number(Number(f)),
              bits: number(Math.log2(Number(f))),
            });

  return (
    <>
      <section
        className="overflow-hidden rounded-2xl border border-line bg-surface"
        data-testid="device-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="min-w-0 flex-[1_1_20rem]">
            <h2 className="text-lg font-semibold">{t(`devices.name.${device}`)}</h2>
            <p>{t(`devices.about.${device}`)}</p>
          </div>
          {forms.length > 1 && (
            <Chips
              label={t('devices.form')}
              testId="devices-form"
              options={forms.map((f) => [f, formName(f)])}
              chosen={form}
              onChoose={onForm}
            />
          )}
        </div>
        <div className="grid lg:grid-cols-[1.15fr_1fr]">
          <div className="flex flex-col justify-center gap-5 bg-bench p-4 text-chalk sm:p-6">
            <div className={`flex flex-col items-center justify-center gap-4 ${across}`}>
              {inputs.length > 0 && (
                <div
                  role="group"
                  aria-label={t('devices.inputs')}
                  className={
                    inputs.length > 3
                      ? 'grid grid-cols-4 gap-2'
                      : `flex gap-2 ${across && 'sm:flex-col'}`
                  }
                >
                  {inputs.map((name) => (
                    <button
                      key={name}
                      type="button"
                      data-testid={`device-in-${name}`}
                      aria-pressed={on.includes(name)}
                      onClick={() => flip(name)}
                      className={`min-h-11 min-w-16 rounded-xl border-2 px-2 font-mono font-bold ${
                        on.includes(name)
                          ? 'border-amber bg-amber text-graphite'
                          : 'border-chalk/50 bg-band-deep'
                      }`}
                    >
                      {name}={isOn(name)}
                    </button>
                  ))}
                </div>
              )}
              {inputs.length > 0 && <Arrow across={across !== ''} />}
              <span className="grid min-h-14 place-items-center rounded-xl border-[3px] border-chalk bg-band-deep px-4 text-center font-bold">
                {t(`devices.name.${device}`)}
              </span>
              <Arrow across={across !== ''} />
              <ul
                aria-label={t('devices.outputs')}
                className={`grid gap-x-3 gap-y-2 ${outputs.length > 3 ? 'grid-cols-4' : outputs.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}
              >
                {outputs.map((name, i) => (
                  <li key={name} className="grid justify-items-center gap-1">
                    <span
                      data-testid={`device-out-${name}`}
                      data-on={lit[i]}
                      className={`grid h-11 w-11 place-items-center rounded-full border-[3px] border-chalk font-mono font-bold transition-colors ${
                        lit[i]
                          ? 'bg-amber text-graphite shadow-[0_0_18px_3px_var(--color-amber)]'
                          : 'bg-band-deep'
                      }`}
                    >
                      {lit[i] ? 1 : 0}
                    </span>
                    <span className="font-mono text-sm">{name}</span>
                  </li>
                ))}
              </ul>
            </div>
            {clocked && (
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  className="btn btn-primary min-h-12 px-6"
                  data-testid="device-clock"
                  onClick={() => setHeld(ticked(held, sheet, outputs))}
                >
                  {t('devices.clock')}
                </button>
                <button
                  type="button"
                  aria-pressed={running}
                  data-testid="device-run"
                  className="btn min-h-12 border-2 border-chalk/50 px-4 text-chalk hover:bg-chalk/10"
                  onClick={() => setRunning(!running)}
                >
                  {t(running ? 'devices.stop' : 'devices.run')}
                </button>
                <button
                  type="button"
                  data-testid="device-clear"
                  className="btn min-h-12 border-2 border-chalk/50 px-4 text-chalk hover:bg-chalk/10"
                  onClick={() => {
                    setRunning(false);
                    setHeld(empty());
                  }}
                >
                  {t('devices.clear')}
                </button>
              </div>
            )}
            <p
              aria-live={running ? 'off' : 'polite'}
              className="text-center font-semibold text-pretty"
              data-testid="device-says"
            >
              {says}
            </p>
          </div>
          <div className="min-w-0 overflow-x-auto p-4">
            {clocked ? (
              <Past past={held.past} outputs={outputs} decimal={form !== 'shift'} />
            ) : (
              <Table device={device} form={form} on={on} />
            )}
          </div>
        </div>
      </section>

      <Card title={t('devices.inside')} testId="device-inside">
        <p className="text-ink-soft">
          {t(form === 'shift' ? 'devices.made.shift' : `devices.made.${device}`)}
        </p>
        {equations.length > 0 && (
          <ul
            className="flex flex-wrap gap-x-6 gap-y-1 font-mono font-bold"
            data-testid="device-equations"
          >
            {equations.map((equation) => (
              <li key={equation}>{equation}</li>
            ))}
          </ul>
        )}
        {/* On a phone the picture keeps a size that can be read, and moves sideways. */}
        <div
          className="overflow-x-auto focus-visible:outline-2"
          tabIndex={0}
          role="region"
          aria-label={t('devices.inside')}
        >
          <div className="mx-auto" style={{ minWidth: cells * 15, maxWidth: cells * 27 }}>
            <SheetDiagram
              sheet={sheet}
              state={state}
              label={t('devices.picture', { device: t(`devices.name.${device}`) })}
              testId="device-diagram"
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-secondary"
            data-testid="device-to-sheet"
            onClick={() =>
              onOpenSheet(
                sheet,
                t(`devices.name.${device}`),
                `/logic?tab=devices&device=${device}&form=${form}`,
              )
            }
          >
            {t('gates.toSheet')}
          </button>
          {device === 'full' && (
            <Link to="/logic?tab=numbers#numbers-sum" className="btn btn-secondary">
              {t('devices.wideAdder')}
            </Link>
          )}
        </div>
      </Card>

      <Card title={t('gates.life')} testId="device-life">
        <p>{t(`devices.life.${device}`)}</p>
      </Card>
    </>
  );
}

const Arrow = ({ across }: { across: boolean }) => (
  <span aria-hidden className={`rotate-90 text-xl text-chalk/70 ${across ? 'sm:rotate-0' : ''}`}>
    →
  </span>
);

interface Held {
  state: SheetState;
  count: number;
  past: { at: number; bits: string }[];
}
function ticked(was: Held, sheet: LogicSheet, outputs: readonly string[]): Held {
  const state = pulse(sheet, was.state);
  const count = was.count + 1;
  const bits = bitsOf(lampsOf(sheet, state, outputs));
  return { state, count, past: [...was.past, { at: count, bits }].slice(-KEPT - 1) };
}

const th = 'px-1 py-1';

/** What the device gives for everything it can be given, the row of now in colour. */
function Table({ device, form, on }: { device: Device; form: string; on: readonly string[] }) {
  const { t } = useT();
  const { inputs, outputs } = useMemo(() => devicePins(device, form), [device, form]);
  const rows = useMemo(() => {
    const given =
      device === 'encoder'
        ? inputs.map((name) => [name])
        : Array.from({ length: 1 << inputs.length }, (_, row) =>
            inputs.filter((_, i) => (row >> (inputs.length - 1 - i)) & 1),
          );
    return given.map((names) => {
      const sheet = deviceSheet(device, form, names);
      return { names, out: lampsOf(sheet, evaluateSheet(sheet, 0), outputs) };
    });
  }, [device, form, inputs, outputs]);
  return (
    <table className="w-full text-center font-mono" data-testid="device-table">
      <caption className="mb-1 text-left font-sans text-sm text-ink-soft">
        {t('gates.table')}
      </caption>
      <thead>
        <tr className="border-b border-line-strong text-sm text-ink-soft">
          {[...inputs, ...outputs].map((name, i) => (
            <th
              key={`${i}-${name}`}
              scope="col"
              className={`${th} ${i === inputs.length ? 'border-l border-line-strong' : ''}`}
            >
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(({ names, out }) => {
          const now = names.length === on.length && names.every((name) => on.includes(name));
          return (
            <tr
              key={names.join()}
              data-now={now}
              className={now ? 'bg-amber-soft font-bold' : 'border-b border-line'}
            >
              {inputs.map((name) => (
                <td key={name} className={th}>
                  {names.includes(name) ? 1 : 0}
                </td>
              ))}
              {out.map((high, i) => (
                <td
                  key={i}
                  className={`${th} ${i === 0 ? 'border-l border-line-strong' : ''} ${high ? 'font-bold' : 'text-ink-soft'}`}
                >
                  {high ? 1 : 0}
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** What a register or a counter held after each of the last presses of its clock. */
function Past({
  past,
  outputs,
  decimal,
}: {
  past: Held['past'];
  outputs: readonly string[];
  /** Whether the bits are one number, worth showing as such. */
  decimal: boolean;
}) {
  const { t, number } = useT();
  return (
    <table className="w-full text-center font-mono" data-testid="device-past">
      <caption className="mb-1 text-left font-sans text-sm text-ink-soft">
        {t('devices.past')}
      </caption>
      <thead>
        <tr className="border-b border-line-strong text-sm text-ink-soft">
          <th scope="col" className={`${th} font-sans`}>
            {t('devices.pulse')}
          </th>
          {outputs.map((name) => (
            <th key={name} scope="col" className={th}>
              {name}
            </th>
          ))}
          {decimal && (
            <th scope="col" className={`${th} font-sans`}>
              {t('devices.decimal')}
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {past.map(({ at, bits }, i) => (
          <tr
            key={at}
            className={i === past.length - 1 ? 'bg-amber-soft font-bold' : 'border-b border-line'}
          >
            <td className={`${th} font-sans`}>{at === 0 ? t('devices.first') : number(at)}</td>
            {[...bits].map((bit, k) => (
              <td key={k} className={th}>
                {bit}
              </td>
            ))}
            {decimal && <td className={`${th} font-sans`}>{number(parseInt(bits, 2))}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
