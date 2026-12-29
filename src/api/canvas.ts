import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { Canvas, CanvasGlance, OwnedCanvas } from '../shared/exec/canvasSchemas';
import { createSaveQueue, type SaveOp, type SaveOutcome, type SaveQueue } from '../lib/saveQueue';
import { api, ApiError } from './client';
import { canvasGlancesKey, canvasKey } from './keys';

export type CanvasKind = 'segments' | 'thoughts' | 'connections';
export type CanvasQueue = SaveQueue<CanvasKind>;
type Refusal = (error: ApiError) => void;
type CanvasSaves = { queue: CanvasQueue; onRefused: (listener: Refusal) => () => void };

const METHODS = { create: 'POST', patch: 'PATCH', delete: 'DELETE' } as const;
/** Refusals that say something about the change itself; anything else (no connection, a restart, a lapsed sign-in) may pass. */
const FINAL: readonly ApiError['code'][] = ['VALIDATION', 'CONSTRAINT', 'CONFLICT', 'NOT_FOUND', 'FORBIDDEN'];

/** One queue for the whole app, not one per visit: leaving the screen must not lose or reorder what is still being saved. */
const queues = new WeakMap<QueryClient, CanvasSaves>();

function savesOf(client: QueryClient): CanvasSaves {
  const known = queues.get(client);
  if (known) return known;
  const listeners = new Set<Refusal>();
  let refusal: ApiError | null = null;
  const send = async (op: SaveOp<CanvasKind>, attempt: number): Promise<SaveOutcome> => {
    try {
      await api.save(METHODS[op.type], op.type === 'create' ? `/${op.kind}` : `/${op.kind}/${op.id}`, op.type === 'create' ? { id: op.id, ...op.body } : op.body);
      return 'saved';
    } catch (error) {
      if (!(error instanceof ApiError) || !FINAL.includes(error.code)) return 'retry';
      // Tried before and its answer got lost: it is there, or gone, as it should be.
      if ((op.type === 'create' && error.code === 'CONFLICT' && attempt > 0) || (op.type === 'delete' && error.code === 'NOT_FOUND')) return 'saved';
      refusal = error;
      return 'rejected';
    }
  };
  const queue = createSaveQueue<CanvasKind>({ send, onRejected: () => listeners.forEach((listener) => refusal && listener(refusal)) });
  const saves: CanvasSaves = {
    queue,
    onRefused: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  queues.set(client, saves);
  return saves;
}

export const useCanvasSaves = (): CanvasSaves => savesOf(useQueryClient());

/** Whose canvas: `id` is what the things on it carry, `path` is where the API has it. Null is the one that belongs to nothing. */
export type CanvasAddress = { id: string; path: string } | null;
export const projectCanvas = (projectId: string): CanvasAddress => ({ id: projectId, path: `/projects/${projectId}/canvas` });
export const areaCanvas = (area: string): CanvasAddress => ({ id: area, path: `/canvases/areas/${area}` });

/** The canvas as the server has it, and how many changes this page had made when it was read. */
export type LoadedCanvas = { canvas: Canvas & Partial<Pick<OwnedCanvas, 'project' | 'area' | 'news'>>; revision: number };

export function useCanvas(address: CanvasAddress) {
  const { queue } = useCanvasSaves();
  return useQuery<LoadedCanvas, ApiError>({
    queryKey: canvasKey(address?.id ?? null),
    // Never shown from memory: the screen would open on the map as it was before the last visit's edits.
    gcTime: 0,
    queryFn: async () => {
      await queue.settle();
      if (queue.getStatus() === 'failing') throw new ApiError(0, 'NETWORK', 'changes are still waiting to be saved');
      const revision = queue.getRevision();
      return { canvas: await api.get<Canvas>(address?.path ?? '/canvas'), revision };
    },
    // A project that is not there will not be there on the next try either.
    retry: (failures, error) => error.code !== 'NOT_FOUND' && failures < 2,
  });
}

/** Puts what a project or an area has gained on its canvas. What was changed here goes first, so the answer has it. */
export function useAddNews(address: NonNullable<CanvasAddress>) {
  const client = useQueryClient();
  const { queue } = useCanvasSaves();
  return useMutation<LoadedCanvas, ApiError>({
    mutationFn: async () => {
      await queue.settle();
      const revision = queue.getRevision();
      return { canvas: await api.post<OwnedCanvas>(`${address.path}/news`, {}), revision };
    },
    onSuccess: (loaded) => client.setQueryData(canvasKey(address.id), loaded),
  });
}

export function useCanvasGlances() {
  const { queue } = useCanvasSaves();
  return useQuery<CanvasGlance[], ApiError>({
    queryKey: canvasGlancesKey,
    gcTime: 0,
    queryFn: async () => {
      await queue.settle();
      return api.get<CanvasGlance[]>('/canvases');
    },
  });
}
