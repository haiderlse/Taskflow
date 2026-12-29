import { useState, type FormEvent } from 'react';
import { useCreateProject } from '../../api/projects';
import { useReportError } from '../../api/errors';
import { useAreaNames } from '../../api/areas';
import { FIELD, PRIMARY, QUIET } from '../ui';
import { AREAS, type Area } from '../../shared/exec/schemas';

/** A name and an area. Build projects belong to the build context of the execution system; every other area is work. */
export function NewProjectForm({ onClose }: { onClose: () => void }) {
  const create = useCreateProject();
  const report = useReportError();
  const areaNames = useAreaNames();
  const [name, setName] = useState('');
  const [area, setArea] = useState<Area>('business');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    create.mutate(
      { name: name.trim(), area, context: area === 'build' ? 'build' : 'work' },
      { onSuccess: onClose, onError: report('create the project') }
    );
  };
  return (
    <form aria-label="New project" onSubmit={submit} className="flex flex-wrap items-center gap-2">
      <input autoFocus aria-label="Project name" value={name} onChange={(e) => setName(e.target.value)} placeholder="What is it called?" maxLength={120} className={`${FIELD} min-w-0 flex-1 max-md:basis-full`} />
      <select aria-label="Area" value={area} onChange={(e) => setArea(e.target.value as Area)} className={FIELD}>
        {AREAS.map((option) => <option key={option} value={option}>{areaNames[option]}</option>)}
      </select>
      <button type="submit" disabled={!name.trim() || create.isPending} className={PRIMARY}>Create project</button>
      <button type="button" onClick={onClose} className={QUIET}>Cancel</button>
    </form>
  );
}
