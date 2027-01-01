import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CLOSED_MILESTONE_STATUSES } from '../../shared/exec/projectSchemas';
import { isGate } from '../../shared/exec/structure';
import type { Brief } from '../../shared/exec/recordViews';
import type { Task } from '../../shared/exec/schemas';
import { Icon } from '../Icon';
import { OwedActions } from '../tasks/OwedActions';
import { TaskLine } from '../tasks/TaskLine';
import { SECTION_TITLE, chip } from '../ui';
import { AddTaskForm } from './AddTaskForm';

const TABLE_HEAD = (
  <div aria-hidden="true" className="hidden border-b border-line pb-1 pl-7 pr-2 text-[11px] font-medium uppercase tracking-wide text-ink-muted md:grid md:grid-cols-[minmax(0,1fr)_5.5rem_9rem_5.5rem] md:gap-x-4 dark:border-edge">
    <span>Task</span>
    <span>Status</span>
    <span>People</span>
    <span className="text-right">Due</span>
  </div>
);

/** A project's open tasks: compact table rows, collapsible milestones with progress bars, and optional Hide later. */
export function ProjectTasks({ brief }: { brief: Brief }) {
  const { project, milestones, otherTasks, owedToMe, today } = brief;
  const owedIds = new Set(owedToMe.map((task) => task.id));
  const allOpen = [...otherTasks, ...milestones.flatMap((entry) => entry.openTasks)].filter((task) => !owedIds.has(task.id));
  const laterCount = allOpen.filter((task) => task.status === 'later').length;
  const [showLater, setShowLater] = useState(allOpen.length <= 12);
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  const toggle = (id: string) =>
    setFolded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // A gate is a decision, so it has no list of its own until it has tasks.
  const groups = milestones.filter(({ milestone, openTasks }) => openTasks.length > 0 || (!CLOSED_MILESTONE_STATUSES.includes(milestone.status) && !isGate(milestone)));
  const row = (task: Task) => <TaskLine key={task.id} task={task} today={today} compact />;
  const visible = (tasks: Task[]) => tasks.filter((task) => !owedIds.has(task.id) && (showLater || task.status !== 'later'));
  const loose = visible(otherTasks);
  const looseHidden = otherTasks.filter((task) => !owedIds.has(task.id)).length - loose.length;

  return (
    <div className="space-y-6">
      {laterCount > 0 && allOpen.length > 6 && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" aria-pressed={!showLater} onClick={() => setShowLater((value) => !value)} className={chip(!showLater)}>
            {showLater ? 'Hide later' : 'Hiding later'}
            <span className="tabular-nums">{laterCount}</span>
          </button>
        </div>
      )}

      <section aria-label="Tasks" className="space-y-1">
        {groups.length > 0 && <h2 className={SECTION_TITLE}>Tasks in no milestone</h2>}
        {loose.length > 0 && (
          <>
            {TABLE_HEAD}
            <ul>{loose.map(row)}</ul>
          </>
        )}
        {loose.length === 0 && looseHidden > 0 && (
          <p className="py-1 text-xs text-ink-muted">{`${looseHidden} later task${looseHidden === 1 ? '' : 's'} hidden.`}</p>
        )}
        <AddTaskForm project={project} milestoneId={null} label={`New task in ${project.name}`} />
      </section>

      {groups.map(({ milestone, openTasks, done, total }) => {
        const shown = visible(openTasks);
        const isOpen = !folded.has(milestone.id);
        const pct = total > 0 ? Math.round((done / total) * 100) : 0;
        return (
          <section key={milestone.id} aria-label={milestone.title} className="space-y-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => toggle(milestone.id)}
                className="-ml-1.5 flex items-center gap-1.5 rounded px-1 py-0.5 text-left hover:bg-paper dark:hover:bg-[#26282b]"
              >
                <Icon name="caret" className={`h-4 w-4 text-ink-muted transition-transform ${isOpen ? '' : '-rotate-90'}`} />
                <h2 className={SECTION_TITLE}>{milestone.title}</h2>
              </button>
              <span className="text-xs tabular-nums text-ink-muted">{`${done} of ${total} done`}</span>
              {total > 0 && (
                <div aria-hidden="true" className="h-1.5 w-20 overflow-hidden rounded-full bg-line dark:bg-edge">
                  <div className="h-full rounded-full bg-done transition-all" style={{ width: `${pct}%` }} />
                </div>
              )}
            </div>
            {isOpen && shown.length > 0 && (
              <>
                {TABLE_HEAD}
                <ul>{shown.map(row)}</ul>
              </>
            )}
            {isOpen && <AddTaskForm project={project} milestoneId={milestone.id} label={`New task in ${milestone.title}`} />}
          </section>
        );
      })}

      {owedToMe.length > 0 && (
        <section aria-label="Owed to me" className="space-y-1">
          <h2 className={SECTION_TITLE}>
            Waiting on others <span className="ml-1 text-sm font-normal tabular-nums text-ink-muted">{owedToMe.length}</span>
          </h2>
          <ul>{owedToMe.map((task) => <TaskLine key={task.id} task={task} today={today} compact actions={<OwedActions task={task} today={today} />} />)}</ul>
        </section>
      )}
      <p className="text-sm text-ink-muted">Milestones, gates and their dates are under <Link to="?tab=plan" className="underline underline-offset-2">Plan</Link>.</p>
    </div>
  );
}
