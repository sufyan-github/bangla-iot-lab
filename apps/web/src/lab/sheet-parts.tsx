import {
  blockPinNames,
  sevenSegmentDigit,
  sheetPorts,
  sheetSize,
  type SheetBlock,
  type SheetElement,
  type SheetKind,
} from '@banglalab/shared';
import type { SheetState } from '@banglalab/simulation';

/**
 * How each element of the logic sheet is drawn: its symbol on the sheet, and
 * the small drawing of it in the toolbar.
 */

/** One grid step, in drawing units. Most elements are three steps square. */
export const CELL = 24;
export const SIZE = 3;
/** The colour of a HIGH level. */
export const HIGH = '#e8a21a';
/** A seven-segment display's segments, lit and unlit. */
const SEGMENT_ON = '#ff4433';
const SEGMENT_OFF = '#3a2b29';
const SEGMENTS = ['a', 'b', 'c', 'd', 'e', 'f', 'g'] as const;

/**
 * What a tap on the sheet does: choose, move the sheet itself (when zoomed in), put an element
 * of a kind there, or one of the sheet's own blocks.
 */
export type SheetTool = 'select' | 'pan' | SheetKind | `block:${string}`;

/** The short text a block's box shows in the toolbar and on the sheet, by kind. */
const BOX_TITLE: Partial<Record<SheetKind, string>> = {
  DEC: '2→4',
  BCD7: 'BCD',
  CNT: '+1',
  REG: 'R',
  RAM: 'RAM',
  SRL: 'SR',
  DL: 'D',
  SRFF: 'SR',
  DFF: 'D',
  JKFF: 'JK',
  TFF: 'T',
  ENC4: 'ENC',
  PENC: 'PRI',
  ADD4: 'A+B',
  SUB4: 'A−B',
  CMP4: 'A:B',
  SHIFT: '»',
  ROM: 'ROM',
  MUL: 'A×B',
  DIV: 'A÷B',
  SHL: '«»',
  NEG: '−A',
  BITC: '#1',
};

/** A small drawing of each tool, a gate's symbol as a textbook draws it. */
export function ToolGlyph({ id }: { id: SheetTool }) {
  const common = {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinejoin: 'round' as const,
  };
  const bubble = id === 'NAND' || id === 'NOR' || id === 'NOT' || id === 'XNOR';
  const body = id.startsWith('block:') ? (
    <>
      <rect x="6" y="4" width="12" height="16" rx="2" {...common} />
      <path d="M3 9h3M3 15h3M18 12h3" {...common} />
    </>
  ) : id === 'select' ? (
    <path d="M7 4l10 7-5 1.5L10 18z" {...common} />
  ) : id === 'pan' ? (
    <path
      d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"
      {...common}
      strokeWidth={1.4}
    />
  ) : id === 'input' ? (
    <>
      <rect x="4" y="8" width="16" height="8" rx="4" {...common} />
      <circle cx="16" cy="12" r="2.5" fill="currentColor" />
    </>
  ) : id === 'button' ? (
    <>
      <rect x="4" y="13" width="16" height="6" rx="1.5" {...common} />
      <circle cx="12" cy="10" r="4.5" fill="currentColor" />
    </>
  ) : id === 'const' ? (
    <>
      <rect x="5" y="5" width="14" height="14" rx="2" {...common} />
      <text x="12" y="16" textAnchor="middle" fontSize="10" fontWeight={700} fill="currentColor">
        1
      </text>
    </>
  ) : id === 'output' ? (
    <>
      <circle cx="12" cy="12" r="6" {...common} />
      <path d="M8 8l8 8M16 8l-8 8" {...common} strokeWidth={1.2} />
    </>
  ) : id === 'clock' ? (
    <path d="M3 16h4V8h5v8h5V8h4" {...common} />
  ) : id === 'AND' || id === 'NAND' ? (
    <path d="M5 6h6a6 6 0 0 1 0 12H5z" {...common} />
  ) : id === 'OR' || id === 'NOR' || id === 'XOR' || id === 'XNOR' ? (
    <>
      <path d="M5 6q9 0 12 6q-3 6-12 6q3-6 0-12z" {...common} />
      {(id === 'XOR' || id === 'XNOR') && <path d="M3 6q3 6 0 12" {...common} />}
    </>
  ) : id === 'NOT' || id === 'BUF' ? (
    <path d="M5 6l10 6-10 6z" {...common} />
  ) : id === 'PROBE' ? (
    <>
      <rect x="4" y="7" width="16" height="10" rx="5" {...common} />
      <text x="12" y="14.5" textAnchor="middle" fontSize={7} fontWeight={700} fill="currentColor">
        01
      </text>
    </>
  ) : id === 'TX' || id === 'RX' ? (
    <path d={id === 'TX' ? 'M3 12h4l3-5h11v10H10z' : 'M3 7h11l3 5-3 5H3z'} {...common} />
  ) : id === 'SPLIT' ? (
    <path d="M3 12h6M9 6v12M9 6h12M9 10h12M9 14h12M9 18h12" {...common} />
  ) : id === 'TRI' ? (
    <path d="M5 6l10 6-10 6zM10 18v3M2 12h3M15 12h5" {...common} />
  ) : id === 'PULLU' || id === 'PULLD' ? (
    <>
      <path d="M3 14h3l1.5-3 3 6 3-6 3 6 1.5-3h3" {...common} />
      <text x="12" y="8" textAnchor="middle" fontSize={7} fontWeight={700} fill="currentColor">
        {id === 'PULLU' ? '1' : '0'}
      </text>
    </>
  ) : id === 'MUX' || id === 'MUX4' || id === 'MUX8' ? (
    <>
      <path d="M7 4l10 4v8l-10 4z" {...common} />
      {id !== 'MUX' && (
        <text
          x="11.5"
          y="14.5"
          textAnchor="middle"
          fontSize={6}
          fontWeight={700}
          fill="currentColor"
        >
          {id === 'MUX4' ? '4' : '8'}
        </text>
      )}
    </>
  ) : id === 'DMX4' ? (
    <path d="M7 8l10-4v16l-10-4z" {...common} />
  ) : id === 'SEG7' ? (
    <>
      <rect x="5" y="2" width="14" height="20" rx="2" {...common} />
      <path d="M9.5 6h5M15 7v4.5M15 13v4.5M9.5 18.5h5M9 13v4.5M9 7v4.5M9.5 12h5" {...common} />
    </>
  ) : id in BOX_TITLE && id !== 'DFF' && id !== 'JKFF' && id !== 'TFF' ? (
    <>
      <rect x="5" y="3" width="14" height="18" rx="1.5" {...common} />
      {id === 'SRFF' && <path d="M5 15l3 2-3 2" {...common} strokeWidth={1.2} />}
      <text
        x="12"
        y="14.5"
        textAnchor="middle"
        fontSize={BOX_TITLE[id as SheetKind]!.length > 2 ? 6 : 7}
        fontWeight={700}
        fill="currentColor"
        stroke="none"
      >
        {BOX_TITLE[id as SheetKind]}
      </text>
    </>
  ) : id === 'HEX' ? (
    <>
      <rect x="6" y="3" width="12" height="18" rx="2" {...common} />
      <path d="M9 7h6M9 12h6M9 17h6M9 7v10M15 7v10" {...common} strokeWidth={1.2} />
    </>
  ) : (
    <>
      <rect x="5" y="4" width="14" height="16" rx="1.5" {...common} />
      {id !== 'FA' && <path d="M5 13l3 2-3 2" {...common} strokeWidth={1.2} />}
      {id === 'FA' && <path d="M9 9h6l-4 3 4 3H9" {...common} strokeWidth={1.2} />}
    </>
  );
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
      {body}
      {bubble && <circle cx={id === 'NOT' ? 17.5 : 19.5} cy="12" r="2" {...common} />}
    </svg>
  );
}

/** A gate's textbook symbol in its 3 × 3 block. */
function GateBody({ kind }: { kind: SheetKind }) {
  const w = SIZE * CELL;
  const top = 12;
  const bottom = w - 12;
  const middle = w / 2;
  const inverted = kind === 'NAND' || kind === 'NOR' || kind === 'NOT' || kind === 'XNOR';
  const tip = inverted ? w - 14 : w - 8;
  const body =
    kind === 'NOT' || kind === 'BUF'
      ? `M14 ${top + 6}L${tip} ${middle}L14 ${bottom - 6}Z`
      : kind === 'AND' || kind === 'NAND'
        ? `M12 ${top}H${middle - 2}A${(bottom - top) / 2} ${(bottom - top) / 2} 0 0 1 ${middle - 2} ${bottom}H12Z`
        : `M12 ${top}Q${middle + 8} ${top} ${tip} ${middle}Q${middle + 8} ${bottom} 12 ${bottom}Q24 ${middle} 12 ${top}Z`;
  return (
    <g stroke="currentColor" strokeWidth={1.6}>
      {(kind === 'XOR' || kind === 'XNOR') && (
        <path d={`M6 ${top}Q18 ${middle} 6 ${bottom}`} fill="none" />
      )}
      <path d={body} fill="var(--color-surface)" />
      {inverted && <circle cx={tip + 3.5} cy={middle} r={3.5} fill="var(--color-surface)" />}
    </g>
  );
}

/** How a pin is named inside a block's box; a pin not here is named in capitals. */
const PIN_NAME: Record<string, string> = {
  nq: 'Q̅',
  en: 'EN',
  cin: 'Ci',
  cout: 'Co',
  bin: 'Bi',
  bout: 'Bo',
  lt: 'A<B',
  eq: 'A=B',
  gt: 'A>B',
  dz: '÷0',
};
/** The title a box shows at its top, for kinds not in BOX_TITLE. */
const LONG_TITLE: Partial<Record<SheetKind, string>> = {
  MUX4: 'MUX',
  MUX8: 'MUX',
  DMX4: 'DEMUX',
  PENC: 'PRI ENC',
  SPLIT: 'SPLIT',
  SHIFT: 'SHIFT',
  SHL: 'SHIFT',
  BITC: 'COUNT 1s',
};

/**
 * A block drawn as a box, with its title at the top and each pin named beside
 * it; a clock input is drawn as a small triangle, as a textbook does.
 */
function BoxBody({ element, middle }: { element: SheetElement; middle?: string }) {
  const { w: across, h: down } = sheetSize(element);
  const [width, height] = [across * CELL, down * CELL];
  const ports = sheetPorts(element);
  const at = (index: number, count: number) => (height * (index + 1)) / (count + 1);
  const name = (port: string) => PIN_NAME[port] ?? port.toUpperCase();
  return (
    <g>
      <rect
        x={8}
        y={4}
        width={width - 16}
        height={height - 8}
        rx={3}
        fill="var(--color-surface)"
        stroke="currentColor"
        strokeWidth={1.6}
      />
      <text
        x={width / 2}
        y={15}
        fontSize={9}
        fontWeight={700}
        textAnchor="middle"
        fill="var(--color-ink-soft)"
        stroke="none"
      >
        {LONG_TITLE[element.kind] ?? BOX_TITLE[element.kind]}
      </text>
      {middle !== undefined && (
        <text
          x={width / 2}
          y={height / 2 + 5}
          fontSize={14}
          fontWeight={700}
          textAnchor="middle"
          fill="currentColor"
          stroke="none"
          fontFamily="monospace"
        >
          {middle}
        </text>
      )}
      {ports.inputs.map((port, i) =>
        port === 'clk' ? (
          <path
            key={port}
            d={`M8 ${at(i, ports.inputs.length) - 5}L14 ${at(i, ports.inputs.length)}L8 ${at(i, ports.inputs.length) + 5}`}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.4}
          />
        ) : (
          <text
            key={port}
            x={14}
            y={at(i, ports.inputs.length) + 3}
            fontSize={port.length > 2 ? 7 : 8}
            fill="currentColor"
            stroke="none"
          >
            {name(port)}
          </text>
        ),
      )}
      {ports.outputs.map((port, i) => (
        <text
          key={port}
          x={width - 13}
          y={at(i, ports.outputs.length) + 3}
          fontSize={port.length > 2 ? 7 : 8}
          fill="currentColor"
          stroke="none"
          textAnchor="end"
        >
          {name(port)}
        </text>
      ))}
    </g>
  );
}

export function ElementBody({
  element,
  state,
  label,
  block,
}: {
  element: SheetElement;
  state: SheetState;
  label: string;
  /** For a block: what it was made from. */
  block?: SheetBlock;
}) {
  const w = SIZE * CELL;
  const level = (port: string) => state.levels[`${element.id}.${port}`] === true;
  const text = { fontSize: 11, fontWeight: 700, textAnchor: 'middle' as const, stroke: 'none' };
  // A flip-flop with PRE and CLR is taller, and drawn as a box with every pin named.
  if (element.preset) return <BoxBody element={element} />;
  switch (element.kind) {
    case 'SPLIT':
    case 'ROM':
    case 'MUL':
    case 'DIV':
    case 'SHL':
    case 'NEG':
    case 'BITC':
      return <BoxBody element={element} />;
    case 'SHIFT':
      return (
        <g data-value={state.store[element.id]?.[0] ?? 0}>
          <BoxBody element={element} middle={String(state.store[element.id]?.[0] ?? 0)} />
        </g>
      );
    case 'PROBE': {
      const { w: across, h: down } = sheetSize(element);
      const ports = sheetPorts(element).inputs;
      const odd = ports.map((port) => state.unknown[`${element.id}.${port}`]).find(Boolean);
      const value = ports.reduce((sum, port, bit) => sum + (level(port) ? 1 << bit : 0), 0);
      // One wire shows 0 or 1; a bus its value, with its hex digits when it is wider.
      const shown = odd
        ? odd.toUpperCase()
        : ports.length === 1
          ? String(value)
          : ports.length > 4
            ? `${value} (${value.toString(16).toUpperCase()}h)`
            : String(value);
      return (
        <g data-value={odd ? -1 : value} data-unknown={odd}>
          <rect
            x={10}
            y={6}
            width={across * CELL - 16}
            height={down * CELL - 12}
            rx={10}
            fill="var(--color-surface)"
            stroke="currentColor"
            strokeWidth={1.6}
            strokeDasharray="4 3"
          />
          <text
            x={(across * CELL) / 2 + 3}
            y={(down * CELL) / 2 + 5}
            textAnchor="middle"
            fontSize={ports.length > 4 ? 11 : 15}
            fontWeight={700}
            fontFamily="monospace"
            fill={odd ? 'var(--color-danger)' : 'currentColor'}
            stroke="none"
          >
            {shown}
          </text>
        </g>
      );
    }
    case 'TX':
    case 'RX': {
      const height = 2 * CELL;
      // A flag with the tunnel's name: pointing in at a sending end, out at a receiving one.
      const d =
        element.kind === 'TX'
          ? `M12 ${height / 2}L22 8H${w - 4}V${height - 8}H22Z`
          : `M4 8H${w - 22}L${w - 12} ${height / 2}L${w - 22} ${height - 8}H4Z`;
      return (
        <g>
          <path d={d} fill="var(--color-mat-soft)" stroke="currentColor" strokeWidth={1.6} />
          <text
            x={element.kind === 'TX' ? w / 2 + 6 : w / 2 - 10}
            y={height / 2 + 4}
            textAnchor="middle"
            fontSize={11}
            fontWeight={700}
            fill="currentColor"
            stroke="none"
          >
            {label}
          </text>
        </g>
      );
    }
    case 'TRI':
      return (
        <g>
          <path
            d={`M14 ${CELL - 8}L${w - 10} ${w / 2}L14 ${w - CELL + 8}Z`}
            fill="var(--color-surface)"
            stroke="currentColor"
            strokeWidth={1.6}
          />
          <text x={16} y={2 * CELL + 13} fontSize={7} fill="currentColor" stroke="none">
            EN
          </text>
        </g>
      );
    case 'PULLU':
    case 'PULLD': {
      const middle = CELL;
      return (
        <g>
          <path
            d={`M8 ${middle}h8l4-8 8 16 8-16 8 16 4-8h${w - 64}`}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.6}
          />
          <text x={12} y={12} fontSize={9} fontWeight={700} fill="currentColor" stroke="none">
            {element.kind === 'PULLU' ? '↑1' : '↓0'}
          </text>
        </g>
      );
    }
    case 'SRL':
    case 'DL':
    case 'SRFF':
    case 'MUX4':
    case 'MUX8':
    case 'DMX4':
    case 'ENC4':
    case 'PENC':
    case 'CMP4':
      return <BoxBody element={element} />;
    case 'ADD4':
    case 'SUB4': {
      // The answer, in decimal, with the carry or borrow: 9 + 9 shows 18, 4 − 9 shows −5.
      const word = (letter: string) =>
        [0, 1, 2, 3].reduce((sum, bit) => sum + (level(`${letter}${bit}`) ? 1 << bit : 0), 0);
      const value =
        element.kind === 'ADD4'
          ? word('s') + (level('cout') ? 16 : 0)
          : word('d') - (level('bout') ? 16 : 0);
      return (
        <g data-value={value}>
          <BoxBody element={element} middle={String(value).replace('-', '−')} />
        </g>
      );
    }
    case 'input':
      return (
        <g>
          <rect
            x={10}
            y={14}
            width={w - 26}
            height={w - 28}
            rx={8}
            fill={level('q') ? HIGH : 'var(--color-surface)'}
            stroke="currentColor"
            strokeWidth={1.6}
          />
          <text x={w / 2 - 3} y={w / 2 + 4} {...text} fill="currentColor">
            {level('q') ? '1' : '0'}
          </text>
        </g>
      );
    case 'button':
      // A round cap on a base, lit while it is held.
      return (
        <g>
          <rect
            x={9}
            y={w / 2 + 6}
            width={w - 24}
            height={10}
            rx={3}
            fill="var(--color-surface)"
            stroke="currentColor"
            strokeWidth={1.6}
          />
          <circle
            cx={w / 2 - 3}
            cy={w / 2 - (level('q') ? 0 : 3)}
            r={12}
            fill={level('q') ? HIGH : 'var(--color-surface)'}
            stroke="currentColor"
            strokeWidth={1.6}
          />
        </g>
      );
    case 'const':
      return (
        <g>
          <rect
            x={18}
            y={18}
            width={w - 38}
            height={w - 36}
            rx={4}
            fill={level('q') ? HIGH : 'var(--color-surface)'}
            stroke="currentColor"
            strokeWidth={1.6}
          />
          <text x={w / 2 - 1} y={w / 2 + 4} {...text} fill="currentColor">
            {level('q') ? '1' : '0'}
          </text>
        </g>
      );
    case 'output':
      return (
        <g data-unknown={state.unknown[`${element.id}.a`]}>
          <circle
            cx={w / 2 + 4}
            cy={w / 2}
            r={16}
            fill={level('a') ? HIGH : 'var(--color-surface)'}
            stroke="currentColor"
            strokeWidth={1.6}
          />
          <path
            d={`M${w / 2 - 7} ${w / 2 - 11}L${w / 2 + 15} ${w / 2 + 11}M${w / 2 + 15} ${w / 2 - 11}L${w / 2 - 7} ${w / 2 + 11}`}
            stroke="currentColor"
            strokeWidth={1.2}
            opacity={0.5}
          />
          {/* An unknown level lights nothing: a question mark says it is not known. */}
          {state.unknown[`${element.id}.a`] && (
            <text
              x={w / 2 + 4}
              y={w / 2 + 6}
              textAnchor="middle"
              fontSize={18}
              fontWeight={700}
              fill="var(--color-danger)"
              stroke="none"
            >
              ?
            </text>
          )}
        </g>
      );
    case 'clock':
      return (
        <g>
          <rect
            x={8}
            y={14}
            width={w - 22}
            height={w - 28}
            rx={4}
            fill="var(--color-surface)"
            stroke="currentColor"
            strokeWidth={1.6}
          />
          <path
            d={`M16 ${w / 2 + 8}H24V${w / 2 - 8}H34V${w / 2 + 8}H44V${w / 2 - 8}H50`}
            fill="none"
            stroke={level('q') ? HIGH : 'currentColor'}
            strokeWidth={2}
          />
          <text x={w / 2 - 3} y={w - 3} {...text} fontSize={9} fill="var(--color-ink-soft)">
            {element.hz ?? 1} Hz
          </text>
        </g>
      );
    case 'MUX':
    case 'FA':
    case 'JKFF':
    case 'TFF': {
      const ports = sheetPorts(element);
      const name = { MUX: 'MUX', FA: 'Σ', JKFF: 'JK', TFF: 'T' }[element.kind];
      const pinName: Record<string, string> = {
        a: 'A',
        b: 'B',
        sel: 'S',
        cin: 'Ci',
        s: 'S',
        cout: 'Co',
        j: 'J',
        k: 'K',
        t: 'T',
        q: 'Q',
        nq: 'Q̅',
        y: 'Y',
        clk: '',
      };
      const at = (index: number, count: number) => (w * (index + 1)) / (count + 1);
      return (
        <g>
          {element.kind === 'MUX' ? (
            <path
              d={`M8 4L${w - 8} 16V${w - 16}L8 ${w - 4}Z`}
              fill="var(--color-surface)"
              stroke="currentColor"
              strokeWidth={1.6}
            />
          ) : (
            <rect
              x={8}
              y={6}
              width={w - 16}
              height={w - 12}
              rx={3}
              fill="var(--color-surface)"
              stroke="currentColor"
              strokeWidth={1.6}
            />
          )}
          <text x={w / 2} y={w / 2 + 4} {...text} fontSize={10} fill="var(--color-ink-soft)">
            {name}
          </text>
          {ports.inputs.map((port, i) =>
            port === 'clk' ? (
              <path
                key={port}
                d={`M8 ${at(i, ports.inputs.length) - 6}L15 ${at(i, ports.inputs.length)}L8 ${at(i, ports.inputs.length) + 6}`}
                fill="none"
                stroke="currentColor"
                strokeWidth={1.4}
              />
            ) : (
              <text
                key={port}
                x={13}
                y={at(i, ports.inputs.length) + 3.5}
                fontSize={9}
                fill="currentColor"
                stroke="none"
              >
                {pinName[port]}
              </text>
            ),
          )}
          {ports.outputs.map((port, i) => (
            <text
              key={port}
              x={w - 12}
              y={at(i, ports.outputs.length) + 3.5}
              fontSize={9}
              fill="currentColor"
              stroke="none"
              textAnchor="end"
            >
              {pinName[port]}
            </text>
          ))}
        </g>
      );
    }
    case 'SUB': {
      const { w: across, h: down } = sheetSize(element);
      const [width, height] = [across * CELL, down * CELL];
      const ports = sheetPorts(element);
      const names = block ? blockPinNames(block) : { inputs: [], outputs: [] };
      const at = (index: number, count: number) => (height * (index + 1)) / (count + 1);
      // Pin names are cut short to fit inside the block.
      const short = (name = '') => (name.length > 5 ? `${name.slice(0, 4)}…` : name);
      return (
        <g>
          <rect
            x={8}
            y={4}
            width={width - 16}
            height={height - 8}
            rx={6}
            fill="var(--color-mat-soft)"
            stroke="currentColor"
            strokeWidth={1.8}
          />
          <text x={width / 2} y={16} {...text} fontSize={9} fill="var(--color-mat-deep)">
            {block?.name ?? '?'}
          </text>
          {ports.inputs.map((port, i) => (
            <text
              key={port}
              x={15}
              y={at(i, ports.inputs.length) + 3}
              fontSize={8}
              fill="currentColor"
              stroke="none"
            >
              {short(names.inputs[i])}
            </text>
          ))}
          {ports.outputs.map((port, i) => (
            <text
              key={port}
              x={width - 14}
              y={at(i, ports.outputs.length) + 3}
              fontSize={8}
              fill="currentColor"
              stroke="none"
              textAnchor="end"
            >
              {short(names.outputs[i])}
            </text>
          ))}
        </g>
      );
    }
    case 'DEC':
    case 'BCD7':
    case 'CNT':
    case 'REG':
    case 'RAM': {
      const { w: across, h: down } = sheetSize(element);
      const [width, height] = [across * CELL, down * CELL];
      const ports = sheetPorts(element);
      const at = (index: number, count: number) => (height * (index + 1)) / (count + 1);
      const words = state.store[element.id] ?? [0];
      const address = ports.inputs
        .filter((port) => /^a[0-9]$/.test(port))
        .reduce((sum, port, bit) => sum + (level(port) ? 1 << bit : 0), 0);
      // What the block holds, shown inside it: the count, the value, or the word at the address.
      const code = [0, 1, 2, 3].reduce((sum, bit) => sum + (level(`d${bit}`) ? 1 << bit : 0), 0);
      const shown =
        element.kind === 'DEC'
          ? '2→4'
          : element.kind === 'BCD7'
            ? code <= 9
              ? String(code)
              : '–'
            : element.kind === 'RAM'
              ? `[${address.toString(16).toUpperCase()}]=${(words[address] ?? 0).toString(16).toUpperCase()}`
              : String(words[0]);
      return (
        <g
          data-value={
            element.kind === 'DEC'
              ? undefined
              : element.kind === 'BCD7'
                ? code
                : words[element.kind === 'RAM' ? address : 0]
          }
        >
          <rect
            x={8}
            y={4}
            width={width - 16}
            height={height - 8}
            rx={3}
            fill="var(--color-surface)"
            stroke="currentColor"
            strokeWidth={1.6}
          />
          <text x={width / 2} y={18} {...text} fontSize={10} fill="var(--color-ink-soft)">
            {element.kind === 'RAM'
              ? `RAM ${1 << (element.addr ?? 4)}×${element.bits ?? 4}`
              : element.kind === 'BCD7'
                ? 'BCD→7'
                : element.kind}
          </text>
          <text
            x={width / 2}
            y={height / 2 + 5}
            {...text}
            fontSize={element.kind === 'RAM' ? 11 : 15}
            fill="currentColor"
            fontFamily="monospace"
          >
            {shown}
          </text>
          {ports.inputs.map((port, i) =>
            port === 'clk' ? (
              <path
                key={port}
                d={`M8 ${at(i, ports.inputs.length) - 5}L14 ${at(i, ports.inputs.length)}L8 ${at(i, ports.inputs.length) + 5}`}
                fill="none"
                stroke="currentColor"
                strokeWidth={1.4}
              />
            ) : (
              <text
                key={port}
                x={15}
                y={at(i, ports.inputs.length) + 3}
                fontSize={8}
                fill="currentColor"
                stroke="none"
              >
                {port.toUpperCase()}
              </text>
            ),
          )}
          {ports.outputs.map((port, i) => (
            <text
              key={port}
              x={width - 14}
              y={at(i, ports.outputs.length) + 3}
              fontSize={8}
              fill="currentColor"
              stroke="none"
              textAnchor="end"
            >
              {port.toUpperCase()}
            </text>
          ))}
        </g>
      );
    }
    case 'SEG7': {
      const width = 4 * CELL;
      const height = 9 * CELL;
      const ports = sheetPorts(element).inputs;
      const lit = SEGMENTS.filter((segment) => level(segment)).join('');
      const digit = sevenSegmentDigit(lit);
      // The digit's corner, size and the segments' ends, as a display draws them.
      const [ox, oy, across, down] = [42, 52, 34, 112];
      const half = oy + down / 2;
      const runs: Record<string, [number, number, number, number]> = {
        a: [ox + 5, oy, ox + across - 5, oy],
        b: [ox + across, oy + 5, ox + across, half - 5],
        c: [ox + across, half + 5, ox + across, oy + down - 5],
        d: [ox + 5, oy + down, ox + across - 5, oy + down],
        e: [ox, half + 5, ox, oy + down - 5],
        f: [ox, oy + 5, ox, half - 5],
        g: [ox + 5, half, ox + across - 5, half],
      };
      return (
        <g data-lit={lit} data-value={digit ?? -1}>
          <rect
            x={8}
            y={4}
            width={width - 14}
            height={height - 8}
            rx={4}
            fill="#1b1d1f"
            stroke="currentColor"
            strokeWidth={1.6}
          />
          {SEGMENTS.map((segment) => {
            const [x1, y1, x2, y2] = runs[segment]!;
            return (
              <line
                key={segment}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={level(segment) ? SEGMENT_ON : SEGMENT_OFF}
                strokeWidth={7}
                strokeLinecap="round"
              />
            );
          })}
          <circle
            cx={ox + across + 11}
            cy={oy + down}
            r={4}
            fill={level('dp') ? SEGMENT_ON : SEGMENT_OFF}
          />
          {/* Each pin's name, beside it inside the display. */}
          {ports.map((port, i) => (
            <text
              key={port}
              x={13}
              y={(height * (i + 1)) / (ports.length + 1) + 3}
              fontSize={8}
              fill="#c9c9c9"
              stroke="none"
            >
              {port}
            </text>
          ))}
        </g>
      );
    }
    case 'HEX': {
      const value = [0, 1, 2, 3].reduce((sum, bit) => sum + (level(`d${bit}`) ? 1 << bit : 0), 0);
      return (
        <g data-value={value}>
          <rect
            x={8}
            y={4}
            width={w - 14}
            height={w - 8}
            rx={4}
            fill="#1b1d1f"
            stroke="currentColor"
            strokeWidth={1.6}
          />
          <text
            x={w / 2 + 2}
            y={w / 2 + 14}
            textAnchor="middle"
            fontSize={36}
            fontWeight={700}
            fill="#ff4433"
            stroke="none"
            fontFamily="monospace"
          >
            {value.toString(16).toUpperCase()}
          </text>
        </g>
      );
    }
    case 'DFF':
      return (
        <g>
          <rect
            x={8}
            y={6}
            width={w - 16}
            height={w - 12}
            rx={3}
            fill="var(--color-surface)"
            stroke="currentColor"
            strokeWidth={1.6}
          />
          {/* The clock input's triangle, and the pins named. */}
          <path
            d={`M8 ${2 * CELL - 6}L15 ${2 * CELL}L8 ${2 * CELL + 6}`}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.4}
          />
          <text x={18} y={CELL + 4} fontSize={10} fill="currentColor" stroke="none">
            D
          </text>
          <text
            x={w - 14}
            y={CELL + 4}
            fontSize={10}
            fill="currentColor"
            stroke="none"
            textAnchor="end"
          >
            Q
          </text>
          <text
            x={w - 14}
            y={2 * CELL + 4}
            fontSize={10}
            fill="currentColor"
            stroke="none"
            textAnchor="end"
          >
            Q̅
          </text>
        </g>
      );
    default:
      return (
        <g>
          <GateBody kind={element.kind} />
          <text x={w / 2} y={w - 1} {...text} fontSize={9} fill="var(--color-ink-soft)">
            {label}
          </text>
        </g>
      );
  }
}
