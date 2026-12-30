import { useState } from 'react';
import { useChaseTask, useReceiveTask } from '../../api/record';
import { useReportError } from '../../api/errors';
import type { Task } from '../../shared/exec/schemas';
import { ChaseForm } from '../project/ChaseForm';
import { SMALL_BUTTON } from '../ui';

/** For something another person owes: "Chased" logs the chase and sets the next one, "Received" closes it. */
export function OwedActions({ task, today }: { task: Task; today: string }) {
  const [chasing, setChasing] = useState(false);
  const chase = useChaseTask();
  const receive = useReceiveTask();
  const report = useReportError();
  if (chasing) {
    return (
      <ChaseForm
        task={task}
        today={today}
        pending={chase.isPending}
        onCancel={() => setChasing(false)}
        onSubmit={(input) => chase.mutate({ id: task.id, input }, { onSuccess: () => setChasing(false), onError: report('log the chase') })}
      />
    );
  }
  return (
    <>
      <button type="button" aria-label={`Chased: ${task.title}`} onClick={() => setChasing(true)} className={SMALL_BUTTON}>Chased</button>
      <button type="button" aria-label={`Received: ${task.title}`} disabled={receive.isPending} onClick={() => receive.mutate({ id: task.id, note: '' }, { onError: report('mark it received') })} className={SMALL_BUTTON}>Received</button>
    </>
  );
}
