import { create } from 'zustand';
import { API_URL, LAB_ONLY } from '../api';

/** Who is signed in, as the API describes them. */
export interface Me {
  user: {
    id: string;
    kind: 'adult' | 'learner';
    displayName: string;
    locale: string;
    /** A learner who signed up on their own. */
    ownAccount?: boolean;
    /**
     * staff: an adult in a school; individual: an adult in no school, or a
     * learner with their own account; class: a learner only through classes.
     */
    account: 'staff' | 'individual' | 'class';
    /** A learner's own sign-in name, if they have one. */
    username: string | null;
    /** "platform_admin" for the lab's owners. */
    platformRole: string | null;
    /** The email or sign-in name its password is hashed with in the browser (D-146). */
    signInName?: string | null;
    /** D-146: whether the account's history is kept in full, and until when. */
    plan?: 'free' | 'paid';
    paidUntil?: string | null;
    /** When the account was made (D-149). */
    memberSince?: string | null;
  };
  schools: {
    schoolId: string;
    schoolName: string;
    role: string;
    /** Whether the school works yet: waiting for the owner's approval, working, or suspended. */
    schoolStatus: 'pending' | 'active' | 'suspended';
  }[];
  classes: { classId: string; className: string; grade: number; pseudonym: string }[];
}

export interface ClassSummary {
  id: string;
  schoolId: string;
  name: string;
  grade: number;
  joinCodeExpiresAt: string | null;
  learners: number;
}

export interface Learner {
  enrolment: string;
  pseudonym: string;
  joinedAt: string;
}

/** An answer from the API: the body, or the error code it gave (or "offline"). */
export type Answer<T> = { ok: true; value: T } | { ok: false; error: string };

/** Calls the API with the session cookie. Never throws. */
export async function call<T>(path: string, body?: unknown): Promise<Answer<T>> {
  // A build with no server asks nothing of one.
  if (LAB_ONLY) return { ok: false, error: 'lab-only' };
  try {
    const response = await fetch(`${API_URL}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'include',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = (await response.json().catch(() => null)) as { error?: string } | null;
    if (!response.ok) return { ok: false, error: json?.error ?? `status-${response.status}` };
    // A page in place of an answer: not the lab's server, but a network's own sign-in page
    // (a school's or a café's Wi-Fi), or a host with no server behind it.
    if (json === null) return { ok: false, error: 'offline' };
    return { ok: true, value: json as T };
  } catch {
    return { ok: false, error: 'offline' };
  }
}

/**
 * The last account seen signed in on this device (D-146). The lab needs a
 * sign-in, but students often have no connection: offline, the remembered
 * account lets the lab open, and the server checks again once it is back.
 */
const REMEMBERED = 'banglalab.account';
function remembered(): Me | null {
  try {
    const text = localStorage.getItem(REMEMBERED);
    return text ? (JSON.parse(text) as Me) : null;
  } catch {
    return null;
  }
}
/** Whether someone was signed in here before, as far as this device knows (D-150). */
export const accountRemembered = () => remembered() !== null;
function remember(me: Me | null): void {
  try {
    if (me) localStorage.setItem(REMEMBERED, JSON.stringify(me));
    else localStorage.removeItem(REMEMBERED);
  } catch {
    // Private mode: nothing is remembered.
  }
}

/**
 * Whose work this page shows and keeps (D-151): the account signed in, or,
 * until the server has answered, the one remembered here. Null for nobody.
 */
export function accountId(me: Me | null | undefined = useAccount.getState().me): string | null {
  if (LAB_ONLY) return null;
  return (me === undefined ? remembered() : me)?.user.id ?? null;
}

/** The account, as far as this page knows: undefined while asking, null when signed out. */
export const useAccount = create<{
  me: Me | null | undefined;
  refresh(): Promise<void>;
  signOut(): Promise<void>;
}>((set) => ({
  me: undefined,
  async refresh() {
    if (LAB_ONLY) {
      set({ me: null });
      return;
    }
    const answer = await call<Me>('/v1/me');
    // Only the API's own "signed out" signs the page out. Too many requests, or no
    // connection, says nothing about the session: keep what was known.
    if (!answer.ok && answer.error !== 'signed-out') {
      set((state) => ({ me: state.me === undefined ? remembered() : state.me }));
      return;
    }
    const me = answer.ok ? answer.value : null;
    remember(me);
    set({ me });
    // Progress made while offline goes now.
    if (answer.ok && answer.value.user.account !== 'staff') {
      const { flushProgress } = await import('./outbox');
      void flushProgress();
    }
  },
  async signOut() {
    // This account's waiting progress leaves the device with it, and its circuits and
    // use reach the account: the next person here is not shown them, nor sends them.
    const me = useAccount.getState().me;
    if (me) {
      const { saveWaiting } = await import('./autosave');
      const { settleUsage } = await import('./usage');
      await Promise.all([saveWaiting(), settleUsage()]);
      const { forgetProgress } = await import('./outbox');
      await forgetProgress(me.user.id);
    }
    await call('/v1/auth/sign-out', {});
    remember(null);
    set({ me: null });
  },
}));

/**
 * Someone else signed in, or this person signed out, in another tab. The
 * session is the browser's, so what this tab went on to save would reach the
 * wrong account: it forgets who it was and starts again (D-151).
 */
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== REMEMBERED) return;
    const { me } = useAccount.getState();
    if (!me || remembered()?.user.id === me.user.id) return;
    useAccount.setState({ me: undefined });
    window.location.reload();
  });
}
