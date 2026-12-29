import { useState } from 'react';
import { MilestoneSection } from './MilestoneSection';
import { MilestoneForm } from './MilestoneForm';
import { TaskRows } from './TaskRows';
import { AddTaskForm } from './AddTaskForm';
import { CARD, SECONDARY, SECTION_TITLE } from '../ui';
import { useCreateMilestone, useReorderMilestone } from '../../api/record';
import { useReportError } from '../../api/errors';
import type { Brief } from '../../shared/exec/recordViews';

/** The plan of a project: its milestones in order, then the open tasks that belong to none. */
export function Milestones({ brief }: { brief: Brief }) {
  const { project, milestones, otherTasks, today } = brief;
  const [adding, setAdding] = useState(false);
  const create = useCreateMilestone();
  const reorder = useReorderMilestone();
  const report = useReportError();
  const move = (id: string, position: number) => reorder.mutate({ id, position }, { onError: report('move the milestone') });
  return (
    <section aria-label="Milestones" className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className={SECTION_TITLE}>Milestones and gates</h2>
        {!adding && <button type="button" onClick={() => setAdding(true)} className={SECONDARY}>Add milestone or gate</button>}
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
      {milestones.length === 0 && !adding && <p className="text-ink-muted">No milestones yet. A milestone is a dated step towards the goal.</p>}
      {milestones.map((entry, index) => (
        <MilestoneSection
          key={entry.milestone.id}
          entry={entry}
          project={project}
          today={today}
          position={index + 1}
          count={milestones.length}
          moving={reorder.isPending}
          onMove={move}
        />
      ))}
      <section aria-label="Other tasks" className={`${CARD} space-y-3`}>
        <h3 className="font-medium">Other tasks <span className="text-sm font-normal text-ink-muted">in no milestone</span></h3>
        <TaskRows tasks={otherTasks} today={today} />
        <AddTaskForm project={project} milestoneId={null} label="New task in no milestone" />
      </section>
    </section>
  );
}
