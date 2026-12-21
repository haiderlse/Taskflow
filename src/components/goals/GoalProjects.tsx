import { Link } from 'react-router-dom';
import { LinkPicker } from '../notes/LinkPicker';
import { RagBadge } from '../RagBadge';
import { LINK, QUIET } from '../ui';
import { PROJECT_STATUS_LABELS } from '../../lib/labels';
import { basisText } from '../../lib/goalText';
import { useLinkGoalProject, useUnlinkGoalProject } from '../../api/goals';
import { useReportError } from '../../api/errors';
import type { Goal } from '../../shared/exec/goalSchemas';

type Props = { goal: Goal; projects: readonly { id: string; name: string }[] };

/** The projects that work towards a goal: each with how far it is and a way to unlink it, and a project not yet linked to add. */
export function GoalProjects({ goal, projects }: Props) {
  const link = useLinkGoalProject();
  const unlink = useUnlinkGoalProject();
  const report = useReportError();
  const busy = link.isPending || unlink.isPending;
  const linked = new Set(goal.projects.map((project) => project.id));
  return (
    <div className="space-y-1.5 text-sm">
      {goal.projects.length === 0 && <p className="text-ink-muted">No projects linked.</p>}
      <ul aria-label={`Projects of ${goal.title}`} className="space-y-1">
        {goal.projects.map((project) => (
          <li key={project.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
            <Link to={`/projects/${project.id}`} className={LINK}>{project.name}</Link>
            <RagBadge rag={project.rag} />
            <span className="text-ink-muted">
              {`${project.progress.percent}% · ${basisText(project.progress)}`}
              {project.status !== 'active' && ` · ${PROJECT_STATUS_LABELS[project.status]}${project.status === 'archived' ? ', not counted' : ''}`}
            </span>
            <button
              type="button"
              aria-label={`Unlink ${project.name}`}
              disabled={busy}
              onClick={() => unlink.mutate({ id: goal.id, projectId: project.id }, { onError: report('unlink the project') })}
              className={QUIET}
            >
              Unlink
            </button>
          </li>
        ))}
      </ul>
      <LinkPicker
        label={`Link a project to ${goal.title}`}
        placeholder="Link a project"
        options={projects.filter((project) => !linked.has(project.id))}
        onChange={(projectId) => projectId && link.mutate({ id: goal.id, projectId }, { onError: report('link the project') })}
        disabled={busy}
      />
    </div>
  );
}
