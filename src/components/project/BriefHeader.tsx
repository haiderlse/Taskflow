import { useState } from 'react';
import { BriefForm } from './BriefForm';
import { SuccessCriteria } from './SuccessCriteria';
import { formatDay } from '../../shared/exec/dates';
import { SECONDARY, LINK } from '../ui';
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

/** The brief an agent reads, shown for a person and editable in place. What is not set is not drawn, only named once below. */
export function BriefHeader({ project, today, gaps = [], pending, onSave }: Props) {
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
  const rows: { label: string; body: React.ReactNode }[] = [
    { label: 'Vision', body: project.vision },
    { label: 'Goal', body: project.goal },
    { label: 'Why', body: project.why },
    { label: 'Success', body: project.successCriteria.length > 0 && <SuccessCriteria criteria={project.successCriteria} pending={pending} onChange={(successCriteria) => onSave({ successCriteria }, () => undefined)} /> },
    { label: 'Owner', body: project.ownerName },
    { label: 'Dates', body: dates },
    { label: 'People', body: project.people.map((person) => (person.role ? `${person.name} (${person.role})` : person.name)).join(', ') },
    {
      label: 'Links',
      body: project.links.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1">
          {project.links.map((link) => <li key={`${link.label} ${link.url}`}><LinkItem link={link} /></li>)}
        </ul>
      ),
    },
  ].filter((row) => Boolean(row.body));
  return (
    <section aria-label="Brief" className="space-y-3">
      {rows.length > 0 && <dl className="space-y-2">{rows.map((row) => <Row key={row.label} label={row.label}>{row.body}</Row>)}</dl>}
      {gaps.length > 0 && <p className="text-sm text-ink-muted">Still to set: {gaps.join(', ')}.</p>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" onClick={() => setEditing(true)} className={SECONDARY}>Edit brief</button>
        <a href={briefMarkdownHref(project.id)} target="_blank" rel="noreferrer" className={`${LINK} text-sm`}>Brief as markdown</a>
      </div>
    </section>
  );
}
