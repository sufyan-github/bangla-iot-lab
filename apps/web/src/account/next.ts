/**
 * The way back to what someone was doing before they opened an account or
 * signed in (D-150): in the address (?next=/start/new) while they are on the
 * account page, and kept on the device while they go and open their email.
 */
const KEY = 'banglalab.next';
/** As long as the emailed link works. */
const KEPT_MS = 48 * 60 * 60 * 1000;

/** The path when it is a page of this site that is not the account page itself; otherwise null. */
export function safeNext(value: string | null | undefined): string | null {
  if (!value?.startsWith('/')) return null;
  try {
    // Read as the browser reads it: "//evil.example" and "/\evil.example" are other sites.
    const url = new URL(value, 'https://lab.invalid');
    if (url.origin !== 'https://lab.invalid' || url.pathname.startsWith('/account')) return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

export const nextInAddress = () =>
  safeNext(new URLSearchParams(window.location.search).get('next'));

/** Keeps the way back until the emailed link is opened on this device. */
export function rememberNext(next: string | null): void {
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify({ next, at: Date.now() }));
    else localStorage.removeItem(KEY);
  } catch {
    // Private mode: they start from their account page instead.
  }
}

/** The way back kept earlier, once. */
export function takeNext(): string | null {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') as {
      next: string;
      at: number;
    } | null;
    localStorage.removeItem(KEY);
    return kept && Date.now() - kept.at < KEPT_MS ? safeNext(kept.next) : null;
  } catch {
    return null;
  }
}
