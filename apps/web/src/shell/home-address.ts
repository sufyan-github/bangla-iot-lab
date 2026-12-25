import { API_URL, LAB_ONLY } from '../api';

/**
 * The lab's own address (D-159). The site also answers at Cloudflare's
 * workers.dev and pages.dev addresses, and over plain http, where signing in cannot work: there
 * the server is asked for the lab's address, and the person is sent to the same
 * page of it. The server is the one place the address is written
 * (WEB_ORIGIN), so a copy of the lab with no address of its own stays put.
 */

/** Whether a page opened here may be at the wrong address. A computer's own is always right. */
export function mayBeElsewhere(here: Pick<Location, 'hostname' | 'protocol'>): boolean {
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(here.hostname)) return false;
  return /\.(workers|pages)\.dev$/.test(here.hostname) || here.protocol === 'http:';
}

/** The same page at the lab's own address, or null when this is it (or it has none). */
export function sameSpot(
  here: Pick<Location, 'origin' | 'pathname' | 'search' | 'hash'>,
  home: unknown,
): string | null {
  if (typeof home !== 'string' || !/^https:\/\/[^/]+$/.test(home) || home === here.origin) {
    return null;
  }
  return home + here.pathname + here.search + here.hash;
}

/** Sends the person on if this is not the lab's address. True: they are leaving, show nothing. */
export async function goHome(): Promise<boolean> {
  // Only where pages and server share one address is the server's answer about this site.
  if (LAB_ONLY || API_URL !== '' || !mayBeElsewhere(window.location)) return false;
  try {
    const response = await fetch('/v1/site', { signal: AbortSignal.timeout(4000) });
    const { origin } = (await response.json()) as { origin?: unknown };
    const to = sameSpot(window.location, origin);
    if (!to) return false;
    window.location.replace(to);
    return true;
  } catch {
    // No connection: the lab opens here, from what this device kept.
    return false;
  }
}
