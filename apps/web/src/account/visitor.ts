import { create } from 'zustand';
import { LAB_ONLY } from '../api';
import { accountRemembered, useAccount, type Me } from './client';

/**
 * Visitors (D-150): anyone may look round the lab, run the example circuits,
 * read the lessons' list and try an equation. Making, changing and keeping
 * something needs an account, and the lab asks for one at that moment.
 *
 * Off in a build with no server, which has no accounts, and in the build of
 * the older browser tests (VITE_SIGN_IN_WALL=0), which work without one.
 */
export const NEEDS_ACCOUNT = !LAB_ONLY && import.meta.env.VITE_SIGN_IN_WALL !== '0';

/** Someone seen signed in here before is not taken for a visitor while the server is asked. */
const visiting = (me: Me | null | undefined) =>
  NEEDS_ACCOUNT && (me === null || (me === undefined && !accountRemembered()));

export const isVisitor = () => visiting(useAccount.getState().me);
export const useVisitor = () => useAccount((s) => visiting(s.me));

/** What the visitor was about to do, for the words that ask them to open an account. */
export type Work = 'circuit' | 'change' | 'lesson' | 'sheet';

export const useAccountPrompt = create<{
  work: Work | null;
  /** Where to come back to, to do it. */
  next: string;
  close(): void;
}>((set) => ({
  work: null,
  next: '/',
  close: () => set({ work: null }),
}));

/**
 * True when this person must open an account first, and asks them to.
 * `next` is the address that does the work once they are signed in; without
 * one they come back to the page they are on.
 */
export function needsAccount(
  work: Work,
  next: string = window.location.pathname + window.location.search,
): boolean {
  if (!isVisitor()) return false;
  useAccountPrompt.setState({ work, next });
  return true;
}
