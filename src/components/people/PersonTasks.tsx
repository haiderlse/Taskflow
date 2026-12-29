import { SECTION_TITLE } from '../ui';
import { TaskLine } from '../tasks/TaskLine';
import type { Source } from '../../shared/exec/captureSchemas';
import type { Task } from '../../shared/exec/schemas';

type Props = {
  title: string;
  empty: string;
  tasks: Task[];
  today: string;
  marksOf: (taskId: string) => readonly Source['kind'][];
  projectOf: (task: Task) => { id: string; name: string } | null;
};

/** One of a person's two lists, as the same task rows every other list uses. */
export function PersonTasks({ title, empty, tasks, today, marksOf, projectOf }: Props) {
  return (
    <section aria-label={title} className="space-y-1">
      <h2 className={SECTION_TITLE}>{title}</h2>
      {tasks.length === 0 && <p className="text-ink-muted">{empty}</p>}
      <ul>
        {tasks.map((task) => (
          <TaskLine key={task.id} task={task} today={today} marks={marksOf(task.id)} project={projectOf(task)} />
        ))}
      </ul>
    </section>
  );
}
