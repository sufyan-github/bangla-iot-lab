/**
 * The browser's half of password hashing (D-146). The server runs on
 * Cloudflare's free plan, whose 10 ms of CPU a request fits only 50,000 rounds
 * of PBKDF2. So the browser first runs 600,000 rounds itself (OWASP's 2023
 * figure for PBKDF2-SHA256) and sends only the result; the server then hashes
 * that again with its own random salt. A stolen database is as hard to crack
 * as 650,000 rounds, and the password itself never leaves the device.
 *
 * The salt is the lab's name and the account's sign-in name (an email, or a
 * learner's chosen name), lower-cased, so the same password gives a different
 * result on every account.
 *
 * NEVER CHANGE these values: every stored password depends on them, and a
 * change would lock every account out until it reset its password. A new
 * scheme needs a new version prefix and a way to move accounts over.
 */
export const PREHASH_VERSION = 'v1';
export const PREHASH_ROUNDS = 600_000;
const SALT_PREFIX = 'bangla-iot-lab/password/v1/';

/** Passwords are at least this long; the server sees only the hash, so the page checks. */
export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 200;

/** What the browser sends in place of a password: 32 bytes, base64url, 43 characters. */
export const PREHASH_PATTERN = '^[A-Za-z0-9_-]{43}$';

/** The account's sign-in name as the salt sees it. */
export const saltName = (identifier: string) => identifier.trim().toLowerCase();

/**
 * The parts of Web Crypto used here. Browsers, Node and Workers all have
 * them; this package's settings name no platform, so they are declared here.
 */
interface WebCrypto {
  subtle: {
    importKey(
      format: 'raw',
      key: Uint8Array,
      algorithm: 'PBKDF2',
      extractable: false,
      usages: ['deriveBits'],
    ): Promise<unknown>;
    deriveBits(
      algorithm: { name: 'PBKDF2'; hash: 'SHA-256'; salt: Uint8Array; iterations: number },
      key: unknown,
      length: number,
    ): Promise<ArrayBuffer>;
  };
}
const platform = globalThis as unknown as {
  crypto: WebCrypto;
  btoa(binary: string): string;
  TextEncoder: new () => { encode(text: string): Uint8Array };
};

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return platform.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * The value to send for `password`, given what the person typed and the
 * account's email or sign-in name. Takes about half a second to a second on a
 * low-cost phone. `rounds` is for tests only.
 */
export async function prehashPassword(
  password: string,
  identifier: string,
  rounds: number = PREHASH_ROUNDS,
): Promise<string> {
  const encoder = new platform.TextEncoder();
  const key = await platform.crypto.subtle.importKey(
    'raw',
    encoder.encode(password.normalize('NFC')),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await platform.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: encoder.encode(SALT_PREFIX + saltName(identifier)),
      iterations: rounds,
    },
    key,
    256,
  );
  return base64Url(new Uint8Array(bits));
}
