import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { withNames, type NamedArea } from '../shared/exec/areas';
import type { Area } from '../shared/exec/schemas';
import { api, type ApiError } from './client';
import { areasKey, canvasesKey } from './keys';

/** What each area is called. Its own label until the names are here, and when they cannot be read. */
export function useAreaNames(): Record<Area, string> {
  const { data } = useQuery<NamedArea[], ApiError>({ queryKey: areasKey, queryFn: () => api.get<NamedArea[]>('/areas'), staleTime: 60_000 });
  return useMemo(() => withNames(Array.isArray(data) ? data : []), [data]);
}

export function useNameArea() {
  const client = useQueryClient();
  return useMutation<NamedArea, ApiError, NamedArea>({
    mutationFn: ({ area, name }) => api.patch<NamedArea>(`/areas/${area}`, { name }),
    onSuccess: () => Promise.all([areasKey, canvasesKey].map((queryKey) => client.invalidateQueries({ queryKey }))),
  });
}
