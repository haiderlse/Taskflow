import { useCreatePerson } from '../../api/people';
import { useReportError } from '../../api/errors';
import { useOpenTasks } from '../../api/tasks';
import { useSourceMarks } from '../../lib/useSourceMarks';
import { unlistedAskers } from '../../shared/exec/people';
import type { PersonSummary } from '../../shared/exec/peopleSchemas';
import { LoadError } from '../LoadError';
import { TaskLine } from '../tasks/TaskLine';
import { SECTION_TITLE, SMALL_BUTTON, plural } from '../ui';

/** The names written in "Asked by" on open tasks that have no page of their own yet: open one to see its tasks, or add the person. */
export function AskedBy({ people, today }: { people: readonly PersonSummary[]; today: string }) {
  const tasks = useOpenTasks();
  const marksOf = useSourceMarks();
  const create = useCreatePerson();
  const report = useReportError();
  const askers = unlistedAskers(people, tasks.data ?? []);
  if (tasks.isError) return <LoadError what="who asked for what" error={tasks.error} onRetry={() => void tasks.refetch()} />;
  if (askers.length === 0) return null;
  return (
    <section aria-label="Named in Asked by" className="space-y-1">
      <h2 className={SECTION_TITLE}>Named in “Asked by”</h2>
      <p className="text-sm text-ink-muted">They asked for something that is still open. Add one to keep their role, organisation and notes.</p>
      <ul className="divide-y divide-line dark:divide-edge">
        {askers.map((asker) => (
          <li key={asker.name} className="flex items-start gap-3">
            <details className="min-w-0 flex-1 py-2.5">
              <summary className="[overflow-wrap:anywhere]">
                <span className="font-medium">{asker.name}</span>
                <span className="ml-2 text-sm text-ink-muted">{plural(asker.tasks.length, 'open ask')}</span>
              </summary>
              <ul className="pt-1">{asker.tasks.map((task) => <TaskLine key={task.id} task={task} today={today} marks={marksOf(task.id)} />)}</ul>
            </details>
            <button type="button" aria-label={`Add ${asker.name}`} disabled={create.isPending} onClick={() => create.mutate({ name: asker.name }, { onError: report('add the person') })} className={`${SMALL_BUTTON} mt-2`}>Add</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
