import { useUpdateTask } from '../../api/tasks';
import { useReportError } from '../../api/errors';
import { nextWorkDay } from '../../shared/exec/today';
import type { Task, TaskPatch } from '../../shared/exec/schemas';
import { TaskLine } from '../tasks/TaskLine';
import { SMALL_BUTTON } from '../ui';

type Props = { today: string; workDays: readonly number[]; waiting: Task[] };

/** What others owe that should be asked about today: "Followed up" moves the date on, "Received" closes it. */
export function Waiting({ today, workDays, waiting }: Props) {
  const update = useUpdateTask();
  const report = useReportError();
  const act = (task: Task, patch: TaskPatch, verb: string) => update.mutate({ id: task.id, patch }, { onError: report(verb) });
  if (waiting.length === 0) return null;
  return (
    <details aria-label="Waiting">
      <summary className="py-1 font-semibold">Ask others about <span className="font-normal text-ink-muted">{waiting.length}</span></summary>
      <ul>
        {waiting.map((task) => (
          <TaskLine
            key={task.id}
            task={task}
            today={today}
            actions={
              <>
                <button type="button" aria-label={`Followed up on "${task.title}"`} disabled={update.isPending} onClick={() => act(task, { followUpDate: nextWorkDay(today, workDays) }, 'record the follow-up')} className={SMALL_BUTTON}>Followed up</button>
                <button type="button" aria-label={`Received "${task.title}"`} disabled={update.isPending} onClick={() => act(task, { status: 'done' }, 'mark it received')} className={SMALL_BUTTON}>Received</button>
              </>
            }
          />
        ))}
      </ul>
    </details>
  );
}
