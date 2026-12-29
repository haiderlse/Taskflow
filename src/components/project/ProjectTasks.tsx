import { Link } from 'react-router-dom';
import { useSourceMarks } from '../../lib/useSourceMarks';
import { CLOSED_MILESTONE_STATUSES } from '../../shared/exec/projectSchemas';
import { isGate } from '../../shared/exec/structure';
import type { Brief } from '../../shared/exec/recordViews';
import type { Task } from '../../shared/exec/schemas';
import { OwedActions } from '../tasks/OwedActions';
import { TaskLine } from '../tasks/TaskLine';
import { SECTION_TITLE } from '../ui';
import { AddTaskForm } from './AddTaskForm';

/** A project's open tasks: those in no milestone first, then each open milestone's, then what others owe. */
export function ProjectTasks({ brief }: { brief: Brief }) {
  const { project, milestones, otherTasks, owedToMe, today } = brief;
  const marksOf = useSourceMarks();
  // A gate is a decision, so it has no list of its own until it has tasks.
  const groups = milestones.filter(({ milestone, openTasks }) => openTasks.length > 0 || (!CLOSED_MILESTONE_STATUSES.includes(milestone.status) && !isGate(milestone)));
  const owedIds = new Set(owedToMe.map((task) => task.id));
  const row = (task: Task) => <TaskLine key={task.id} task={task} today={today} marks={marksOf(task.id)} />;
  const mine = (tasks: Task[]) => tasks.filter((task) => !owedIds.has(task.id));
  const loose = mine(otherTasks);
  return (
    <div className="space-y-7">
      <section aria-label="Tasks" className="space-y-1">
        {groups.length > 0 && <h2 className={SECTION_TITLE}>Tasks in no milestone</h2>}
        {loose.length > 0 && <ul>{loose.map(row)}</ul>}
        <AddTaskForm project={project} milestoneId={null} label={`New task in ${project.name}`} />
      </section>
      {groups.map(({ milestone, openTasks, done, total }) => (
        <section key={milestone.id} aria-label={milestone.title} className="space-y-1">
          <h2 className={SECTION_TITLE}>
            {milestone.title}
            <span className="ml-2 text-sm font-normal text-ink-muted">{`${done} of ${total} done`}</span>
          </h2>
          {mine(openTasks).length > 0 && <ul>{mine(openTasks).map(row)}</ul>}
          <AddTaskForm project={project} milestoneId={milestone.id} label={`New task in ${milestone.title}`} />
        </section>
      ))}
      {owedToMe.length > 0 && (
        <section aria-label="Owed to me" className="space-y-1">
          <h2 className={SECTION_TITLE}>Waiting on others</h2>
          <ul>{owedToMe.map((task) => <TaskLine key={task.id} task={task} today={today} marks={marksOf(task.id)} actions={<OwedActions task={task} today={today} />} />)}</ul>
        </section>
      )}
      <p className="text-sm text-ink-muted">Milestones, gates and their dates are under <Link to="?tab=plan" className="underline underline-offset-2">Plan</Link>.</p>
    </div>
  );
}
