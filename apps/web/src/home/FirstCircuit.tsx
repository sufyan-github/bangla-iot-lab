import { useState } from 'react';
import { useT } from '../i18n';

/**
 * The first thing a visitor sees, and does (D-165): a battery, a switch and an
 * LED in one loop. Pressing the switch closes the loop and lights the LED, and
 * a line says why. Drawn plainly, without a breadboard: that comes in the lab.
 */
export function FirstCircuit() {
  const { t } = useT();
  const [on, setOn] = useState(false);
  const [tried, setTried] = useState(false);
  const flip = () => {
    setOn(!on);
    setTried(true);
  };
  const wire = on ? 'var(--color-amber)' : 'var(--color-loop)';
  const loop = 'M50 78V35H130M178 35H262V72M262 128V178H50V136';
  return (
    <figure className="m-0" data-testid="first-circuit" data-on={on}>
      <svg viewBox="0 0 320 205" className="block w-full overflow-visible">
        <path d={loop} fill="none" stroke={wire} strokeWidth="5" strokeLinecap="round" />
        {on && (
          <path
            className="wire-flow"
            d={loop}
            fill="none"
            stroke="#fff"
            strokeWidth="2"
            strokeDasharray="4 8"
            aria-hidden
          />
        )}
        {/* The battery. */}
        <g aria-hidden>
          <rect
            x="24"
            y="78"
            width="52"
            height="58"
            rx="7"
            fill="#1b1d1f"
            stroke="#fff"
            strokeOpacity="0.3"
          />
          <rect x="24" y="78" width="52" height="17" rx="6" fill="var(--color-amber)" />
          <text x="50" y="121" textAnchor="middle" fontSize="16" fontWeight="700" fill="#fff">
            {t('first.battery')}
          </text>
        </g>
        {/* The LED, and its light. */}
        <g aria-hidden>
          {on && (
            <circle className="led-glow" cx="262" cy="98" r="48" fill="#ff5a44" opacity="0.35" />
          )}
          <path d="M242 122V92a20 20 0 0 1 40 0v30z" fill={on ? '#ff5a44' : '#7a2a22'} />
          <path
            d="M250 112V94a12 12 0 0 1 8-10"
            fill="none"
            stroke="#fff"
            strokeOpacity="0.5"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <rect x="236" y="120" width="52" height="8" rx="3" fill="#d9d2c2" />
        </g>
        {/* A ring that calls to the switch until it is first pressed. */}
        {!tried && (
          <rect
            className="first-call pointer-events-none"
            x="104"
            y="0"
            width="100"
            height="70"
            rx="16"
            fill="none"
            stroke="var(--color-amber)"
            strokeWidth="3"
            aria-hidden
          />
        )}
        <g
          role="switch"
          tabIndex={0}
          aria-checked={on}
          aria-label={t('first.switch')}
          data-testid="first-switch"
          className="cursor-pointer"
          // The focus ring is for the keyboard; a mouse has just seen the lever move.
          onMouseDown={(event) => event.preventDefault()}
          onClick={flip}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            flip();
          }}
        >
          <rect
            x="110"
            y="6"
            width="88"
            height="58"
            rx="11"
            fill="#0e4439"
            stroke="var(--color-amber)"
            strokeWidth="2.5"
          />
          <circle cx="130" cy="38" r="5.5" fill="#fff" />
          <circle cx="178" cy="38" r="5.5" fill="#fff" />
          <path
            className="first-lever"
            d="M130 38H178"
            stroke="#fff"
            strokeWidth="5.5"
            strokeLinecap="round"
            style={{ transform: on ? 'none' : 'rotate(-27deg)', transformOrigin: '130px 38px' }}
          />
        </g>
      </svg>
      <figcaption
        aria-live="polite"
        data-testid="first-says"
        className="mt-2 min-h-[3.5rem] text-center text-lg font-semibold"
      >
        {t(on ? 'first.on' : tried ? 'first.off' : 'first.start')}
      </figcaption>
    </figure>
  );
}
