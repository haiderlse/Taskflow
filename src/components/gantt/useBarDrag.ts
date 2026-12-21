import { useCallback, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { WIDTH } from '../timeline/layout';
import { dragDates, snapDays, type DragMode, type TaskDates } from '../../shared/exec/gantt';
import type { GanttTask } from '../../shared/exec/recordViews';

type Drag = { task: GanttTask; mode: DragMode; originX: number; days: number };
export type DragPreview = { taskId: string; dates: TaskDates };
type Handlers = {
  onPointerDown: (event: PointerEvent<SVGElement>) => void;
  onPointerMove: (event: PointerEvent<SVGElement>) => void;
  onPointerUp: (event: PointerEvent<SVGElement>) => void;
  onPointerCancel: () => void;
};

const datesOf = (task: GanttTask): TaskDates => ({ startDate: task.startDate, dueDate: task.dueDate });

/**
 * Dragging a bar or one of its edges with a mouse or a pen (a finger scrolls the chart, and a tap opens the panel). The distance is
 * read in screen pixels and turned into whole days by the width a day has on screen
 * right now, so it is right at any zoom and any size of chart. Nothing is saved
 * until the pointer is let go; a press that moved less than half a day is a click.
 */
export function useBarDrag(svg: RefObject<SVGSVGElement | null>, unitsPerDay: number, onDrop: (task: GanttTask, dates: TaskDates) => void) {
  const [drag, setDrag] = useState<Drag | null>(null);
  /** Set by a drop so the click the browser sends after it does not also select the bar. */
  const dropped = useRef(false);

  const pixelsPerDay = useCallback(() => {
    const width = svg.current?.getBoundingClientRect().width ?? 0;
    // A chart that has not been laid out (or a test's) counts one pixel per unit.
    return unitsPerDay * (width > 0 ? width / WIDTH : 1);
  }, [svg, unitsPerDay]);

  const handlers = useCallback(
    (task: GanttTask, mode: DragMode): Handlers => ({
      onPointerDown: (event) => {
        // A finger on the chart is scrolling it: a swipe that happens to start on a bar must not move a task. Touch uses the panel.
        if (event.button !== 0 || event.pointerType === 'touch') return;
        event.stopPropagation();
        dropped.current = false;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        setDrag({ task, mode, originX: event.clientX, days: 0 });
      },
      onPointerMove: (event) => {
        if (!drag || drag.task.id !== task.id) return;
        const days = snapDays(event.clientX - drag.originX, pixelsPerDay());
        if (days !== drag.days) setDrag({ ...drag, days });
      },
      onPointerUp: (event) => {
        if (!drag || drag.task.id !== task.id) return;
        const days = snapDays(event.clientX - drag.originX, pixelsPerDay());
        setDrag(null);
        if (days === 0) return;
        dropped.current = true;
        onDrop(drag.task, dragDates(drag.mode, datesOf(drag.task), days));
      },
      onPointerCancel: () => setDrag(null),
    }),
    [drag, pixelsPerDay, onDrop]
  );

  const preview: DragPreview | null = drag && drag.days !== 0 ? { taskId: drag.task.id, dates: dragDates(drag.mode, datesOf(drag.task), drag.days) } : null;
  /** True once, right after a drop: the caller skips the click that follows it. */
  const consumeDrop = useCallback(() => {
    const was = dropped.current;
    dropped.current = false;
    return was;
  }, []);
  return { preview, handlers, consumeDrop };
}
