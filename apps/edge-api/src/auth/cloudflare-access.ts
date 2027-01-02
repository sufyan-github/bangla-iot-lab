import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

/**
 * Cloudflare Access stands before the lab office (D-175): it lets in only whom
 * the owner has allowed, and sends each request on with a token saying who it
 * is. Checking that token here means the office is shut even if Access were
 * ever switched off, or someone found a way round it.
 *
 * A Worker with static files is not handed `ctx.access`, so the token is
 * checked by its signature, with the keys Cloudflare publishes for the team.
 */
export const ACCESS_HEADER = 'cf-access-jwt-assertion';

export interface AccessSettings {
  /** The team's address, as https://<team>.cloudflareaccess.com. */
  team: string;
  /** The application's audience tag. */
  audience: string;
}

/** The settings, or null while either is missing: then no one is let in. */
export function accessSettings(env: unknown): AccessSettings | null {
  const { ACCESS_TEAM, ACCESS_AUD } = env as { ACCESS_TEAM?: string; ACCESS_AUD?: string };
  return ACCESS_TEAM && ACCESS_AUD
    ? { team: ACCESS_TEAM.replace(/\/+$/, ''), audience: ACCESS_AUD }
    : null;
}

/** One set of keys for each team, fetched once in a while rather than for each request. */
const teams = new Map<string, JWTVerifyGetKey>();
export function teamKeys(team: string): JWTVerifyGetKey {
  let keys = teams.get(team);
  if (!keys) {
    keys = createRemoteJWKSet(new URL(`${team}/cdn-cgi/access/certs`));
    teams.set(team, keys);
  }
  return keys;
}

/** The email Access has made sure of, in lower case, or null. */
export async function accessEmail(
  token: string | undefined | null,
  settings: AccessSettings,
  keys: JWTVerifyGetKey = teamKeys(settings.team),
): Promise<string | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer: settings.team,
      audience: settings.audience,
      algorithms: ['RS256'],
    });
    // A service's token has no email: the office is for a person.
    return typeof payload.email === 'string' && payload.email ? payload.email.toLowerCase() : null;
  } catch (error) {
    console.warn('office: token refused', error instanceof Error ? error.message : error);
    return null;
  }
}
