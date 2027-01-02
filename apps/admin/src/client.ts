import { create } from 'zustand';

/** Who is here, as the office's server has made sure of, and where the lab is. */
export interface Me {
  owner: { name: string; email: string };
  lab: string;
}

/** An answer from the server: the body, or the error code it gave (or "offline"). */
export type Answer<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * Calls the office's server. Cloudflare Access stands before it (D-175): once
 * its sign-in has run out it answers with a way to sign in again, which only a
 * page can follow, so the page is loaded anew. A body makes it a POST unless
 * another method is given. Never throws.
 */
export async function call<T>(
  path: string,
  body?: unknown,
  method?: 'POST' | 'PUT',
): Promise<Answer<T>> {
  try {
    const response = await fetch(path, {
      method: body === undefined ? 'GET' : (method ?? 'POST'),
      credentials: 'same-origin',
      redirect: 'manual',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.type === 'opaqueredirect') {
      window.location.reload();
      return { ok: false, error: 'signed-out' };
    }
    const json = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) return { ok: false, error: json.error ?? `status-${response.status}` };
    return { ok: true, value: json as T };
  } catch {
    return { ok: false, error: 'offline' };
  }
}

/** The owner: undefined while asking, null when the server does not know them as one. */
export const useAccount = create<{ me: Me | null | undefined; refresh(): Promise<void> }>(
  (set) => ({
    me: undefined,
    async refresh() {
      const answer = await call<Me>('/v1/me');
      set({ me: answer.ok ? answer.value : null });
    },
  }),
);
