import { useRef, useState, type FormEvent } from 'react';
import { useAddProjectTask } from '../../api/record';
import { useReportError } from '../../api/errors';
import { Icon } from '../Icon';
import { QUIET } from '../ui';
import type { Context } from '../../shared/exec/schemas';

type Props = { project: { id: string; context: Context }; milestoneId: string | null; label: string };

/**
 * A row at the end of a list that adds a task straight into the project (and milestone), filed as "later"
 * so it never passes through the inbox unseen. Enter saves and the cursor stays for the next one.
 */
export function AddTaskForm({ project, milestoneId, label }: Props) {
  const add = useAddProjectTask();
  const report = useReportError();
  const field = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState('');
  const trimmed = title.trim();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!trimmed || add.isPending) return;
    add.mutate(
      { title: trimmed, context: project.context, projectId: project.id, milestoneId },
      {
        onSuccess: () => {
          setTitle('');
          field.current?.focus();
        },
        onError: report('add the task'),
      }
    );
  };
  return (
    <form onSubmit={submit} className="group/add flex items-center gap-1 rounded-lg pr-2 focus-within:bg-paper dark:focus-within:bg-ink-muted/15">
      <span aria-hidden="true" className="ml-0.5 flex h-9 w-9 shrink-0 items-center justify-center text-ink-muted/70 max-md:h-10 max-md:w-10">
        <Icon name="plus" className="h-4 w-4" />
      </span>
      <input
        ref={field}
        aria-label={label}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        placeholder="Add task…"
        maxLength={200}
        autoComplete="off"
        className="min-w-0 flex-1 bg-transparent py-2 pl-1 text-sm outline-none placeholder:text-ink-muted"
      />
      <button type="submit" disabled={!trimmed || add.isPending} className={`${QUIET} ${trimmed ? '' : 'invisible'}`}>
        {add.isPending ? 'Adding…' : 'Add task'}
      </button>
    </form>
  );
}
