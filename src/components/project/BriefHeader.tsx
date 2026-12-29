import { useState } from 'react';
import { RagBadge } from '../RagBadge';
import { BriefForm } from './BriefForm';
import { SuccessCriteria } from './SuccessCriteria';
import { formatDay } from '../../shared/exec/dates';
import { SECONDARY, LINK } from '../ui';
import { useAreaNames } from '../../api/areas';
import { PROJECT_STATUS_LABELS } from '../../lib/labels';
import { briefMarkdownHref, type WithReason } from '../../api/record';
import type { Link as ProjectLink, Project, ProjectPatch } from '../../shared/exec/schemas';

type Props = { project: Project; today: string; /** What the project has not set yet. */ gaps?: readonly string[]; pending: boolean; onSave: (patch: WithReason<ProjectPatch>, done: () => void) => void };

const isWeb = (url: string) => /^https?:\/\//i.test(url);

/** A web address opens in a new tab; a folder on this machine is shown as text, since a browser cannot open it. */
function LinkItem({ link }: { link: ProjectLink }) {
  return isWeb(link.url) ? (
    <a href={link.url} target="_blank" rel="noreferrer noopener" className={LINK}>{link.label}</a>
  ) : (
    <span>{link.label} <code className="text-sm text-ink-muted">{link.url}</code></span>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_1fr] gap-x-3">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="min-w-0 whitespace-pre-wrap break-words">{children}</dd>
    </div>
  );
}

const notSet = <span className="text-ink-muted">Not set</span>;

/** The top of the project page: the brief an agent reads, shown for a person and editable in place. */
export function BriefHeader({ project, today, gaps = [], pending, onSave }: Props) {
  const areaNames = useAreaNames();
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <section aria-label="Brief">
        <BriefForm project={project} pending={pending} onCancel={() => setEditing(false)} onSave={(patch) => onSave(patch, () => setEditing(false))} />
      </section>
    );
  }
  const late = project.targetDate !== null && project.targetDate < today && project.status === 'active';
  const dates = [
    project.startDate ? `starts ${formatDay(project.startDate, today)}` : '',
    project.targetDate ? `target ${formatDay(project.targetDate, today)}${late ? ' (passed)' : ''}` : '',
  ].filter(Boolean).join(', ');
  return (
    <section aria-label="Brief" className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <RagBadge rag={project.rag} />
        <span className="text-sm">{areaNames[project.area]}</span>
        {project.status !== 'active' && <span className="text-sm text-ink-muted">{PROJECT_STATUS_LABELS[project.status]}</span>}
        <span className="flex-1" />
        <a href={briefMarkdownHref(project.id)} target="_blank" rel="noreferrer" className={`${LINK} text-sm`}>Brief as markdown</a>
        <button type="button" onClick={() => setEditing(true)} className={SECONDARY}>Edit brief</button>
      </div>
      <dl className="space-y-1.5">
        <Row label="Vision">{project.vision || notSet}</Row>
        <Row label="Goal">{project.goal || notSet}</Row>
        <Row label="Why">{project.why || notSet}</Row>
        <Row label="Success">
          {project.successCriteria.length === 0 ? notSet : <SuccessCriteria criteria={project.successCriteria} pending={pending} onChange={(successCriteria) => onSave({ successCriteria }, () => undefined)} />}
        </Row>
        <Row label="Owner">{project.ownerName ?? notSet}</Row>
        <Row label="Dates">{dates || notSet}</Row>
        <Row label="Next move">{project.nextMove || notSet}</Row>
        <Row label="People">
          {project.people.length === 0 ? notSet : project.people.map((person) => (person.role ? `${person.name} (${person.role})` : person.name)).join(', ')}
        </Row>
        <Row label="Links">
          {project.links.length === 0 ? notSet : (
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {project.links.map((link) => <li key={`${link.label} ${link.url}`}><LinkItem link={link} /></li>)}
            </ul>
          )}
        </Row>
      </dl>
      {gaps.length > 0 && <p className="text-sm text-ink-muted">Still to set: {gaps.join(', ')}.</p>}
    </section>
  );
}
