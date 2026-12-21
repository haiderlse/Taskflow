import { useTasks } from '../../api/tasks';
import { useProjects } from '../../api/projects';
import { groupTasks } from '../../lib/groupTasks';
import type { Outcome } from '../../shared/exec/schemas';
import { OVERLINE, SECTION_TITLE } from '../ui';

type Props = { weekStartDate: string; outcomes: Outcome[] };

/** Spec C "Week" items 5 and 6: this week's committed tasks, grouped, and everything waiting on someone else. */
export function WeekTasks({ weekStartDate, outcomes }: Props) {
  const committed = useTasks({ week: weekStartDate });
  const waiting = useTasks({ status: ['delegated', 'waiting'] });
  const projects = useProjects();
  const groups = groupTasks(committed.data ?? [], outcomes, projects.data ?? []);
  const owed = waiting.data ?? [];
  return (
    <>
      <section aria-label="This week's tasks" className="space-y-2">
        <h2 className={SECTION_TITLE}>This week's tasks</h2>
        {groups.length === 0 && <p className="text-ink-muted">Nothing committed to this week yet. Commit items from the Inbox with This week.</p>}
        {groups.map((group) => (
          <div key={group.key} className="space-y-1">
            <h3 className={OVERLINE}>{group.label}</h3>
            <ul className="divide-y divide-line rounded-xl border border-line dark:divide-ink-muted dark:border-ink-muted">{group.tasks.map((task) => <li key={task.id} className="px-3 py-2 [overflow-wrap:anywhere]">{task.title}</li>)}</ul>
          </div>
        ))}
      </section>
      <section aria-label="Waiting on others" className="space-y-2">
        <h2 className={SECTION_TITLE}>Waiting on others</h2>
        {owed.length === 0 && <p className="text-ink-muted">Nothing is waiting on anyone.</p>}
        <ul className={owed.length > 0 ? 'divide-y divide-line rounded-xl border border-line dark:divide-ink-muted dark:border-ink-muted' : undefined}>
          {owed.map((task) => (
            <li key={task.id} className="px-3 py-2 [overflow-wrap:anywhere]">
              {task.title} — {task.ownerName}
              {task.followUpDate && <span className="text-ink-muted"> · follow up {task.followUpDate}</span>}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
