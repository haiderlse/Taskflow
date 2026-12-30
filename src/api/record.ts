import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Project, ProjectPatch, Task, TaskPatch } from '../shared/exec/schemas';
import type { Milestone, MilestoneCreate, MilestonePatch, TaskChase, Update, UpdateCreate } from '../shared/exec/projectSchemas';
import type { Event } from '../shared/exec/eventSchemas';
import type { Brief, Gantt, History, Portfolio, Timeline } from '../shared/exec/recordViews';
import { api, ApiError, EXEC_API_BASE } from './client';
import { tickHoldOf } from '../lib/tickHold';
import { daysKey, projectsKey, tasksKey, weeksKey } from './keys';

/**
 * The project record: portfolio, brief, milestones, updates and history.
 * Every read sits under the projects key and every write refreshes it, along
 * with the task lists and the day, so no screen shows a stale count.
 */

const portfolioKey = [...projectsKey, 'portfolio'] as const;
const timelineKey = [...projectsKey, 'timeline'] as const;
const briefKey = (id: string) => [...projectsKey, id, 'brief'] as const;
const updatesKey = (id: string) => [...projectsKey, id, 'updates'] as const;
const eventsKey = (id: string) => [...projectsKey, id, 'events'] as const;

export const usePortfolio = () => useQuery<Portfolio, ApiError>({ queryKey: portfolioKey, queryFn: () => api.get<Portfolio>('/portfolio') });

export const useBrief = (id: string) => useQuery<Brief, ApiError>({ queryKey: briefKey(id), queryFn: () => api.get<Brief>(`/projects/${id}/brief`) });

/** Where the same brief is served as a markdown document. */
export const briefMarkdownHref = (id: string): string => `${EXEC_API_BASE}/projects/${id}/brief?format=md`;

export const useUpdates = (id: string) =>
  useQuery<Update[], ApiError>({ queryKey: updatesKey(id), queryFn: () => api.get<Update[]>(`/projects/${id}/updates`) });

export const useProjectHistory = (id: string) =>
  useQuery<History, ApiError>({ queryKey: eventsKey(id), queryFn: () => api.get<History>(`/projects/${id}/history?limit=${HISTORY_LIMIT}`) });

/** The previous window stays on screen while the next one loads, so zooming does not flash. */
export const useTimeline = (from: string, to: string, enabled: boolean) =>
  useQuery<Timeline, ApiError>({
    queryKey: [...timelineKey, from, to],
    queryFn: () => api.get<Timeline>(`/timeline?from=${from}&to=${to}`),
    enabled,
    placeholderData: keepPreviousData,
  });

/** One project for its Gantt chart. It sits under the projects key, so every write to a task or milestone refreshes it. */
export const useGantt = (id: string, enabled: boolean) =>
  useQuery<Gantt, ApiError>({ queryKey: [...projectsKey, id, 'gantt'], queryFn: () => api.get<Gantt>(`/projects/${id}/gantt`), enabled });

function useRecordMutation<TVariables, TData>(mutationFn: (variables: TVariables) => Promise<TData>) {
  const queryClient = useQueryClient();
  return useMutation<TData, ApiError, TVariables>({
    mutationFn,
    onSuccess: () => Promise.all([projectsKey, tasksKey, daysKey, weeksKey].map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
    // A write that half-happened (the task was captured, filing it failed) still changed something.
    onError: () => void Promise.all([projectsKey, tasksKey].map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  });
}

/** `reason` travels in the body; the server lifts it out and records it with the change. */
export type WithReason<T> = T & { reason?: string };

export const useSaveProject = () =>
  useRecordMutation(({ id, patch }: { id: string; patch: WithReason<ProjectPatch> }) => api.patch<Project>(`/projects/${id}`, patch));

export const useCreateMilestone = () =>
  useRecordMutation(({ projectId, input }: { projectId: string; input: Partial<MilestoneCreate> & { title: string } }) =>
    api.post<Milestone>(`/projects/${projectId}/milestones`, input)
  );

export const useUpdateMilestone = () =>
  useRecordMutation(({ id, patch }: { id: string; patch: MilestonePatch }) => api.patch<Milestone>(`/milestones/${id}`, patch));

export const useReorderMilestone = () =>
  useRecordMutation(({ id, position }: { id: string; position: number }) => api.post<Milestone[]>(`/milestones/${id}/reorder`, { position }));

export const useDeleteMilestone = () => useRecordMutation((id: string) => api.delete<{ id: string }>(`/milestones/${id}`));

export type NewProjectTask = { title: string; context: Task['context']; projectId: string; milestoneId: string | null };

/**
 * Capture stays capture: the task is created in the inbox, then filed under the
 * project (and milestone) as "later". If filing fails the capture is taken back, so
 * trying again does not leave two; if even that fails the task is in the inbox.
 */
export const useAddProjectTask = () =>
  useRecordMutation(async ({ title, context, projectId, milestoneId }: NewProjectTask) => {
    const task = await api.post<Task>('/tasks', { title, context });
    try {
      return await api.patch<Task>(`/tasks/${task.id}`, { projectId, milestoneId, status: 'later' });
    } catch (error) {
      await api.delete<{ id: string }>(`/tasks/${task.id}`).catch(() => undefined);
      throw error;
    }
  });

/** How many changes the history asks for; the page says so when there may be more. */
export const HISTORY_LIMIT = 100;

export const useSetTask = () => useRecordMutation(({ id, patch }: { id: string; patch: TaskPatch }) => api.patch<Task>(`/tasks/${id}`, patch));

/** Finishing a task from its row. The lists wait to be read again until the row may go: see tickHold. */
export function useFinishInPlace() {
  const queryClient = useQueryClient();
  const hold = tickHoldOf(queryClient);
  const refresh = () => Promise.all([projectsKey, tasksKey, daysKey, weeksKey].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
  return useMutation<Task, ApiError, string>({
    mutationFn: (id) => api.patch<Task>(`/tasks/${id}`, { status: 'done' }),
    onMutate: (id) => hold.hold(id),
    onSuccess: () => hold.whenFree(refresh),
    onError: (_error, id) => {
      hold.drop(id);
      hold.whenFree(refresh);
    },
  });
}

export const useChaseTask = () =>
  useRecordMutation(({ id, input }: { id: string; input: Pick<TaskChase, 'note' | 'followUpDate'> }) => api.post<Task>(`/tasks/${id}/chase`, input));

export const useReceiveTask = () => useRecordMutation(({ id, note }: { id: string; note: string }) => api.post<Task>(`/tasks/${id}/receive`, { note }));

export const useAddUpdate = () =>
  useRecordMutation(({ projectId, input }: { projectId: string; input: Pick<UpdateCreate, 'kind' | 'body'> }) =>
    api.post<Update>(`/projects/${projectId}/updates`, input)
  );

export const useUndoEvent = () => useRecordMutation((eventId: string) => api.post<Event>(`/events/${eventId}/undo`, {}));
