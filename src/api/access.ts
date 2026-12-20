import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ApiKey, ApiKeyCreate, CreatedApiKey, Proposal, ProposalStatus, ProposalView, SignInWindow } from '../shared/exec/accessSchemas';
import { api, ApiError } from './client';
import { apiKeysKey, signInKey, daysKey, projectsKey, proposalsKey, tasksKey, weeksKey } from './keys';

/** Proposals waiting for Ali, and the API keys other apps call with. */

const countKey = [...proposalsKey, 'count'] as const;

export const useProposals = (status?: ProposalStatus) =>
  useQuery<ProposalView[], ApiError>({
    queryKey: [...proposalsKey, 'list', status ?? 'all'],
    queryFn: () => api.get<ProposalView[]>(status ? `/proposals?status=${status}` : '/proposals'),
  });

/** How many are waiting. Asked again every minute and whenever the tab is looked at, so the badge keeps up with the apps. */
export const usePendingCount = () =>
  useQuery<{ pending: number }, ApiError>({
    queryKey: countKey,
    queryFn: () => api.get<{ pending: number }>('/proposals/count'),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    retry: false,
  });

/** A decision changes the queue, and an approval changes the record itself. */
function useDecision(verb: 'approve' | 'reject') {
  const queryClient = useQueryClient();
  return useMutation<Proposal, ApiError, { id: string; reason: string }>({
    mutationFn: ({ id, reason }) => api.post<Proposal>(`/proposals/${id}/${verb}`, { reason }),
    // Also after a refusal: "already decided" means the queue on screen is out of date.
    onSettled: () =>
      Promise.all([proposalsKey, projectsKey, tasksKey, daysKey, weeksKey].map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  });
}

export const useApproveProposal = () => useDecision('approve');
export const useRejectProposal = () => useDecision('reject');

export const useApiKeys = () => useQuery<ApiKey[], ApiError>({ queryKey: apiKeysKey, queryFn: () => api.get<ApiKey[]>('/keys') });

export function useCreateApiKey() {
  const queryClient = useQueryClient();
  return useMutation<CreatedApiKey, ApiError, ApiKeyCreate>({
    mutationFn: (input) => api.post<CreatedApiKey>('/keys', input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: apiKeysKey }),
  });
}

export function useRevokeApiKey() {
  const queryClient = useQueryClient();
  return useMutation<ApiKey, ApiError, string>({
    mutationFn: (id) => api.delete<ApiKey>(`/keys/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: apiKeysKey }),
  });
}

/** Sign-in for a hosted assistant: shut unless Ali opened it in the last ten minutes. */
export const useSignInWindow = () => useQuery<SignInWindow, ApiError>({ queryKey: signInKey, queryFn: () => api.get<SignInWindow>('/keys/sign-in'), refetchOnWindowFocus: true });

export function useOpenSignIn() {
  const queryClient = useQueryClient();
  return useMutation<SignInWindow, ApiError, void>({
    mutationFn: () => api.post<SignInWindow>('/keys/sign-in', {}),
    onSuccess: (window) => queryClient.setQueryData(signInKey, window),
  });
}
