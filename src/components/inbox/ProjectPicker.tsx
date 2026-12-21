import { useState } from 'react';
import { useProjects } from '../../api/projects';
import type { Task } from '../../shared/exec/schemas';
import { FIELD, HINT, QUIET } from '../ui';

type Props = { task: Task; onPick: (projectId: string) => void; onCancel: () => void };

/** Enough projects to need a way through them. */
const SEARCH_FROM = 8;

/** Which project the item belongs to: type to narrow the list, press one to file it there. Archived projects are not offered. */
export function ProjectPicker({ task, onPick, onCancel }: Props) {
  const projects = useProjects();
  const [words, setWords] = useState('');
  const open = (projects.data ?? []).filter((project) => project.status !== 'archived').sort((a, b) => a.name.localeCompare(b.name));
  const list = open.filter((project) => project.name.toLowerCase().includes(words.trim().toLowerCase()));
  return (
    <div role="group" aria-label={`Project for ${task.title}`} onKeyDown={(event) => event.key === 'Escape' && onCancel()} className="space-y-3 rounded-xl border border-line bg-paper-raised p-4 dark:border-ink-muted dark:bg-ink">
      {open.length === 0 ? (
        <p className="text-ink-muted">No projects yet. Projects arrive in Phase 3.</p>
      ) : (
        <>
          {open.length >= SEARCH_FROM && <input type="search" autoFocus aria-label="Find a project" placeholder="Find a project" value={words} onChange={(event) => setWords(event.target.value)} className={`${FIELD} w-full py-1.5 text-sm`} />}
          {list.length === 0 && <p className={HINT}>No project has that in its name.</p>}
          <ul className="grid max-h-64 gap-1.5 overflow-y-auto sm:grid-cols-2">
            {list.map((project, index) => (
              <li key={project.id}>
                <button type="button" autoFocus={index === 0 && open.length < SEARCH_FROM} onClick={() => onPick(project.id)} className="w-full rounded-lg border border-line px-3 py-2 text-left text-sm transition-colors hover:border-brand hover:bg-brand-soft/60 dark:border-ink-muted dark:hover:bg-ink-muted/25">
                  {project.name}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <button type="button" onClick={onCancel} className={QUIET}>Cancel</button>
    </div>
  );
}
