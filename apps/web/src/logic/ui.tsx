import type { ReactNode } from 'react';

/** Pieces the pages of the logic lab share. */

export function Card({
  title,
  testId,
  children,
}: {
  title: string;
  testId: string;
  children: ReactNode;
}) {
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

/** A choice of one, as a row of buttons. */
export function Chips<T extends string | number>({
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
