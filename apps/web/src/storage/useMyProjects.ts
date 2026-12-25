import { useQuery } from '@tanstack/react-query';
import { accountId, useAccount } from '../account/client';
import { useVisitor } from '../account/visitor';
import { projectStore } from './projects';

/**
 * The circuits on this device of the account signed in (D-151). A visitor is
 * shown none (D-150): on a shared computer they are someone else's.
 */
export function useMyProjects() {
  const visitor = useVisitor();
  const owner = useAccount((s) => accountId(s.me));
  return useQuery({
    // Kept apart by account, so one person's list is never shown while the next one's loads.
    queryKey: ['projects', visitor ? 'visitor' : owner],
    queryFn: () => (visitor ? [] : projectStore.list()),
  });
}
