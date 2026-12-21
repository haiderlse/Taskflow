import { AXIS_HEIGHT, LABEL_WIDTH, PAD, WIDTH, type dayScale } from '../timeline/layout';
import { daysBetween } from '../../shared/exec/dates';
import type { GanttArrow, GanttGroup, GanttModel, GanttRow, GanttSpan } from '../../shared/exec/gantt';

/** Where things sit on the Gantt chart, in the same units as the all-projects timeline. */

type Scale = ReturnType<typeof dayScale>;

export const ROW = 28;
/** How far an arrow runs out of a bar before it turns. */
export const STUB = 8;

/** The width of one day, in chart units. */
export const dayWidth = (from: string, to: string): number => (WIDTH - PAD - LABEL_WIDTH) / (daysBetween(from, to) + 1);

export type Box = { x: number; width: number };

/** The part of a span inside the window, from the left edge of its first day to the right edge of its last. */
export function boxOf(span: GanttSpan, scale: Scale): Box | null {
  if (span.outside !== null) return null;
  const x = scale.start(span.from);
  return { x, width: scale.end(span.to) - x };
}

export type GroupLine = { kind: 'group'; group: GanttGroup; y: number; box: Box | null };
export type TaskLine = { kind: 'task'; group: GanttGroup; row: GanttRow; span: GanttSpan; y: number; box: Box | null };
export type Anchor = { left: number; right: number; y: number };
export type GanttLayout = { rows: (GroupLine | TaskLine)[]; height: number; anchors: Map<string, Anchor> };

/** One task drawn with other dates than it has: a drag in progress, or a save on its way. */
export type Override = { taskId: string; span: GanttSpan | null };

/**
 * A heading row per group, then a row per task; `y` is the middle of the row. An
 * override changes where one bar is drawn, never which row it is on, so a bar
 * does not jump while it is being dragged.
 */
export function layoutGantt(model: GanttModel, scale: Scale, override: Override | null = null): GanttLayout {
  const anchors = new Map<string, Anchor>();
  const lines = model.groups.flatMap((group) => [{ group, row: null }, ...group.rows.map((row) => ({ group, row }))]);
  const rows = lines.map(({ group, row }, index): GroupLine | TaskLine => {
    const y = AXIS_HEIGHT + index * ROW + ROW / 2;
    if (row === null) return { kind: 'group', group, y, box: group.span ? boxOf(group.span, scale) : null };
    const span = (override !== null && override.taskId === row.task.id ? override.span : null) ?? row.span;
    const box = boxOf(span, scale);
    if (box) anchors.set(row.task.id, { left: box.x, right: box.x + box.width, y });
    return { kind: 'task', group, row, span, y, box };
  });
  return { rows, height: AXIS_HEIGHT + rows.length * ROW + PAD, anchors };
}

/**
 * From the end of the bar waited on to the start of the bar that waits, in straight
 * pieces. When the second begins before the first ends, the line doubles back
 * through the gap between two rows.
 */
export function arrowPath(from: Pick<Anchor, 'right' | 'y'>, to: Pick<Anchor, 'left' | 'y'>): string {
  const out = from.right + STUB;
  if (to.left >= out) return `M ${from.right} ${from.y} H ${out} V ${to.y} H ${to.left}`;
  const gap = from.y + (to.y >= from.y ? ROW / 2 : -ROW / 2);
  return `M ${from.right} ${from.y} H ${out} V ${gap} H ${to.left - STUB} V ${to.y} H ${to.left}`;
}

export type ArrowLine = { key: string; d: string; tip: { x: number; y: number }; conflict: boolean };

/** Only links whose two bars are drawn get an arrow; the rest are told in words. */
export function layoutArrows(arrows: GanttArrow[], anchors: Map<string, Anchor>): ArrowLine[] {
  return arrows.flatMap((arrow) => {
    const from = anchors.get(arrow.from);
    const to = anchors.get(arrow.to);
    if (!from || !to) return [];
    return [{ key: `${arrow.from}>${arrow.to}`, d: arrowPath(from, to), tip: { x: to.left, y: to.y }, conflict: arrow.conflict }];
  });
}
