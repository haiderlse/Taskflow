import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQuickAddTask } from '../../api/tasks';
import { useProjects } from '../../api/projects';
import { errorMessage } from '../../api/errors';
import { useToday } from '../../lib/useToday';
import { defaultContext } from '../../shared/exec/time';
import { TASK_TYPES, TYPE_LABELS, type TaskType } from '../../shared/exec/categories';
import type { Context, Task } from '../../shared/exec/schemas';
import { ContextToggle } from '../ContextToggle';
import { ERROR_TEXT, FIELD, HINT, LABEL, PRIMARY, QUIET, SMALL_FIELD } from '../ui';
import { DuePicker } from './DuePicker';

const TITLE_MAX = 200;
export const ADD_FIELD_ID = 'quick-add-title';

type Props = {
  /** The project the task starts in, when the dialog was opened from a project's page. */
  projectId?: string | null;
  onAdded: (task: Task, projectName: string | null) => void;
  /** Called after a save when "add another" is off. Without it the box stays, ready for the next one. */
  onDone?: () => void;
};

/**
 * A task in one line: type, Enter, done. It goes to the Inbox, or to the project
 * whose page it was opened from. A date, a project and a type are folded away
 * under one button for when they are wanted.
 */
export function QuickAddForm({ projectId = null, onAdded, onDone }: Props) {
  const add = useQuickAddTask();
  const projects = useProjects();
  const { today, now, settings } = useToday();
  const titleRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState('');
  const [due, setDue] = useState<string | null>(null);
  const [type, setType] = useState<TaskType | ''>('');
  const [project, setProject] = useState(projectId ?? '');
  const [chosen, setChosen] = useState<Context | null>(null);
  const [another, setAnother] = useState(false);
  const [missing, setMissing] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const [more, setMore] = useState(false);

  useEffect(() => titleRef.current?.focus(), []);

  const active = (projects.data ?? []).filter((item) => item.status === 'active').sort((a, b) => a.name.localeCompare(b.name));
  const picked = active.find((item) => item.id === project) ?? null;
  // A task in a project is that project's kind of work; otherwise the clock decides until the toggle is used.
  const context: Context = picked?.context ?? chosen ?? (settings ? defaultContext(now, settings) : 'work');
  const trimmed = title.trim();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (add.isPending) return;
    if (!trimmed) {
      setMissing(true);
      titleRef.current?.focus();
      return;
    }
    add.mutate(
      { title: trimmed, context, ...(due ? { dueDate: due } : {}), ...(type ? { type } : {}), ...(picked ? { projectId: picked.id } : {}) },
      {
        onSuccess: (task) => {
          onAdded(task, picked?.name ?? null);
          if (!another && onDone) return onDone();
          setAdded(`Added "${task.title}" to ${picked ? picked.name : 'the Inbox'}.`);
          setTitle('');
          titleRef.current?.focus();
        },
      }
    );
  };

  const goesTo = picked ? `Goes to ${picked.name}.` : 'Goes to the Inbox.';
  return (
    <form onSubmit={submit} aria-label="Add task" noValidate className="space-y-3">
      <div className="flex gap-2">
        <input
          id={ADD_FIELD_ID}
          ref={titleRef}
          type="text"
          aria-label="Task name"
          value={title}
          maxLength={TITLE_MAX}
          aria-invalid={missing}
          aria-describedby={missing ? 'quick-add-title-error' : undefined}
          onChange={(event) => {
            setTitle(event.target.value);
            setMissing(false);
          }}
          placeholder="What needs doing?"
          autoComplete="off"
          className={`${FIELD} min-w-0 flex-1 text-base ${missing ? 'border-red-500 focus:border-red-500 focus:ring-red-100' : ''}`}
        />
        <button type="submit" disabled={add.isPending} className={PRIMARY}>{add.isPending ? 'Adding…' : 'Add'}</button>
      </div>
      {missing && <p id="quick-add-title-error" role="alert" className={ERROR_TEXT}>Give the task a name first.</p>}
      {title.length >= TITLE_MAX && <p className={HINT}>{`A name is at most ${TITLE_MAX} characters. Put the rest in the notes later.`}</p>}
      {add.isError && <p role="alert" className={ERROR_TEXT}>{`Could not add the task: ${errorMessage(add.error)}. Nothing you typed is lost.`}</p>}
      <p role="status" className={`${HINT} ${added ? '' : 'sr-only'}`}>{added ?? ''}</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={HINT}>{goesTo}</p>
        <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className={QUIET}>{more ? 'Fewer choices' : 'Date, project, type'}</button>
      </div>
      {more && (
        <div className="space-y-4 border-t border-line pt-4 dark:border-edge">
          <div className="space-y-1.5">
            <span className={LABEL}>Due</span>
            <DuePicker value={due} today={today} settings={settings} onChange={setDue} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="quick-add-project" className={LABEL}>Project</label>
              <select id="quick-add-project" value={project} onChange={(event) => setProject(event.target.value)} className={`${SMALL_FIELD} w-full py-2`}>
                <option value="">None: decide in the Inbox</option>
                {active.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="quick-add-type" className={LABEL}>Type</label>
              <select id="quick-add-type" value={type} onChange={(event) => setType(event.target.value as TaskType | '')} className={`${SMALL_FIELD} w-full py-2`}>
                <option value="">No type</option>
                {TASK_TYPES.map((value) => (
                  <option key={value} value={value}>{TYPE_LABELS[value]}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {!picked && <ContextToggle value={context} onChange={setChosen} />}
            {onDone && (
              <label className="flex items-center gap-2 text-sm text-ink-muted">
                <input type="checkbox" checked={another} onChange={(event) => setAnother(event.target.checked)} className="size-4 accent-[var(--color-brand)]" />
                Add another after this
              </label>
            )}
          </div>
        </div>
      )}
    </form>
  );
}
