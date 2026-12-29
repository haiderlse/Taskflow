import { Link } from 'react-router-dom';
import { useCanvasGlances } from '../api/canvas';
import { MiniMap } from '../components/canvas/MiniMap';
import { EmptyState } from '../components/EmptyState';
import { LoadError } from '../components/LoadError';
import { Loading } from '../components/Loading';
import { RagBadge } from '../components/RagBadge';
import { ScreenShell } from '../components/ScreenShell';
import { OVERLINE, SECONDARY, plural } from '../components/ui';
import { useAreaNames } from '../api/areas';
import { AREAS, type Area } from '../shared/exec/schemas';
import type { CanvasGlance } from '../shared/exec/canvasSchemas';

function Tile({ glance: { project, area, openTasks, overdue, segments, thoughts } }: { glance: CanvasGlance }) {
  return (
    <Link
      to={project ? `/projects/${project.id}/canvas` : `/canvas/areas/${area?.area}`}
      className="flex flex-col overflow-hidden rounded-xl border border-line bg-paper-raised transition-colors hover:border-brand focus-visible:border-brand dark:border-ink-muted dark:bg-ink"
    >
      <MiniMap segments={segments} thoughts={thoughts} />
      <span className="flex items-start justify-between gap-3 px-4 pt-3">
        <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{project ? project.name : `${area?.name}: all projects`}</span>
        {project && <RagBadge rag={project.rag} />}
      </span>
      <span className="px-4 pb-3 pt-1 text-sm text-ink-muted">
        {openTasks === 0 ? 'No open tasks' : plural(openTasks, 'open task')}
        {overdue > 0 && <span className="font-medium text-red-700 dark:text-red-400">, {overdue} overdue</span>}
      </span>
    </Link>
  );
}

type Group = { key: string; title: string; glances: CanvasGlance[] };

/** An area that has a canvas of its own comes first, under its own name, with that canvas ahead of its projects'; then the other areas. */
function groupsOf(glances: readonly CanvasGlance[], areaNames: Record<Area, string>): Group[] {
  const own = glances.flatMap((glance) => (glance.project === null && glance.area ? [{ key: glance.area.area, title: areaNames[glance.area.area], glances: [glance, ...glances.filter((other) => other.project?.area === glance.area?.area)] }] : []));
  const rest = AREAS.filter((area) => !own.some((group) => group.key === area)).map((area) => ({ key: area, title: areaNames[area], glances: glances.filter((glance) => glance.project?.area === area) }));
  return [...own, ...rest].filter((group) => group.glances.length > 0);
}

/** Every project's canvas, small, side by side: pick one to open it. */
export default function ProjectCanvases() {
  const query = useCanvasGlances();
  const areaNames = useAreaNames();
  const groups = groupsOf(query.data ?? [], areaNames);
  return (
    <ScreenShell title="Project canvases" subtitle="One for each project, drawn from what Taskflow holds on it. Move, reword or add anything; it stays as you leave it." wide actions={<Link to="/canvas" className={SECONDARY}>Your own canvas</Link>}>
      {query.isError && <LoadError what="the canvases" error={query.error} onRetry={() => void query.refetch()} />}
      {!query.data && !query.isError && <Loading what="the canvases" lines={5} />}
      {query.data && groups.length === 0 && <EmptyState title="No projects yet."><Link to="/projects" className="underline">Add one on the portfolio</Link></EmptyState>}
      {groups.map((group) => (
        <section key={group.key} aria-label={group.title} className="space-y-3">
          <h2 className={OVERLINE}>{group.title}</h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {group.glances.map((glance) => <Tile key={glance.project?.id ?? group.key} glance={glance} />)}
          </div>
        </section>
      ))}
    </ScreenShell>
  );
}
