import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ScreenShell } from '../components/ScreenShell';
import { PersonForm } from '../components/people/PersonForm';
import { PersonTasks } from '../components/people/PersonTasks';
import { LinkedNotes } from '../components/notes/LinkedNotes';
import { useToast } from '../components/Toast';
import { usePerson, useUpdatePerson } from '../api/people';
import { useProjects } from '../api/projects';
import { errorMessage, useReportError } from '../api/errors';
import { useToday } from '../lib/useToday';
import { useSourceMarks } from '../lib/useSourceMarks';
import type { Task } from '../shared/exec/schemas';

/** One person: who they are, the open tasks they asked for, the tasks waiting on them, and the notes tied to them. */
export default function PersonDetail() {
  const { id = '' } = useParams();
  const detail = usePerson(id);
  const projects = useProjects();
  const update = useUpdatePerson();
  const report = useReportError();
  const toast = useToast();
  const marksOf = useSourceMarks();
  const { today } = useToday();
  const names = useMemo(() => new Map((projects.data ?? []).map((project) => [project.id, project.name])), [projects.data]);
  const projectOf = (task: Task) => {
    const name = task.projectId ? names.get(task.projectId) : undefined;
    return task.projectId && name ? { id: task.projectId, name } : null;
  };

  if (detail.isError) {
    return (
      <ScreenShell title="Person">
        <p className="text-ink-muted">{detail.error.code === 'NOT_FOUND' ? 'That person does not exist.' : `Could not load the person: ${errorMessage(detail.error)}`}</p>
        <Link to="/people" className="underline">All people</Link>
      </ScreenShell>
    );
  }
  if (!detail.data) return <ScreenShell title="Person"><p className="text-ink-muted">Loading…</p></ScreenShell>;
  const { person, asked, waitingOn, linkedNotes } = detail.data;
  return (
    <ScreenShell title={person.name}>
      <Link to="/people" className="text-sm underline">All people</Link>
      <PersonForm
        person={person}
        pending={update.isPending}
        onSave={(patch) => update.mutate({ id, patch }, { onSuccess: () => toast.show('Saved.'), onError: report('save the person') })}
      />
      <PersonTasks title="Asked by them" empty="No open task was asked for by them." tasks={asked} today={today} marksOf={marksOf} projectOf={projectOf} />
      <PersonTasks title="Waiting on them" empty="Nothing is waiting on them." tasks={waitingOn} today={today} marksOf={marksOf} projectOf={projectOf} />
      <LinkedNotes notes={linkedNotes} today={today} />
    </ScreenShell>
  );
}
