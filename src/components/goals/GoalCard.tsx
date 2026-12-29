import { useState } from 'react';
import { GoalEditForm } from './GoalEditForm';
import { GoalProgress } from './GoalProgress';
import { GoalProjects } from './GoalProjects';
import { MODE_LABELS } from './GoalFields';
import { PercentField } from './PercentField';
import { CARD, PILL, SMALL_BUTTON, SMALL_FIELD } from '../ui';
import { useAreaNames } from '../../api/areas';
import { periodText, sourceText } from '../../lib/goalText';
import { useUpdateGoal } from '../../api/goals';
import { useReportError } from '../../api/errors';
import { GOAL_PROGRESS_MODES, GOAL_STATUSES, GOAL_STATUS_LABELS, type Goal, type GoalPatch, type GoalProgressMode, type GoalStatus } from '../../shared/exec/goalSchemas';

type Props = { goal: Goal; projects: readonly { id: string; name: string }[] };

/** One goal: what it is and why, its period, its status and progress (both changed in place), and the projects that work towards it. */
export function GoalCard({ goal, projects }: Props) {
  const areaNames = useAreaNames();
  const [editing, setEditing] = useState(false);
  const update = useUpdateGoal();
  const report = useReportError();
  const save = (patch: GoalPatch, done?: () => void, refused?: () => void) =>
    update.mutate(
      { id: goal.id, patch },
      {
        onSuccess: done,
        onError: (error) => {
          refused?.();
          report('update the goal')(error);
        },
      }
    );
  return (
    <article aria-label={goal.title} className={`${CARD} space-y-3`}>
      {editing ? (
        <GoalEditForm goal={goal} pending={update.isPending} onCancel={() => setEditing(false)} onSave={(patch) => save(patch, () => setEditing(false))} />
      ) : (
        <header className="space-y-1">
          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
            <h3 className="min-w-0 font-medium [overflow-wrap:anywhere]">{goal.title}</h3>
            <button type="button" aria-label={`Edit ${goal.title}`} onClick={() => setEditing(true)} className={SMALL_BUTTON}>Edit</button>
          </div>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-muted">
            <span className={PILL}>{areaNames[goal.area]}</span>
            <span>{periodText(goal)}</span>
          </p>
          {goal.why && <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{goal.why}</p>}
        </header>
      )}
      <GoalProgress label={`${goal.title} progress`} percent={goal.percent} note={sourceText(goal)} />
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label={`Status of ${goal.title}`} value={goal.status} disabled={update.isPending} onChange={(e) => save({ status: e.target.value as GoalStatus })} className={SMALL_FIELD}>
          {GOAL_STATUSES.map((status) => <option key={status} value={status}>{GOAL_STATUS_LABELS[status]}</option>)}
        </select>
        <select aria-label={`Progress of ${goal.title}`} value={goal.progressMode} disabled={update.isPending} onChange={(e) => save({ progressMode: e.target.value as GoalProgressMode })} className={SMALL_FIELD}>
          {GOAL_PROGRESS_MODES.map((mode) => <option key={mode} value={mode}>{MODE_LABELS[mode]}</option>)}
        </select>
        {goal.progressMode === 'manual' && (
          <PercentField label={`Percent done of ${goal.title}`} value={goal.manualPercent} disabled={update.isPending} onSave={(manualPercent, refused) => save({ manualPercent }, undefined, refused)} />
        )}
      </div>
      <GoalProjects goal={goal} projects={projects} />
    </article>
  );
}
