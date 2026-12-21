import type { Task } from '../../shared/exec/schemas';
import { Overlay } from '../Overlay';
import { TaskPeek } from './TaskPeek';
import { useCompleteTask } from './useCompleteTask';

type Props = { task: Task; project: { id: string; name: string } | null; today: string; onClose: () => void };

/** The list's peek, opened over the board or the calendar, where a card has no room to unfold. */
export function TaskPeekDialog({ task, project, today, onClose }: Props) {
  const { complete, pending } = useCompleteTask();
  return (
    <Overlay label={task.title} onClose={onClose}>
      <TaskPeek task={task} project={project} today={today} completing={pending} onComplete={() => void complete(task)} />
    </Overlay>
  );
}
