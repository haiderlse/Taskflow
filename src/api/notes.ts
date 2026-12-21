import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Note, NoteInput, NoteKind, NoteLink, NotePatch } from '../shared/exec/noteSchemas';
import { api, ApiError } from './client';
import { toQueryString } from './query';
import { notesKey, projectsKey, tasksKey } from './keys';

export { notesKey };

/** Notes newest first; every kind when none is named. */
export function useNotes(kind?: NoteKind) {
  return useQuery<Note[], ApiError>({ queryKey: [...notesKey, kind ?? 'all'], queryFn: () => api.get<Note[]>(`/notes${toQueryString({ kind })}`) });
}

/** A task, a person and a project brief each list the notes tied to them, so a note write refreshes those too. */
function useNotesMutation<TVariables>(mutationFn: (variables: TVariables) => Promise<Note>) {
  const queryClient = useQueryClient();
  return useMutation<Note, ApiError, TVariables>({
    mutationFn,
    onSuccess: () => Promise.all([notesKey, tasksKey, projectsKey].map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  });
}

export const useCreateNote = () => useNotesMutation((input: NoteInput) => api.post<Note>('/notes', input));

export const useUpdateNote = () => useNotesMutation(({ id, patch }: { id: string; patch: NotePatch }) => api.patch<Note>(`/notes/${id}`, patch));

export const useAddNoteLink = () => useNotesMutation(({ id, link }: { id: string; link: NoteLink }) => api.post<Note>(`/notes/${id}/links`, link));

export const useRemoveNoteLink = () =>
  useNotesMutation(({ id, link }: { id: string; link: NoteLink }) => api.delete<Note>(`/notes/${id}/links/${link.entityType}/${encodeURIComponent(link.entityId)}`));
