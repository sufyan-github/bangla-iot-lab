import { describe, expect, it } from 'vitest';
import { PREHASH_PATTERN, prehashPassword } from './password';

describe('the browser half of password hashing', () => {
  it('gives 43 characters the server accepts, the same each time', async () => {
    const a = await prehashPassword('a long enough password', 'Rahima@Example.com', 1000);
    expect(a).toMatch(new RegExp(PREHASH_PATTERN));
    expect(await prehashPassword('a long enough password', ' rahima@example.com ', 1000)).toBe(a);
  });

  it('differs for another account or another password', async () => {
    const a = await prehashPassword('a long enough password', 'rahima@example.com', 1000);
    expect(await prehashPassword('a long enough password', 'karim@example.com', 1000)).not.toBe(a);
    expect(await prehashPassword('a long enough passwore', 'rahima@example.com', 1000)).not.toBe(a);
  });

  it('keeps giving the value stored passwords depend on', async () => {
    // Fixed forever: if this changes, every account is locked out (see password.ts).
    expect(await prehashPassword('correct horse battery', 'test@example.com')).toBe(
      '-EnW1BEoJoMfJmJLIBwQkomCtS0G8TL4idhX2Ltw2fM',
    );
  });
});
