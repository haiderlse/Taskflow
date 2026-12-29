export const TASK_VIEWS = ['list', 'board', 'calendar'] as const;
export type TaskView = (typeof TASK_VIEWS)[number];
export const isTaskView = (value: string | null): value is TaskView => TASK_VIEWS.includes(value as TaskView);

const LABELS: Record<TaskView, string> = { list: 'List', board: 'Board', calendar: 'Calendar' };

/** The same open tasks three ways: by project, by status, by due day. */
export function ViewSwitch({ view, onView }: { view: TaskView; onView: (view: TaskView) => void }) {
  return (
    <div role="group" aria-label="View" className="inline-flex rounded-lg bg-paper p-0.5 dark:bg-[#26282b]">
      {TASK_VIEWS.map((name) => (
        <button key={name} type="button" aria-pressed={view === name} onClick={() => onView(name)} className={`rounded-md px-3 py-1.5 text-sm ${view === name ? 'bg-paper-raised font-medium shadow-sm dark:bg-[#3a3d42]' : 'text-ink-muted hover:text-ink dark:hover:text-paper'}`}>
          {LABELS[name]}
        </button>
      ))}
    </div>
  );
}
