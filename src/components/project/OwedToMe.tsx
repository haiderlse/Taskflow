import { useState } from 'react';
import { ChaseForm } from './ChaseForm';
import { SECONDARY, SECTION_TITLE } from '../ui';
import { useChaseTask, useReceiveTask } from '../../api/record';
import { useReportError } from '../../api/errors';
import { formatDay } from '../../shared/exec/dates';
import type { Task } from '../../shared/exec/schemas';

function when(task: Task, today: string): string {
  const parts = [
    task.dueDate ? `due ${formatDay(task.dueDate, today)}` : '',
    task.followUpDate ? `chase ${formatDay(task.followUpDate, today)}` : '',
  ].filter(Boolean);
  return parts.join(' · ');
}

/** What other people owe on this project. "Chased" logs the chase and sets the next one; "Received" closes it. */
export function OwedToMe({ tasks, today }: { tasks: Task[]; today: string }) {
  const [chasing, setChasing] = useState<string | null>(null);
  const chase = useChaseTask();
  const receive = useReceiveTask();
  const report = useReportError();
  return (
    <section aria-label="Owed to me" className="space-y-2">
      <h2 className={SECTION_TITLE}>Owed to me</h2>
      {tasks.length === 0 && <p className="text-ink-muted">Nothing is owed on this project.</p>}
      <ul className="divide-y divide-line dark:divide-ink-muted">
        {tasks.map((task) => {
          const late = task.followUpDate !== null && task.followUpDate <= today;
          return (
            <li key={task.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2">
              <p className="min-w-[11rem] flex-1 [overflow-wrap:anywhere]">
                <span className="font-medium">{task.ownerName}</span>: {task.title}
                {when(task, today) && <span className="text-sm text-ink-muted"> · {when(task, today)}</span>}
                {late && <span className="text-sm font-medium text-red-700 dark:text-red-400"> · chase now</span>}
              </p>
              {chasing !== task.id && (
                <>
                  <button type="button" aria-label={`Chased: ${task.title}`} onClick={() => setChasing(task.id)} className={SECONDARY}>Chased</button>
                  <button
                    type="button"
                    aria-label={`Received: ${task.title}`}
                    disabled={receive.isPending}
                    onClick={() => receive.mutate({ id: task.id, note: '' }, { onError: report('mark it received') })}
                    className={SECONDARY}
                  >
                    Received
                  </button>
                </>
              )}
              {chasing === task.id && (
                <ChaseForm
                  task={task}
                  today={today}
                  pending={chase.isPending}
                  onCancel={() => setChasing(null)}
                  onSubmit={(input) => chase.mutate({ id: task.id, input }, { onSuccess: () => setChasing(null), onError: report('log the chase') })}
                />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
