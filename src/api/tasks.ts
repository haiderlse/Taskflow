import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { OPEN_STATUSES, type Context, type Task, type TaskPatch, type TaskStatus } from '../shared/exec/schemas';
import type { CaptureResult, TaskDetail, TaskSource } from '../shared/exec/captureSchemas';
import type { TaskType } from '../shared/exec/categories';
import { api, ApiError } from './client';
import { toQueryString } from './query';
import { daysKey, projectsKey, tasksKey } from './keys';

export { tasksKey };

export type TaskFilters = { status?: TaskStatus[]; context?: Context; week?: string; followUpBy?: string };
export type CaptureInput = { title: string; context: Context; notes?: string };

export const taskListPath = (filters: TaskFilters): string =>
  `/tasks${toQueryString({ status: filters.status, context: filters.context, week: filters.week, followUpBy: filters.followUpBy })}`;

export function useTasks(filters: TaskFilters = {}) {
  return useQuery<Task[], ApiError>({ queryKey: [...tasksKey, filters], queryFn: () => api.get<Task[]>(taskListPath(filters)) });
}

/** Every task that is not finished or killed: what All tasks and Today's due list read. */
export const useOpenTasks = (options: { enabled?: boolean } = {}) => {
  const filters: TaskFilters = { status: [...OPEN_STATUSES] };
  return useQuery<Task[], ApiError>({ queryKey: [...tasksKey, filters], queryFn: () => api.get<Task[]>(taskListPath(filters)), enabled: options.enabled ?? true });
};

/** Where each open task came from. Under the tasks key, so a capture or a finish refreshes it. */
export function useTaskSources() {
  return useQuery<TaskSource[], ApiError>({ queryKey: [...tasksKey, 'sources'], queryFn: () => api.get<TaskSource[]>('/tasks/sources') });
}

/** One task with the sources it came from. Under the tasks key, so any task write refreshes it. */
export function useTaskDetail(id: string) {
  return useQuery<TaskDetail, ApiError>({ queryKey: [...tasksKey, 'detail', id], queryFn: () => api.get<TaskDetail>(`/tasks/${id}`) });
}

/** Every write invalidates every tasks query and the day, so lists and Today refresh without bookkeeping. */
function useTasksMutation<TVariables, TData>(mutationFn: (variables: TVariables) => Promise<TData>) {
  const queryClient = useQueryClient();
  return useMutation<TData, ApiError, TVariables>({
    mutationFn,
    onSuccess: () => Promise.all([queryClient.invalidateQueries({ queryKey: tasksKey }), queryClient.invalidateQueries({ queryKey: daysKey })]),
  });
}

export const useCaptureTask = () => useTasksMutation((input: CaptureInput) => api.post<Task>('/tasks', input));

export const useUpdateTask = () =>
  useTasksMutation(({ id, patch }: { id: string; patch: TaskPatch }) => api.patch<Task>(`/tasks/${id}`, patch));

export const useRollTask = () =>
  useTasksMutation(({ id, date }: { id: string; date: string }) => api.post<Task>(`/tasks/${id}/roll`, { date }));

export const useDeleteTask = () => useTasksMutation((id: string) => api.delete<{ id: string }>(`/tasks/${id}`));

/** What the Add task dialog sends: only the title is needed. */
export type QuickTask = { title: string; context: Context; dueDate?: string; type?: TaskType; projectId?: string };

/**
 * Add a task from anywhere. It goes in through capture, so it lands in the inbox
 * with its due date and type. Naming a project files it there as "later", the way
 * the project page does; if filing fails the capture is taken back, so trying
 * again does not leave two.
 */
export function useQuickAddTask() {
  const queryClient = useQueryClient();
  return useMutation<Task, ApiError, QuickTask>({
    mutationFn: async ({ projectId, ...capture }) => {
      const { task } = await api.post<CaptureResult>('/capture', capture);
      if (task === null) throw new ApiError(409, 'CONFLICT', 'that was captured before and deleted');
      if (!projectId) return task;
      try {
        return await api.patch<Task>(`/tasks/${task.id}`, { projectId, status: 'later' });
      } catch (error) {
        await api.delete<{ id: string }>(`/tasks/${task.id}`).catch(() => undefined);
        throw error;
      }
    },
    onSettled: () => Promise.all([tasksKey, daysKey, projectsKey].map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  });
}
