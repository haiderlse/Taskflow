import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ScreenShell } from '../components/ScreenShell';
import { LoadError } from '../components/LoadError';
import { NewPersonForm } from '../components/people/NewPersonForm';
import { AskedBy } from '../components/people/AskedBy';
import { EmptyState } from '../components/EmptyState';
import { Loading } from '../components/Loading';
import { useToday } from '../lib/useToday';
import { PRIMARY, SECONDARY, plural } from '../components/ui';
import { usePeople } from '../api/people';
import type { PersonSummary } from '../shared/exec/peopleSchemas';

/** "Buyer · Example Foods": only the parts that are set. */
const about = (person: PersonSummary): string => [person.role, person.org].filter(Boolean).join(' · ');

/** Everyone Ali works with: who they are, how much they have asked for that is still open, and how much is waiting on them. */
export default function People() {
  const [adding, setAdding] = useState(false);
  const people = usePeople();
  const { today, ready } = useToday();
  return (
    <ScreenShell title="People" subtitle="Who asked for what, and who you are waiting on." actions={<button type="button" aria-expanded={adding} onClick={() => setAdding(!adding)} className={adding ? SECONDARY : PRIMARY}>{adding ? 'Close' : 'New person'}</button>}>
      {adding && <NewPersonForm />}
      {people.isError && <LoadError what="the people" error={people.error} onRetry={() => void people.refetch()} />}
      {!people.data && !people.isError && <Loading what="the people" />}
      {people.data && people.data.length === 0 && <EmptyState title="Nobody added yet.">A person’s page gathers everything they asked you for, everything you are waiting on them for, and your notes about them.</EmptyState>}
      {people.data && people.data.length > 0 && (
        <ul aria-label="People" className="divide-y divide-line dark:divide-edge">
          {people.data.map((person) => (
            <li key={person.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
              <p className="min-w-0">
                <Link to={`/people/${person.id}`} className="font-medium hover:underline">{person.name}</Link>
                {about(person) && <span className="text-sm text-ink-muted">{` · ${about(person)}`}</span>}
              </p>
              <p className="text-sm text-ink-muted">{`${plural(person.openAsks, 'open ask')} · ${person.openWaiting} waiting on them`}</p>
            </li>
          ))}
        </ul>
      )}
      {people.data && ready && <AskedBy people={people.data} today={today} />}
    </ScreenShell>
  );
}
