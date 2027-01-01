import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { RagBadge } from '../components/RagBadge';
import { useAreaNames } from '../api/areas';
import { PROJECT_STATUS_LABELS } from '../lib/labels';
import { formatDay } from '../shared/exec/dates';
import { gapsOf } from '../shared/exec/structure';
import { ScreenShell } from '../components/ScreenShell';
import { LoadError } from '../components/LoadError';
import { Loading } from '../components/Loading';
import { EmptyState } from '../components/EmptyState';
import { BriefHeader } from '../components/project/BriefHeader';
import { Milestones } from '../components/project/Milestones';
import { ProjectTasks } from '../components/project/ProjectTasks';
import { UpdateLog } from '../components/project/UpdateLog';
import { HistoryTimeline } from '../components/project/HistoryTimeline';
import { Candidates } from '../components/project/Candidates';
import { FIELD, SECONDARY, SECTION_TITLE } from '../components/ui';
import { LinkedNotes } from '../components/notes/LinkedNotes';
import { SupportsLine } from '../components/goals/SupportsLine';
import { useProject, useProjects } from '../api/projects';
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

const TABS = [
  { id: 'tasks', label: 'Tasks' },
  { id: 'plan', label: 'Plan' },
  { id: 'about', label: 'About' },
] as const;
type Tab = (typeof TABS)[number]['id'];
const tabOf = (value: string | null): Tab => TABS.find((item) => item.id === value)?.id ?? 'tasks';
const tabClass = (on: boolean): string =>
  `-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm transition-colors ${on ? 'border-brand font-semibold dark:border-paper' : 'border-transparent text-ink-muted hover:text-ink dark:hover:text-paper'}`;

/** One project. Its status and next step stay on top; below them its tasks, its plan, or everything about it. The tab lives in the address. */
export default function ProjectDetail() {
  const { id = '' } = useParams();
  const tab = tabOf(useSearchParams()[0].get('tab'));
  const areaNames = useAreaNames();
  const detail = useProject(id);
  const allProjects = useProjects();
  const brief = useBrief(id);
  const save = useSaveProject();
  const report = useReportError();
  const { today, settings } = useToday();
  const timeZone = settings?.timezone ?? 'UTC';

  if (detail.isError) {
    return (
      <ScreenShell title="Project" back={{ to: '/projects', label: 'All projects' }}>
        <EmptyState title={detail.error.code === 'NOT_FOUND' ? 'That project does not exist.' : `Could not load the project: ${errorMessage(detail.error)}`}>
          {detail.error.code === 'NOT_FOUND' ? 'It may have been renamed or removed. Projects lists every one there is.' : <button type="button" onClick={() => void detail.refetch()} className={SECONDARY}>Try again</button>}
        </EmptyState>
      </ScreenShell>
    );
  }
  if (!detail.data) return <ScreenShell title="Project" back={{ to: '/projects', label: 'All projects' }}><Loading what="the project" lines={5} /></ScreenShell>;
  const { project, outcomes } = detail.data;
  const parent = project.parentId ? allProjects.data?.find((p) => p.id === project.parentId) ?? null : null;
  const subProjects = (allProjects.data ?? []).filter((p) => p.parentId === project.id && p.status !== 'archived');
  const status = [areaNames[project.area], project.status !== 'active' ? PROJECT_STATUS_LABELS[project.status] : '', project.targetDate ? `target ${formatDay(project.targetDate, today)}` : ''].filter(Boolean).join(' · ');
  const saveBrief = (patch: Parameters<typeof save.mutate>[0]['patch'], done: () => void) => save.mutate({ id, patch }, { onSuccess: done, onError: report('update the project') });
  return (
    <ScreenShell
      title={project.name}
      back={parent ? { to: `/projects/${parent.id}`, label: parent.name } : { to: '/projects', label: 'All projects' }}
      actions={<Link to={`/dashboard?project=${id}`} className={SECONDARY}>Dashboard</Link>}
    >
      <section aria-label="Where it stands" className="space-y-1.5">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1"><RagBadge rag={project.rag} /><span className="text-sm text-ink-muted">{status}</span></p>
        {project.nextMove && <p className="text-lg [overflow-wrap:anywhere]"><span className="text-ink-muted">Next: </span>{project.nextMove}</p>}
      </section>
      {subProjects.length > 0 && (
        <section aria-label="Sub-projects" className="space-y-2 rounded-xl border border-line bg-paper p-3.5 dark:border-edge dark:bg-[#26282b]">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{`Sub-projects · ${subProjects.length}`}</h2>
          <ul className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
            {subProjects.map((sub) => (
              <li key={sub.id}>
                <Link to={`/projects/${sub.id}`} className="flex items-center justify-between gap-2 rounded-lg border border-line bg-paper-raised px-3 py-2 text-sm transition-colors hover:bg-paper dark:border-edge dark:bg-ink dark:hover:bg-wash/25">
                  <span className="flex min-w-0 items-center gap-2">
                    <RagBadge rag={sub.rag} />
                    <span className="truncate font-medium">{sub.name}</span>
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-ink-muted">{`${sub.openTasks} open`}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <nav aria-label="Project pages" className="flex gap-1 border-b border-line dark:border-edge">
        {TABS.map((item) => (
          <Link key={item.id} to={item.id === 'tasks' ? '?' : `?tab=${item.id}`} replace aria-current={tab === item.id ? 'page' : undefined} className={tabClass(tab === item.id)}>{item.label}</Link>
        ))}
        <Link to={`/projects/${id}/canvas`} className={tabClass(false)}>Canvas</Link>
      </nav>
      {brief.isError && <LoadError what="milestones and tasks" error={brief.error} onRetry={() => void brief.refetch()} />}
      {!brief.data && !brief.isError && <Loading what="the project" lines={4} />}
      {tab === 'tasks' && brief.data && <ProjectTasks brief={brief.data} />}
      {tab === 'plan' && brief.data && <Milestones brief={brief.data} />}
      {tab === 'about' && (
        <div className="space-y-8">
          <BriefHeader
            project={project}
            today={today}
            gaps={brief.data ? gapsOf(project, brief.data.milestones.map((entry) => entry.milestone)) : []}
            pending={save.isPending}
            onSave={saveBrief}
          />
          <SupportsLine goals={brief.data?.goals} />
          <UpdateLog projectId={id} timeZone={timeZone} today={today} />
          {brief.data && <LinkedNotes notes={brief.data.linkedNotes} today={brief.data.today} />}
          <Context notes={project.notes} onSave={(notes) => save.mutate({ id, patch: { notes } }, { onError: report('save the context') })} />
          {outcomes.length > 0 && (
            <section aria-label="Outcomes" className="space-y-1">
              <h2 className={SECTION_TITLE}>Outcomes</h2>
              <ul className="divide-y divide-line text-sm dark:divide-edge">{outcomes.map((outcome) => <li key={outcome.id} className="py-1.5">Week {weekNumber(outcome.weekStartDate)} · {outcome.title}</li>)}</ul>
            </section>
          )}
          <Candidates project={project} outcomes={outcomes.filter((outcome) => outcome.status === 'active' && outcome.slot !== null)} />
          <HistoryTimeline projectId={id} timeZone={timeZone} today={today} />
        </div>
      )}
    </ScreenShell>
  );
}
