import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PersonDetail, PersonInput, PersonPatch, PersonRecord, PersonSummary } from '../shared/exec/peopleSchemas';
import { api, ApiError } from './client';
import { peopleKey } from './keys';

export { peopleKey };

/** Everyone, with how many open asks came from each and how many tasks wait on each. */
export function usePeople() {
  return useQuery<PersonSummary[], ApiError>({ queryKey: peopleKey, queryFn: () => api.get<PersonSummary[]>('/people') });
}

/** One person with the open tasks they asked for and the tasks waiting on them. */
export function usePerson(id: string) {
  return useQuery<PersonDetail, ApiError>({ queryKey: [...peopleKey, id], queryFn: () => api.get<PersonDetail>(`/people/${id}`) });
}

/** A new name or alias changes which tasks are whose, so every people query is read again. */
function usePeopleMutation<TVariables>(mutationFn: (variables: TVariables) => Promise<PersonRecord>) {
  const queryClient = useQueryClient();
  return useMutation<PersonRecord, ApiError, TVariables>({ mutationFn, onSuccess: () => queryClient.invalidateQueries({ queryKey: peopleKey }) });
}

export const useCreatePerson = () => usePeopleMutation((input: PersonInput) => api.post<PersonRecord>('/people', input));

export const useUpdatePerson = () =>
  usePeopleMutation(({ id, patch }: { id: string; patch: PersonPatch }) => api.patch<PersonRecord>(`/people/${id}`, patch));
