import { Link } from 'react-router-dom';
import type { Task } from '../../shared/exec/schemas';
import { useUpdateTask } from '../../api/tasks';
import { useReportError } from '../../api/errors';
import { SourceLinks } from '../inbox/SourceLinks';
import { QUIET, SECONDARY } from '../ui';

type Props = { task: Task; project: { id: string; name: string } | null };

/** The `asana:<id>` line the first import left at the end of the notes says nothing to a reader. */
const readable = (notes: string): string => notes.replace(/\n?asana:\d+\s*$/, '').trim();

/** A task opened in place: its notes, its latest news, the mail or message it came from, and where to act on it. */
export function TaskPeek({ task, project }: Props) {
  const update = useUpdateTask();
  const report = useReportError();
  const notes = readable(task.notes);
  return (
    <section aria-label={task.title} className="space-y-2 border-t border-line px-3 py-3 text-sm dark:border-ink-muted">
      {notes ? <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{notes}</p> : <p className="text-ink-muted">No notes.</p>}
      {task.lastUpdate && (
        <p>
          <span className="text-ink-muted">Latest: </span>
          <span>{task.lastUpdate}</span>
        </p>
      )}
      {task.expectedOutput && (
        <p>
          <span className="text-ink-muted">Expected: </span>
          <span>{task.expectedOutput}</span>
        </p>
      )}
      <SourceLinks taskId={task.id} />
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button type="button" aria-label={`Mark "${task.title}" done`} disabled={update.isPending} onClick={() => update.mutate({ id: task.id, patch: { status: 'done' } }, { onError: report('mark it done') })} className={SECONDARY}>
          Mark done
        </button>
        {project && <Link to={`/projects/${project.id}`} className={QUIET}>{`Open ${project.name}`}</Link>}
        {task.status === 'inbox' && <Link to="/inbox" className={QUIET}>Decide in the Inbox</Link>}
      </div>
    </section>
  );
}
