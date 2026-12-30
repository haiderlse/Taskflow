import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useProjects } from '../../api/projects';
import { useTaskDetail } from '../../api/tasks';
import { useToday } from '../../lib/useToday';
import type { Task } from '../../shared/exec/schemas';
import { Overlay } from '../Overlay';
import { SaveNote, TitleField } from './TaskFields';
import { useTaskSaver } from './useTaskSaver';
import { TaskPeek } from './TaskPeek';
import { useCompleteTask } from './useCompleteTask';

type TaskPanelApi = { open: (task: Task) => void };
const Context = createContext<TaskPanelApi>({ open: () => {} });

/** Opens a task in the side panel, from any row, card or day. */
export const useTaskPanel = (): TaskPanelApi => useContext(Context);

function Panel({ task: opened, onClose }: { task: Task; onClose: () => void }) {
  const detail = useTaskDetail(opened.id);
  const projects = useProjects();
  const { today } = useToday();
  const { complete, pending } = useCompleteTask();
  // What the server has now, once it is here: a date set in the panel shows in the panel.
  const task = detail.data?.task ?? opened;
  const project = (Array.isArray(projects.data) ? projects.data : []).find((other) => other.id === task.projectId) ?? null;
  const { state, save } = useTaskSaver(task.id);
  const finish = async () => {
    if (await complete(task)) onClose();
  };
  return (
    <Overlay label={task.title} side onClose={onClose} heading={<><TitleField task={task} save={save} /><SaveNote state={state} /></>}>
      <TaskPeek save={save} task={task} project={project ? { id: project.id, name: project.name } : null} today={today} completing={pending} onComplete={() => void finish()} onClose={onClose} />
    </Overlay>
  );
}

/** Holds the one task panel. It sits above the pages, so it opens the same way on all of them. */
export function TaskPanelProvider({ children }: { children: ReactNode }) {
  const [task, setTask] = useState<Task | null>(null);
  const close = useCallback(() => setTask(null), []);
  const api = useMemo(() => ({ open: setTask }), []);
  return (
    <Context.Provider value={api}>
      {children}
      {task && <Panel key={task.id} task={task} onClose={close} />}
    </Context.Provider>
  );
}
