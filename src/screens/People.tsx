import { Link } from 'react-router-dom';
import { ScreenShell } from '../components/ScreenShell';
import { LoadError } from '../components/LoadError';
import { NewPersonForm } from '../components/people/NewPersonForm';
import { plural } from '../components/ui';
import { usePeople } from '../api/people';
import type { PersonSummary } from '../shared/exec/peopleSchemas';

/** "Buyer · Example Foods": only the parts that are set. */
const about = (person: PersonSummary): string => [person.role, person.org].filter(Boolean).join(' · ');

/** Everyone Ali works with: who they are, how much they have asked for that is still open, and how much is waiting on them. */
export default function People() {
  const people = usePeople();
  return (
    <ScreenShell title="People">
      <NewPersonForm />
      {people.isError && <LoadError what="the people" error={people.error} onRetry={() => void people.refetch()} />}
      {!people.data && !people.isError && <p className="text-ink-muted">Loading…</p>}
      {people.data && people.data.length === 0 && <p className="text-ink-muted">No people yet. Add someone above; the open tasks that name them will show on their page.</p>}
      {people.data && people.data.length > 0 && (
        <ul aria-label="People" className="divide-y divide-line dark:divide-ink-muted">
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
    </ScreenShell>
  );
}
