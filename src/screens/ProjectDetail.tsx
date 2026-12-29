import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { gapsOf } from '../shared/exec/structure';
import { ScreenShell } from '../components/ScreenShell';
import { LoadError } from '../components/LoadError';
import { Loading } from '../components/Loading';
import { EmptyState } from '../components/EmptyState';
import { BriefHeader } from '../components/project/BriefHeader';
import { Milestones } from '../components/project/Milestones';
import { OwedToMe } from '../components/project/OwedToMe';
import { UpdateLog } from '../components/project/UpdateLog';
import { HistoryTimeline } from '../components/project/HistoryTimeline';
import { Candidates } from '../components/project/Candidates';
import { FIELD, SECONDARY, SECTION_TITLE } from '../components/ui';
import { LinkedNotes } from '../components/notes/LinkedNotes';
import { SupportsLine } from '../components/goals/SupportsLine';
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
      <h2 className={SECTION_TITLE}>Context</h2>
      <p className="text-sm text-ink-muted">People, numbers, constraints. Saved when you click away.</p>
      <textarea aria-label="Context" rows={6} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => draft !== notes && onSave(draft)} maxLength={20000} className={`${FIELD} w-full`} />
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
      <ScreenShell title="Project" back={{ to: '/projects', label: 'All projects' }}>
        <EmptyState title={detail.error.code === 'NOT_FOUND' ? 'That project does not exist.' : `Could not load the project: ${errorMessage(detail.error)}`}>
          {detail.error.code === 'NOT_FOUND' ? 'It may have been renamed or removed. The portfolio lists every project there is.' : <button type="button" onClick={() => void detail.refetch()} className={SECONDARY}>Try again</button>}
        </EmptyState>
      </ScreenShell>
    );
  }
  if (!detail.data) return <ScreenShell title="Project" back={{ to: '/projects', label: 'All projects' }}><Loading what="the project" lines={5} /></ScreenShell>;
  const { project, outcomes } = detail.data;
  return (
    <ScreenShell
      title={project.name}
      back={{ to: '/projects', label: 'All projects' }}
      actions={
        <>
          <Link to={`/projects/${id}/gantt`} className={SECONDARY}>Gantt chart</Link>
          <Link to={`/dashboard?project=${id}`} className={SECONDARY}>Dashboard</Link>
          <Link to={`/projects/${id}/canvas`} className={SECONDARY}><Icon name="canvas" className="h-4 w-4" />Canvas</Link>
        </>
      }
    >
      <BriefHeader
        project={project}
        today={today}
        gaps={brief.data ? gapsOf(project, brief.data.milestones.map((entry) => entry.milestone)) : []}
        pending={save.isPending}
        onSave={(patch, done) => save.mutate({ id, patch }, { onSuccess: done, onError: report('update the project') })}
      />
      <SupportsLine goals={brief.data?.goals} />
      {brief.isError && <LoadError what="milestones and tasks" error={brief.error} onRetry={() => void brief.refetch()} />}
      {!brief.data && !brief.isError && <Loading what="milestones" lines={4} />}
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
        <h2 className={SECTION_TITLE}>Outcomes</h2>
        {outcomes.length === 0 && <p className="text-ink-muted">No outcomes yet. Link one from the week.</p>}
        <ul className="divide-y divide-line text-sm dark:divide-ink-muted">{outcomes.map((outcome) => <li key={outcome.id} className="py-1.5">Week {weekNumber(outcome.weekStartDate)} · {outcome.title}</li>)}</ul>
      </section>
      <Candidates project={project} outcomes={outcomes.filter((outcome) => outcome.status === 'active' && outcome.slot !== null)} />
      <HistoryTimeline projectId={id} timeZone={timeZone} today={today} />
    </ScreenShell>
  );
}
