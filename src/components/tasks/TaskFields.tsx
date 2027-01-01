import { useProjects } from '../../api/projects';
import { useBrief } from '../../api/record';
import { useAutosave } from '../../lib/useAutosave';
import type { Task, TaskPatch } from '../../shared/exec/schemas';
import { FIELD, LABEL } from '../ui';
import type { SaveState } from './useTaskSaver';

type Props = { task: Task; save: (patch: TaskPatch) => Promise<void> };

const GROWS = '[field-sizing:content] resize-none [overflow-wrap:anywhere]';
const STATE_TEXT: Record<SaveState, string> = { idle: '', saving: 'Saving…', saved: 'Saved', failed: 'Not saved' };

/** Small and quiet, at the top of the panel whatever was changed. */
export function SaveNote({ state }: { state: SaveState }) {
  return <span role="status" className="shrink-0 text-xs text-ink-muted">{STATE_TEXT[state]}</span>;
}

/** The panel's heading, which is the task's name and can be typed over. */
export function TitleField({ task, save }: Props) {
  const title = useAutosave({ value: task.title, save: (text) => save({ title: text.trim() }), allows: (text) => text.trim() !== '' });
  return (
    <div className="min-w-0 flex-1">
      <textarea
        aria-label="Title"
        rows={1}
        maxLength={200}
        value={title.text}
        // A name is one line: Enter is done with it.
        onChange={(event) => title.change(event.target.value.replace(/\n/g, ' '))}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          event.currentTarget.blur();
        }}
        onBlur={title.leave}
        className={`${GROWS} -mx-2 block w-full rounded-lg border border-transparent bg-transparent px-2 py-0.5 text-lg font-semibold tracking-tight hover:border-line focus:border-brand focus:outline-none dark:hover:border-edge`}
      />
      {!title.allowed && <p className="text-xs text-ink-muted">A task needs a title.</p>}
    </div>
  );
}

/** Moving a task to another project takes it out of its milestone, which belongs to the first one. */
export function ProjectField({ task, save }: Props) {
  const projects = useProjects();
  const known = Array.isArray(projects.data) ? projects.data : [];
  const choices = known.filter((project) => project.status === 'active' || project.id === task.projectId);
  return (
    <label className="block space-y-1.5">
      <span className={LABEL}>Project</span>
      <select value={task.projectId ?? ''} disabled={!projects.isSuccess} onChange={(event) => void save({ projectId: event.target.value || null })} className={`${FIELD} w-full`}>
        <option value="">No project</option>
        {choices.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
      </select>
    </label>
  );
}

/** Assigns a task to a milestone within its project; hidden when the project has no milestones. */
export function MilestoneField({ task, save }: Props) {
  const brief = useBrief(task.projectId ?? '');
  const entries = brief.data?.milestones ?? [];
  if (!task.projectId || entries.length === 0) return null;
  return (
    <label className="block space-y-1.5">
      <span className={LABEL}>Milestone</span>
      <select value={task.milestoneId ?? ''} onChange={(event) => void save({ milestoneId: event.target.value || null })} className={`${FIELD} w-full`}>
        <option value="">No milestone</option>
        {entries.map(({ milestone }) => (
          <option key={milestone.id} value={milestone.id}>{milestone.title}</option>
        ))}
      </select>
    </label>
  );
}

/** The `asana:<id>` line the first import left at the end of the notes says nothing to a reader, but it has to survive an edit. */
const IMPORT_MARK = /\n?asana:\d+\s*$/;

export function NotesField({ task, save }: Props) {
  const mark = task.notes.match(IMPORT_MARK)?.[0].trim() ?? '';
  const notes = useAutosave({
    value: task.notes.replace(IMPORT_MARK, '').trim(),
    save: (text) => save({ notes: [text.trimEnd(), mark].filter(Boolean).join('\n') }),
  });
  return (
    <label className="block space-y-1.5">
      <span className={LABEL}>Notes</span>
      <textarea rows={3} maxLength={3900} value={notes.text} onChange={(event) => notes.change(event.target.value)} onBlur={notes.leave} placeholder="Add a note" className={`${FIELD} ${GROWS} min-h-20 w-full`} />
    </label>
  );
}
