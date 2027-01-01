import { useState } from 'react';
import { Link } from 'react-router-dom';
import { MilestoneSection } from './MilestoneSection';
import { MilestoneForm } from './MilestoneForm';
import { CARD, SECONDARY, SECTION_TITLE } from '../ui';
import { useCreateMilestone, useReorderMilestone } from '../../api/record';
import { useReportError } from '../../api/errors';
import { isGate } from '../../shared/exec/structure';
import { CLOSED_MILESTONE_STATUSES } from '../../shared/exec/projectSchemas';
import { formatDay } from '../../shared/exec/dates';
import type { Brief } from '../../shared/exec/recordViews';

/** Horizontal summary strip of all milestones and gates: done (green), active (blue), late (red), planned (muted). */
function RoadmapStrip({ entries, today }: { entries: Brief['milestones']; today: string }) {
  if (entries.length === 0) return null;
  return (
    <ol aria-label="Roadmap" className="flex items-start gap-0 overflow-x-auto rounded-xl border border-line bg-paper px-4 py-3 dark:border-edge dark:bg-[#26282b]">
      {entries.map(({ milestone, done, total }, index) => {
        const closed = CLOSED_MILESTONE_STATUSES.includes(milestone.status);
        const late = !closed && milestone.dueDate !== null && milestone.dueDate < today;
        const gate = isGate(milestone);
        const dot =
          milestone.status === 'done'
            ? 'bg-done border-done'
            : late
              ? 'bg-red-600 border-red-600 dark:bg-red-400 dark:border-red-400'
              : milestone.status === 'active'
                ? 'bg-brand border-brand'
                : 'bg-paper-raised border-ink-muted/60 dark:bg-ink';
        return (
          <li key={milestone.id} className="flex min-w-[7.5rem] flex-1 items-start">
            <a
              href={`#milestone-${milestone.id}`}
              className="group flex min-w-0 flex-1 flex-col items-start gap-1 pr-3 text-left"
            >
              <span className="flex w-full items-center">
                <span
                  aria-hidden="true"
                  className={`h-3 w-3 shrink-0 border-2 transition-transform group-hover:scale-110 ${gate ? 'rotate-45 rounded-[2px]' : 'rounded-full'} ${dot}`}
                />
                {index < entries.length - 1 && (
                  <span aria-hidden="true" className="ml-2 h-px flex-1 bg-line dark:bg-edge" />
                )}
              </span>
              <span className={`max-w-[10rem] truncate text-xs font-medium ${late ? 'text-red-700 dark:text-red-400' : closed ? 'text-ink-muted' : ''}`}>
                {milestone.title}
              </span>
              <span className="text-[11px] tabular-nums text-ink-muted">
                {milestone.dueDate ? formatDay(milestone.dueDate, today) : total > 0 ? `${done}/${total}` : gate ? 'Gate' : 'No date'}
              </span>
            </a>
          </li>
        );
      })}
    </ol>
  );
}

/** The plan of a project: a roadmap strip above its milestones and gates in order. */
export function Milestones({ brief }: { brief: Brief }) {
  const { project, milestones, today } = brief;
  const [adding, setAdding] = useState(false);
  const create = useCreateMilestone();
  const reorder = useReorderMilestone();
  const report = useReportError();
  const move = (id: string, position: number) => reorder.mutate({ id, position }, { onError: report('move the milestone') });
  return (
    <section aria-label="Milestones" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className={SECTION_TITLE}>Milestones and gates</h2>
        <div className="flex flex-wrap gap-2">
          <Link to={`/projects/${project.id}/gantt`} className={SECONDARY}>Gantt chart</Link>
          {!adding && <button type="button" onClick={() => setAdding(true)} className={SECONDARY}>Add milestone or gate</button>}
        </div>
      </div>
      {adding && (
        <div className={CARD}>
          <MilestoneForm
            submitLabel="Add milestone"
            pending={create.isPending}
            onCancel={() => setAdding(false)}
            onSubmit={(input) => create.mutate({ projectId: project.id, input }, { onSuccess: () => setAdding(false), onError: report('add the milestone') })}
          />
        </div>
      )}
      {milestones.length === 0 && !adding && <p className="text-ink-muted">No milestones yet. A milestone is a dated step towards the goal; a gate is a go or no-go decision.</p>}
      <RoadmapStrip entries={milestones} today={today} />
      {milestones.map((entry, index) => (
        <MilestoneSection
          key={entry.milestone.id}
          entry={entry}
          today={today}
          position={index + 1}
          count={milestones.length}
          moving={reorder.isPending}
          onMove={move}
        />
      ))}
    </section>
  );
}
