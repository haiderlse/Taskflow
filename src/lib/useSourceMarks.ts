import { useMemo } from 'react';
import { useTaskSources } from '../api/tasks';
import type { Source } from '../shared/exec/captureSchemas';

const NONE: readonly Source['kind'][] = [];

/** For a task id, the kinds of source it came from, each once. Empty until the list arrives, and when it cannot be read: the marks are a nicety. */
export function useSourceMarks(): (taskId: string) => readonly Source['kind'][] {
  const sources = useTaskSources();
  const byTask = useMemo(() => {
    const map = new Map<string, Source['kind'][]>();
    for (const source of sources.data ?? []) {
      const kinds = map.get(source.taskId) ?? [];
      if (!kinds.includes(source.kind)) map.set(source.taskId, [...kinds, source.kind]);
    }
    return map;
  }, [sources.data]);
  return (taskId) => byTask.get(taskId) ?? NONE;
}
