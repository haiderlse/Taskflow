import { scaleUtc } from 'd3';
import { addDays, formatDay } from '../../shared/exec/dates';
import { OPEN_STATUSES } from '../../shared/exec/schemas';
import type { TimelineDot, TimelineRow, TimelineTaskBar } from '../../shared/exec/recordViews';
import type { Zoom } from '../../shared/exec/timeline';

/** The chart is drawn in these units and scaled to its container by the SVG viewBox. */
export const WIDTH = 960;
export const LABEL_WIDTH = 190;
export const PAD = 12;
export const AXIS_HEIGHT = 30;
export const LANE = 22;
export const ROW_PAD = 8;

const utc = (date: string): Date => new Date(`${date}T00:00:00.000Z`);

/** Where a calendar day sits on the x axis: its left edge, its middle, and its right edge. */
export function dayScale(from: string, to: string) {
  const scale = scaleUtc().domain([utc(from), utc(addDays(to, 1))]).range([LABEL_WIDTH, WIDTH - PAD]);
  const start = (date: string): number => scale(utc(date));
  const end = (date: string): number => scale(utc(addDays(date, 1)));
  return { start, end, mid: (date: string): number => (start(date) + end(date)) / 2 };
}

const TICK_EVERY: Record<Zoom, number> = { week: 1, month: 7, quarter: 14 };

/** A tick a day when zoomed to weeks, one a week for a month, one a fortnight for a quarter. */
export function axisTicks(from: string, to: string, zoom: Zoom): { date: string; label: string }[] {
  const ticks: { date: string; label: string }[] = [];
  for (let date = from; date <= to; date = addDays(date, TICK_EVERY[zoom])) {
    const [weekday, day, month] = formatDay(date).split(' ');
    ticks.push({ date, label: zoom === 'week' ? `${weekday} ${day}` : `${day} ${month}` });
  }
  return ticks;
}

export type DotGroup = { date: string; tasks: TimelineDot[]; state: 'overdue' | 'done' | 'due' };

/** Tasks due on the same day share one dot, so they never hide each other. */
export function groupDots(dots: TimelineDot[], today: string): DotGroup[] {
  const dates = [...new Set(dots.map((dot) => dot.date))].sort();
  return dates.map((date) => {
    const tasks = dots.filter((dot) => dot.date === date);
    const open = tasks.some((task) => OPEN_STATUSES.includes(task.status));
    return { date, tasks, state: !open ? 'done' : date < today ? 'overdue' : 'due' };
  });
}

/** Task bars share lanes: each goes in the first lane whose last bar ends before it begins. */
export function packLanes(bars: TimelineTaskBar[]): TimelineTaskBar[][] {
  return bars.reduce<TimelineTaskBar[][]>((lanes, bar) => {
    const free = lanes.findIndex((lane) => lane[lane.length - 1].to < bar.from);
    return free === -1 ? [...lanes, [bar]] : lanes.map((lane, index) => (index === free ? [...lane, bar] : lane));
  }, []);
}

export type RowLayout = { row: TimelineRow; y: number; height: number; dots: DotGroup[]; taskLanes: TimelineTaskBar[][]; taskLane: number; dotLane: number };

/** Each milestone gets a lane of its own inside its project's row, the task bars are packed into lanes beneath, and the due dots share one lane under those. */
export function layoutRows(rows: TimelineRow[], today: string): { rows: RowLayout[]; height: number } {
  let y = AXIS_HEIGHT;
  const laid = rows.map((row) => {
    const dots = groupDots(row.dots, today);
    const taskLanes = packLanes(row.taskBars);
    const dotLane = row.bars.length + taskLanes.length;
    const lanes = Math.max(1, dotLane + (dots.length > 0 ? 1 : 0));
    const layout: RowLayout = { row, y, height: lanes * LANE + ROW_PAD * 2, dots, taskLanes, taskLane: row.bars.length, dotLane };
    y += layout.height;
    return layout;
  });
  return { rows: laid, height: y + PAD };
}

/** The middle of a lane, from the top of the chart. */
export const laneY = (layout: RowLayout, lane: number): number => layout.y + ROW_PAD + lane * LANE + LANE / 2;

export const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
