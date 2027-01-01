import {
  CIRCUIT_SCHEMA_VERSION,
  FIRST_BREADBOARD,
  WIRE_COLORS,
  ledCircuitExample,
  unoCircuitExample,
  type CircuitComponent,
  type CircuitDocument,
} from '@banglalab/shared';
import type { SimulationResult } from '@banglalab/simulation';

type CircuitWire = CircuitDocument['wires'][number];

/**
 * "Mend the circuit" (D-169): circuits with a fault hidden in them, to be found
 * with the meter and put right on the board. Whether one is mended is what the
 * running circuit does, not how it is wired, so any way of mending it counts.
 * The words (what is the matter, three steps of help, what it was) are in the
 * app's messages, by the circuit's id.
 */

/** Something the running circuit must be seen to do. */
export type RepairGoal =
  'lit' | 'dark' | 'pressed-lit' | 'released-dark' | 'spins' | 'stops' | 'distance';

export interface Repair {
  id: RepairId;
  level: 1 | 2 | 3;
  /** All of these, in any order, since the circuit was last changed. */
  goals: readonly RepairGoal[];
  /** The ready-made program on the UNO, when there is one. */
  program?: 'blink' | 'button' | 'distance';
  circuit(): CircuitDocument;
  /** Where the third step of help points: holes, sockets and terminals. */
  places: readonly string[];
}

export const REPAIR_IDS = [
  'led-turned',
  'next-row',
  'big-resistor',
  'same-row',
  'button-side',
  'other-rail',
  'two-grounds',
  'other-pin',
  'no-power',
  'two-faults',
] as const;
export type RepairId = (typeof REPAIR_IDS)[number];

/** A circuit with some of its parts and wires given anew, by id. */
function changed(
  circuit: CircuitDocument,
  parts: Record<string, Partial<CircuitComponent>>,
  wires: Record<string, Partial<CircuitWire> | null> = {},
): CircuitDocument {
  return {
    ...circuit,
    components: circuit.components.map((c) => ({ ...c, ...parts[c.id] }) as CircuitComponent),
    wires: circuit.wires.flatMap((w) => {
      const change = wires[w.id];
      return change === null ? [] : [{ ...w, ...change }];
    }),
  };
}

const wire = (id: string, from: string, to: string, color: keyof typeof WIRE_COLORS) => ({
  id,
  from,
  to,
  color: WIRE_COLORS[color],
});
const made = (components: unknown[], wires: CircuitWire[]): CircuitDocument => ({
  schemaVersion: CIRCUIT_SCHEMA_VERSION,
  components: [FIRST_BREADBOARD, ...components] as CircuitComponent[],
  wires,
});
/** The UNO's example without its knob. */
const unoWithButton = () => {
  const circuit = unoCircuitExample();
  return {
    ...circuit,
    components: circuit.components.filter((c) => c.id !== 'POT1'),
    wires: circuit.wires.filter((w) => !['W7', 'W8', 'W9'].includes(w.id)),
  };
};
const turnedLed = { pins: { anode: 'BB1.d10', cathode: 'BB1.d9' } } as Partial<CircuitComponent>;

export const REPAIRS: readonly Repair[] = [
  {
    id: 'led-turned',
    level: 1,
    goals: ['lit'],
    circuit: () => changed(ledCircuitExample(), { LED1: turnedLed }),
    places: ['BB1.d9', 'BB1.d10'],
  },
  {
    id: 'next-row',
    level: 1,
    goals: ['lit'],
    circuit: () => changed(ledCircuitExample(), {}, { W4: { from: 'BB1.a11' } }),
    places: ['BB1.a11', 'BB1.d10'],
  },
  {
    id: 'big-resistor',
    level: 1,
    goals: ['lit'],
    circuit: () =>
      changed(ledCircuitExample(), {
        R1: { props: { resistance: 100_000 } } as Partial<CircuitComponent>,
      }),
    places: ['BB1.c5', 'BB1.c9'],
  },
  {
    id: 'same-row',
    level: 1,
    goals: ['lit'],
    circuit: () =>
      changed(ledCircuitExample(), {
        LED1: { pins: { anode: 'BB1.d9', cathode: 'BB1.e9' } } as Partial<CircuitComponent>,
      }),
    places: ['BB1.d9', 'BB1.e9', 'BB1.a10'],
  },
  {
    // Both wires on the same leg of the button: the current goes past it.
    id: 'button-side',
    level: 2,
    goals: ['released-dark', 'pressed-lit'],
    circuit: () =>
      made(
        [
          { id: 'BAT1', type: 'battery', props: { voltage: 9 } },
          {
            id: 'R1',
            type: 'resistor',
            pins: { a: 'BB1.c5', b: 'BB1.c9' },
            props: { resistance: 330 },
          },
          { id: 'SW1', type: 'button', pins: { a: 'BB1.c14', b: 'BB1.c16' }, props: {} },
          {
            id: 'LED1',
            type: 'led',
            pins: { anode: 'BB1.d21', cathode: 'BB1.d22' },
            props: { color: 'green' },
          },
        ],
        [
          wire('W1', 'BAT1.pos', 'BB1.tp1', 'red'),
          wire('W2', 'BAT1.neg', 'BB1.tn1', 'black'),
          wire('W3', 'BB1.tp4', 'BB1.a5', 'red'),
          wire('W4', 'BB1.a9', 'BB1.a14', 'yellow'),
          wire('W5', 'BB1.b14', 'BB1.b21', 'green'),
          wire('W6', 'BB1.a22', 'BB1.tn22', 'black'),
        ],
      ),
    places: ['BB1.a14', 'BB1.b14', 'BB1.c16'],
  },
  {
    // The battery is on the top rails, and the circuit takes its power from the bottom ones.
    id: 'other-rail',
    level: 2,
    goals: ['lit'],
    circuit: () =>
      made(
        [
          { id: 'BAT1', type: 'battery', props: { voltage: 9 } },
          {
            id: 'R1',
            type: 'resistor',
            pins: { a: 'BB1.h5', b: 'BB1.h9' },
            props: { resistance: 330 },
          },
          {
            id: 'LED1',
            type: 'led',
            pins: { anode: 'BB1.g9', cathode: 'BB1.g10' },
            props: { color: 'yellow' },
          },
        ],
        [
          wire('W1', 'BAT1.pos', 'BB1.tp1', 'red'),
          wire('W2', 'BAT1.neg', 'BB1.tn1', 'black'),
          wire('W3', 'BB1.bp4', 'BB1.j5', 'red'),
          wire('W4', 'BB1.j10', 'BB1.bn8', 'black'),
        ],
      ),
    places: ['BB1.tp1', 'BB1.tn1', 'BB1.bp4', 'BB1.bn8'],
  },
  {
    // The UNO switches a motor that has a battery of its own, and the two − are not joined.
    id: 'two-grounds',
    level: 2,
    goals: ['spins', 'stops'],
    program: 'blink',
    circuit: () =>
      made(
        [
          { id: 'UNO1', type: 'uno', props: {} },
          { id: 'BAT1', type: 'battery', props: { voltage: 6 } },
          {
            id: 'R1',
            type: 'resistor',
            pins: { a: 'BB1.h5', b: 'BB1.h9' },
            props: { resistance: 470 },
          },
          {
            id: 'Q1',
            type: 'transistor',
            pins: { collector: 'BB1.g8', base: 'BB1.g9', emitter: 'BB1.g10' },
            props: {},
          },
          { id: 'M1', type: 'motor', pins: { a: 'BB1.c16', b: 'BB1.c18' }, props: {} },
        ],
        [
          wire('W1', 'BAT1.pos', 'BB1.tp1', 'red'),
          wire('W2', 'BAT1.neg', 'BB1.tn1', 'black'),
          wire('W3', 'UNO1.d13', 'BB1.j5', 'yellow'),
          wire('W4', 'BB1.tp16', 'BB1.a16', 'red'),
          wire('W5', 'BB1.e18', 'BB1.f8', 'blue'),
          wire('W6', 'BB1.f10', 'BB1.tn10', 'black'),
        ],
      ),
    places: ['UNO1.gnd', 'BB1.tn1'],
  },
  {
    id: 'other-pin',
    level: 3,
    goals: ['lit', 'dark'],
    program: 'blink',
    circuit: () => changed(unoWithButton(), {}, { W3: { from: 'UNO1.d12' } }),
    places: ['UNO1.d12', 'UNO1.d13'],
  },
  {
    id: 'no-power',
    level: 3,
    goals: ['distance'],
    program: 'distance',
    circuit: () =>
      made(
        [
          { id: 'UNO1', type: 'uno', props: {} },
          {
            id: 'US1',
            type: 'ultrasonic',
            pins: { vcc: 'BB1.c12', trig: 'BB1.c13', echo: 'BB1.c14', gnd: 'BB1.c15' },
            props: { distance: 40 },
          },
        ],
        [
          wire('W1', 'UNO1.gnd', 'BB1.tn1', 'black'),
          wire('W2', 'UNO1.5v', 'BB1.tp1', 'red'),
          wire('W3', 'UNO1.d7', 'BB1.a13', 'blue'),
          wire('W4', 'UNO1.d6', 'BB1.a14', 'green'),
          wire('W5', 'BB1.a15', 'BB1.tn15', 'black'),
        ],
      ),
    places: ['BB1.c12', 'BB1.tp1'],
  },
  {
    // The LED is turned, and the button goes to + where the program waits for −.
    id: 'two-faults',
    level: 3,
    goals: ['released-dark', 'pressed-lit'],
    program: 'button',
    circuit: () => changed(unoWithButton(), { LED1: turnedLed }, { W6: { to: 'BB1.tp13' } }),
    places: ['BB1.d9', 'BB1.d10', 'BB1.a16', 'BB1.tp13'],
  },
];

export const repairById = (id: string | undefined): Repair | undefined =>
  REPAIRS.find((repair) => repair.id === id);

/** What can be seen of a running circuit at one moment. */
export interface RepairMoment {
  circuit: CircuitDocument;
  result: SimulationResult;
  pressed: readonly string[];
  /** What the board has printed. */
  serial: string;
}

/** An LED this bright is lit as it should be; a dim glow through a big resistor is not. */
const BRIGHT = 0.4;

/** Whether the running circuit does this at this moment. */
export function repairShows(goal: RepairGoal, moment: RepairMoment): boolean {
  const { circuit, result, pressed, serial } = moment;
  // Too much current is no mending.
  if (!result.ok || result.diagnostics.some((d) => d.severity === 'error')) return false;
  const leds = circuit.components.filter((c) => c.type === 'led').map((c) => result.readings[c.id]);
  const lit = leds.some((r) => r?.led?.state === 'on' && r.led.brightness >= BRIGHT);
  const dark = leds.length > 0 && leds.every((r) => r !== undefined && r.led?.brightness === 0);
  const speed = circuit.components
    .filter((c) => c.type === 'motor')
    .map((c) => Math.abs(result.readings[c.id]?.activity ?? 0));
  switch (goal) {
    case 'lit':
      return lit;
    case 'dark':
      return dark;
    case 'pressed-lit':
      return pressed.length > 0 && lit;
    case 'released-dark':
      return pressed.length === 0 && dark;
    case 'spins':
      return speed.some((s) => s > 0.3);
    case 'stops':
      return speed.length > 0 && speed.every((s) => s < 0.05);
    case 'distance': {
      const sensor = circuit.components.find((c) => c.type === 'ultrasonic');
      // The last whole line printed, as the newest may be half written.
      const said = Number(serial.split('\n').slice(0, -1).at(-1)?.trim() || NaN);
      return sensor !== undefined && Math.abs(said - sensor.props.distance) <= 3;
    }
  }
}
