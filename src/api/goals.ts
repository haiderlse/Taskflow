import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Goal, GoalInput, GoalPatch } from '../shared/exec/goalSchemas';
import { api, ApiError } from './client';
import { goalsKey, projectsKey } from './keys';

export { goalsKey };

/** Every goal with its progress and linked projects, soonest end of period first. */
export function useGoals() {
  return useQuery<Goal[], ApiError>({ queryKey: goalsKey, queryFn: () => api.get<Goal[]>('/goals') });
}

/** A project's brief and its portfolio card name the goals it supports, so a goal write refreshes the project record too. */
function useGoalMutation<TVariables>(mutationFn: (variables: TVariables) => Promise<Goal>) {
  const queryClient = useQueryClient();
  return useMutation<Goal, ApiError, TVariables>({
    mutationFn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: projectsKey }),
  });
}

export const useCreateGoal = () => useGoalMutation((input: GoalInput) => api.post<Goal>('/goals', input));

export const useUpdateGoal = () => useGoalMutation(({ id, patch }: { id: string; patch: GoalPatch }) => api.patch<Goal>(`/goals/${id}`, patch));

export const useLinkGoalProject = () => useGoalMutation(({ id, projectId }: { id: string; projectId: string }) => api.post<Goal>(`/goals/${id}/projects`, { projectId }));

export const useUnlinkGoalProject = () =>
  useGoalMutation(({ id, projectId }: { id: string; projectId: string }) => api.delete<Goal>(`/goals/${id}/projects/${encodeURIComponent(projectId)}`));
