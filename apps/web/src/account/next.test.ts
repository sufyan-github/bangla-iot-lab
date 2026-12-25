import { describe, expect, it } from 'vitest';
import { safeNext } from './next';

describe('the way back after signing in', () => {
  it('goes to pages of this site', () => {
    expect(safeNext('/start/new')).toBe('/start/new');
    expect(safeNext('/logic?tab=sheet&eq=A%2BB')).toBe('/logic?tab=sheet&eq=A%2BB');
  });
  it('never to another site, nor round to the account page', () => {
    for (const bad of [
      '//evil.example',
      '/\\evil.example',
      'https://evil.example',
      'javascript:alert(1)',
      '/\t/evil.example',
      '/account',
      '/account?next=/x',
      '',
      null,
    ])
      expect(safeNext(bad), String(bad)).toBeNull();
  });
});
