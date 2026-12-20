import { create } from 'zustand';

/** Who is signed in, as the server describes them; only what the office needs. */
export interface Me {
  user: { id: string; displayName: string; platformRole: string | null };
}

/** An answer from the server: the body, or the error code it gave (or "offline"). */
export type Answer<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * Calls the server, which shares this page's address (D-146), with the
 * session cookie. A body makes it a POST unless another method is given.
 * Never throws.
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
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) return { ok: false, error: json.error ?? `status-${response.status}` };
    return { ok: true, value: json as T };
  } catch {
    return { ok: false, error: 'offline' };
  }
}

/** The account: undefined while asking, null when signed out. Signing in is the lab's page. */
export const useAccount = create<{ me: Me | null | undefined; refresh(): Promise<void> }>(
  (set) => ({
    me: undefined,
    async refresh() {
      const answer = await call<Me>('/v1/me');
      set({ me: answer.ok ? answer.value : null });
    },
  }),
);
