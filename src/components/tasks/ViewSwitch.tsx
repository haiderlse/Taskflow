import { chip } from '../ui';

export const TASK_VIEWS = ['list', 'board', 'calendar'] as const;
export type TaskView = (typeof TASK_VIEWS)[number];
export const isTaskView = (value: string | null): value is TaskView => TASK_VIEWS.includes(value as TaskView);

const LABELS: Record<TaskView, string> = { list: 'List', board: 'Board', calendar: 'Calendar' };

/** The same open tasks three ways: by project, by status, by due day. */
export function ViewSwitch({ view, onView }: { view: TaskView; onView: (view: TaskView) => void }) {
  return (
    <div role="group" aria-label="View" className="flex flex-wrap gap-2">
      {TASK_VIEWS.map((name) => (
        <button key={name} type="button" aria-pressed={view === name} onClick={() => onView(name)} className={chip(view === name)}>
          {LABELS[name]}
        </button>
      ))}
    </div>
  );
}
