import { useState } from 'react';
import { Link } from 'react-router-dom';
import { MilestoneSection } from './MilestoneSection';
import { MilestoneForm } from './MilestoneForm';
import { CARD, SECONDARY, SECTION_TITLE } from '../ui';
import { useCreateMilestone, useReorderMilestone } from '../../api/record';
import { useReportError } from '../../api/errors';
import type { Brief } from '../../shared/exec/recordViews';

/** The plan of a project: its milestones and gates in order. */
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
