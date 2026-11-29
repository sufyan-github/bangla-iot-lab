import { describe, expect, it } from 'vitest';
import { literalColours } from './export';

describe('the notebook diagram as a file (D-121)', () => {
  it('writes the page’s colours out as ink and paper', () => {
    expect(
      literalColours(
        '<path stroke="var(--color-ink)"/><circle fill="var(--color-surface)"/>' +
          '<text fill="var(--color-danger)"/><rect fill="var(--color-amber-soft)"/>',
      ),
    ).toBe(
      '<path stroke="#000000"/><circle fill="#ffffff"/>' +
        '<text fill="#000000"/><rect fill="#ffffff"/>',
    );
  });
});
