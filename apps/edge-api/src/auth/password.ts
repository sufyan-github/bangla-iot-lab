import { fromBase64Url, sameBytes, toBase64Url } from './crypto';

/**
 * Password hashing with PBKDF2-SHA256 from Web Crypto (D-146). scrypt, which
 * apps/api uses, does not fit in the free plan's 10 ms of CPU a request.
 * Measured on Cloudflare on 20 December 2026: Workers refuse more than 100,000
 * rounds; 50,000 rounds took 7 to 9 ms of CPU and 100,000 took 16 to 22 ms.
 * The rounds are a setting (PASSWORD_ROUNDS) and are stored with each hash,
 * so they can change without breaking old ones. Stored as
 * "pbkdf2-sha256$rounds$salt$hash", salt 16 bytes, hash 32 bytes.
 */
export const MAX_ROUNDS = 100_000;
const KEY_BITS = 256;

async function derive(password: string, salt: Uint8Array, rounds: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password.normalize('NFC')),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds },
    key,
    KEY_BITS,
  );
  return new Uint8Array(bits);
}

export async function hashPassword(password: string, rounds: number): Promise<string> {
  if (!Number.isInteger(rounds) || rounds < 10_000 || rounds > MAX_ROUNDS) {
    throw new Error(`PASSWORD_ROUNDS must be a whole number from 10000 to ${MAX_ROUNDS}`);
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await derive(password, salt, rounds);
  return ['pbkdf2-sha256', rounds, toBase64Url(salt), toBase64Url(key)].join('$');
}

/** True when the password matches the stored hash. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, rounds, salt, key] = stored.split('$');
  const n = Number(rounds);
  if (kind !== 'pbkdf2-sha256' || !salt || !key || !Number.isInteger(n) || n > MAX_ROUNDS) {
    return false;
  }
  const actual = await derive(password, fromBase64Url(salt), n);
  return sameBytes(actual, fromBase64Url(key));
}

/**
 * A stored hash to check against when there is no such user, so that a wrong
 * name takes as long to refuse as a wrong password: same rounds as real ones.
 */
export const dummyHash = (rounds: number) =>
  `pbkdf2-sha256$${rounds}$${toBase64Url(new Uint8Array(16))}$${toBase64Url(new Uint8Array(32))}`;
