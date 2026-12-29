import { useState } from 'react';
import { ScreenShell } from '../components/ScreenShell';
import { LoadError } from '../components/LoadError';
import { Loading } from '../components/Loading';
import { EmptyState } from '../components/EmptyState';
import { NewGoalForm } from '../components/goals/NewGoalForm';
import { GoalCard } from '../components/goals/GoalCard';
import { OVERLINE, PRIMARY, SECONDARY } from '../components/ui';
import { useGoals } from '../api/goals';
import { useProjects } from '../api/projects';
import { GOAL_STATUS_LABELS, type GoalStatus } from '../shared/exec/goalSchemas';

/** Goals still being worked towards first, then the ones that ended. */
const GROUPS: readonly GoalStatus[] = ['on_track', 'at_risk', 'off_track', 'none', 'achieved', 'dropped'];

/** What the projects are for: each goal with its period, its status, how far it is and the projects that work towards it. */
export default function Goals() {
  const [adding, setAdding] = useState(false);
  const goals = useGoals();
  const projects = useProjects();
  // The picker is a nicety: a list that cannot be read leaves it empty.
  const options = Array.isArray(projects.data) ? projects.data.filter((project) => project.status !== 'archived') : [];
  const groups = GROUPS.map((status) => ({ status, goals: (goals.data ?? []).filter((goal) => goal.status === status) })).filter((group) => group.goals.length > 0);
  return (
    <ScreenShell title="Goals" subtitle="The bigger results your projects work towards." actions={<button type="button" aria-expanded={adding} onClick={() => setAdding(!adding)} className={adding ? SECONDARY : PRIMARY}>{adding ? 'Close' : 'New goal'}</button>}>
      {adding && <NewGoalForm projects={options} />}
      {goals.isError && <LoadError what="the goals" error={goals.error} onRetry={() => void goals.refetch()} />}
      {!goals.data && !goals.isError && <Loading what="the goals" />}
      {goals.data && goals.data.length === 0 && <EmptyState title="No goals yet.">A goal is a result bigger than one project, such as “Healify profitable by June”. New goal names one; link the projects that lead to it and their progress adds up here.</EmptyState>}
      {groups.map((group) => (
        <section key={group.status} aria-label={GOAL_STATUS_LABELS[group.status]} className="space-y-3">
          <h2 className={OVERLINE}>{GOAL_STATUS_LABELS[group.status]}</h2>
          <div className="space-y-3">
            {group.goals.map((goal) => <GoalCard key={goal.id} goal={goal} projects={options} />)}
          </div>
        </section>
      ))}
    </ScreenShell>
  );
}
