import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ScreenShell } from '../components/ScreenShell';
import { LoadError } from '../components/LoadError';
import { BriefHeader } from '../components/project/BriefHeader';
import { Milestones } from '../components/project/Milestones';
import { OwedToMe } from '../components/project/OwedToMe';
import { UpdateLog } from '../components/project/UpdateLog';
import { HistoryTimeline } from '../components/project/HistoryTimeline';
import { Candidates } from '../components/project/Candidates';
import { LinkedNotes } from '../components/notes/LinkedNotes';
import { FIELD } from '../components/ui';
import { useProject } from '../api/projects';
import { useBrief, useSaveProject } from '../api/record';
import { errorMessage, useReportError } from '../api/errors';
import { useToday } from '../lib/useToday';
import { weekNumber } from '../shared/exec/week';

/** The project's long context: people, numbers, constraints. Saved when focus leaves the box. */
function Context({ notes, onSave }: { notes: string; onSave: (notes: string) => void }) {
  const [draft, setDraft] = useState(notes);
  useEffect(() => setDraft(notes), [notes]);
  return (
    <section aria-label="Context" className="space-y-2">
      <h2 className="text-xl font-medium">Context</h2>
      <textarea aria-label="Context" rows={4} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => draft !== notes && onSave(draft)} maxLength={20000} className={`${FIELD} w-full`} />
    </section>
  );
}

/** One project: its brief, milestones and tasks, what is owed, the update log, the notes tied to it, and the history. */
export default function ProjectDetail() {
  const { id = '' } = useParams();
  const detail = useProject(id);
  const brief = useBrief(id);
  const save = useSaveProject();
  const report = useReportError();
  const { today, settings } = useToday();
  const timeZone = settings?.timezone ?? 'UTC';

  if (detail.isError) {
    return (
      <ScreenShell title="Project">
        <p className="text-ink-muted">
          {detail.error.code === 'NOT_FOUND' ? 'That project does not exist.' : `Could not load the project: ${errorMessage(detail.error)}`}
        </p>
        <Link to="/projects" className="underline">All projects</Link>
      </ScreenShell>
    );
  }
  if (!detail.data) return <ScreenShell title="Project"><p className="text-ink-muted">Loading…</p></ScreenShell>;
  const { project, outcomes } = detail.data;
  return (
    <ScreenShell title={project.name}>
      <Link to="/projects" className="text-sm underline">All projects</Link>
      <BriefHeader
        project={project}
        pending={save.isPending}
        onSave={(patch, done) => save.mutate({ id, patch }, { onSuccess: done, onError: report('update the project') })}
      />
      {brief.isError && <LoadError what="milestones and tasks" error={brief.error} onRetry={() => void brief.refetch()} />}
      {!brief.data && !brief.isError && <p className="text-ink-muted">Loading milestones…</p>}
      {brief.data && (
        <>
          <Milestones brief={brief.data} />
          <OwedToMe tasks={brief.data.owedToMe} today={brief.data.today} />
        </>
      )}
      <UpdateLog projectId={id} timeZone={timeZone} today={today} />
      {brief.data && <LinkedNotes notes={brief.data.linkedNotes} today={brief.data.today} />}
      <Context notes={project.notes} onSave={(notes) => save.mutate({ id, patch: { notes } }, { onError: report('save the context') })} />
      <section aria-label="Outcomes" className="space-y-1">
        <h2 className="text-xl font-medium">Outcomes</h2>
        {outcomes.length === 0 && <p className="text-ink-muted">No outcomes yet. Link one from the week.</p>}
        <ul>{outcomes.map((outcome) => <li key={outcome.id}>Week {weekNumber(outcome.weekStartDate)} · {outcome.title}</li>)}</ul>
      </section>
      <Candidates project={project} outcomes={outcomes.filter((outcome) => outcome.status === 'active' && outcome.slot !== null)} />
      <HistoryTimeline projectId={id} timeZone={timeZone} today={today} />
    </ScreenShell>
  );
}
