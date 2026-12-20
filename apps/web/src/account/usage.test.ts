import { describe, expect, it } from 'vitest';
import { pageName } from './usage';

describe('usage page names', () => {
  it('take out circuit ids and anything that is not a plain path', () => {
    expect(pageName('/lab/01a293ee-fe0f-7284-937a-58ad1653baef')).toBe('/lab/:id');
    expect(pageName('/lessons?q=আলো')).toBe('/lessons');
    expect(pageName('/account/pay')).toBe('/account/pay');
  });
});
