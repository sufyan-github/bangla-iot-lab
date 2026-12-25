/**
 * Lets the lab's server call the compiler on Google Cloud Run (D-154). Google
 * itself turns away every call without an identity it knows, before a
 * container starts, so nobody else can use up the free allowance and the
 * compiler holds no secret that a sketch could read.
 *
 * The server signs a short note with the service account's key (a Worker
 * secret), and Google gives an identity token for it, good for an hour.
 */
interface ServiceAccountKey {
  client_email: string;
  private_key: string;
}

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
/** A token is replaced this long before it ends. */
const SPARE_MS = 5 * 60 * 1000;

let kept: { audience: string; keyText: string; token: string; until: number } | null = null;

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const encoded = (value: unknown) => base64url(new TextEncoder().encode(JSON.stringify(value)));

async function signed(key: ServiceAccountKey, audience: string, now: number): Promise<string> {
  const der = Uint8Array.from(
    atob(key.private_key.replace(/-----[^-]+-----|\s/g, '')),
    (character) => character.charCodeAt(0),
  );
  const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const signingKey = await crypto.subtle.importKey('pkcs8', der, algorithm, false, ['sign']);
  const seconds = Math.floor(now / 1000);
  const note = `${encoded({ alg: 'RS256', typ: 'JWT' })}.${encoded({
    iss: key.client_email,
    sub: key.client_email,
    aud: TOKEN_URL,
    target_audience: audience,
    iat: seconds,
    exp: seconds + 600,
  })}`;
  const signature = await crypto.subtle.sign(
    algorithm.name,
    signingKey,
    new TextEncoder().encode(note),
  );
  return `${note}.${base64url(new Uint8Array(signature))}`;
}

/** An identity token for the compiler at `audience`; throws, without the key, when Google gives none. */
export async function identityToken(keyText: string, audience: string): Promise<string> {
  const now = Date.now();
  if (kept?.audience === audience && kept.keyText === keyText && kept.until > now) {
    return kept.token;
  }
  let key: ServiceAccountKey;
  try {
    key = JSON.parse(keyText) as ServiceAccountKey;
  } catch {
    throw new Error('COMPILE_KEY is not the JSON key of a service account');
  }
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: await signed(key, audience, now),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Google gave no identity token (${response.status})`);
  const { id_token: token } = (await response.json()) as { id_token?: string };
  if (!token) throw new Error('Google gave no identity token');
  kept = { audience, keyText, token, until: now + 60 * 60 * 1000 - SPARE_MS };
  return token;
}
