import { useQuery } from '@tanstack/react-query';
import { useVisitor } from '../account/visitor';
import { projectStore } from './projects';

/**
 * The circuits on this device, for whoever is using it with an account. A
 * visitor is shown none (D-150): on a shared computer they are someone else's.
 */
export function useMyProjects() {
  const visitor = useVisitor();
  return useQuery({
    queryKey: ['projects', visitor],
    queryFn: () => (visitor ? [] : projectStore.list()),
  });
}
