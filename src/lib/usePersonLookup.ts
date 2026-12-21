import { useMemo } from 'react';
import { usePeople } from '../api/people';
import { createPersonFinder } from '../shared/exec/people';
import type { PersonSummary } from '../shared/exec/peopleSchemas';

/** For a name as a task writes it, the person who goes by it. Nobody until the list arrives, and when it cannot be read: the link is a nicety. */
export function usePersonLookup(): (name: string | null) => PersonSummary | null {
  const people = usePeople();
  return useMemo(() => createPersonFinder(Array.isArray(people.data) ? people.data : []), [people.data]);
}
