import { describe, expect, it } from 'vitest';
import { normalisePhone } from './phone';

describe('mobile numbers', () => {
  it('reads one number however it is typed', () => {
    for (const typed of [
      '01712345678',
      '+8801712345678',
      '8801712345678',
      '008801712345678',
      '01712-345 678',
      '০১৭১২৩৪৫৬৭৮',
      '+৮৮ ০১৭১২-৩৪৫৬৭৮',
    ])
      expect(normalisePhone(typed), typed).toBe('+8801712345678');
  });

  it('takes a number of another country with its code', () => {
    expect(normalisePhone('+44 7911 123456')).toBe('+447911123456');
  });

  it('refuses what is not a mobile number', () => {
    for (const typed of [
      '',
      '0171234567',
      '017123456789',
      '01212345678',
      '+8801212345678',
      'abc',
      '7911123456',
    ])
      expect(normalisePhone(typed), typed).toBeNull();
  });
});
