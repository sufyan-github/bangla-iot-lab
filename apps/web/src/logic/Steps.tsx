import type { SimplifyStep } from '@banglalab/simulation';
import { useT } from '../i18n';

/** The laws as they are written in a textbook, beside their names. */
const LAW: Record<SimplifyStep['law'], string> = {
  constants: 'X·1 = X, X·0 = 0, X + 0 = X, X + 1 = 1',
  xor: "X ⊕ Y = X'Y + XY'",
  demorgan: "(XY)' = X' + Y', (X + Y)' = X'Y', X'' = X",
  distribute: 'X(Y + Z) = XY + XZ',
  repeat: "XX = X, XX' = 0, X + X = X",
  absorb: 'X + XY = X',
  merge: "XY + XY' = X",
  whole: "X + X' = 1",
  shorten: "X + X'Y = X + Y",
  consensus: "XY + X'Z + YZ = XY + X'Z",
  extra: "XY + X'Z = XY + X'Z + YZ",
  kmap: '',
};

/** Steps of simplifying an equation, each with the law it used and where (D-163). */
export function Steps({ given, steps }: { given: string; steps: readonly SimplifyStep[] }) {
  const { t } = useT();
  return (
    <ol className="space-y-3" data-testid="simplify-steps">
      <li className="font-mono text-lg font-bold break-words">Y = {given}</li>
      {steps.map((step, i) => (
        <li
          key={i}
          data-testid="simplify-step"
          data-law={step.law}
          className="border-l-4 border-amber pl-3"
        >
          <span className="block font-mono text-lg font-bold break-words">Y = {step.text}</span>
          <span className="block text-sm text-ink-soft">
            {t(`simplify.law.${step.law}`)}
            {LAW[step.law] && <span className="font-mono"> {LAW[step.law]}</span>}
          </span>
          {step.used && (
            <span className="block text-sm break-words text-ink-soft">
              {t('simplify.here')} <span className="font-mono">{step.used}</span>
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}
