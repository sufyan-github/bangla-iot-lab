import { describe, expect, it } from 'vitest';
import { dummyHash, hashPassword, verifyPassword } from './password';

describe('password hashing (PBKDF2-SHA256, D-146)', () => {
  it('accepts the right password and refuses a wrong one', async () => {
    const stored = await hashPassword('correct horse battery', 50_000);
    expect(stored).toMatch(/^pbkdf2-sha256\$50000\$/);
    expect(await verifyPassword('correct horse battery', stored)).toBe(true);
    expect(await verifyPassword('correct horse batterY', stored)).toBe(false);
  });

  it('salts every hash', async () => {
    expect(await hashPassword('same password', 10_000)).not.toBe(
      await hashPassword('same password', 10_000),
    );
  });

  it('refuses rounds Cloudflare would not run, and odd stored values', async () => {
    await expect(hashPassword('x'.repeat(12), 100_001)).rejects.toThrow();
    await expect(hashPassword('x'.repeat(12), 5_000)).rejects.toThrow();
    expect(await verifyPassword('anything', 'scrypt$1$2$3$4$5')).toBe(false);
    expect(await verifyPassword('anything', 'pbkdf2-sha256$200000$AA$AA')).toBe(false);
    expect(await verifyPassword('anything', dummyHash(10_000))).toBe(false);
  });

  it('treats the same letters typed two ways as the same password', async () => {
    // "é" as one character, then as e + combining accent.
    const stored = await hashPassword('caf\u00e9 caf\u00e9 caf\u00e9', 10_000);
    expect(await verifyPassword('cafe\u0301 cafe\u0301 cafe\u0301', stored)).toBe(true);
  });
});
