import { useState, type FormEvent } from 'react';
import { useAddProjectTask } from '../../api/record';
import { useReportError } from '../../api/errors';
import { SECONDARY, SMALL_FIELD } from '../ui';
import type { Project } from '../../shared/exec/schemas';

type Props = { project: Project; milestoneId: string | null; label: string };

/** Adds a task straight into the project (and milestone), filed as "later" so it never passes through the inbox unseen. */
export function AddTaskForm({ project, milestoneId, label }: Props) {
  const add = useAddProjectTask();
  const report = useReportError();
  const [title, setTitle] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return;
    add.mutate(
      { title: title.trim(), context: project.context, projectId: project.id, milestoneId },
      { onSuccess: () => setTitle(''), onError: report('add the task') }
    );
  };
  return (
    <form onSubmit={submit} className="flex gap-2">
      <input aria-label={label} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add a task" maxLength={200} className={`${SMALL_FIELD} min-w-0 flex-1`} />
      <button type="submit" disabled={!title.trim() || add.isPending} className={SECONDARY}>Add task</button>
    </form>
  );
}
