import { describe, it, expect } from 'vitest';
import { AXIS_HEIGHT, LABEL_WIDTH, PAD, WIDTH, dayScale } from '../timeline/layout';
import { buildGantt, spanOf } from '../../shared/exec/gantt';
import type { Gantt, GanttTask } from '../../shared/exec/recordViews';
import { ROW, STUB, arrowPath, boxOf, dayWidth, layoutArrows, layoutGantt } from './ganttLayout';

const FROM = '2026-12-13';
const TO = '2026-12-26';
const DAY = (WIDTH - PAD - LABEL_WIDTH) / 14;
const scale = dayScale(FROM, TO);

const task = (id: string, overrides: Partial<GanttTask> = {}): GanttTask => ({ id, title: `Task ${id}`, status: 'later', milestoneId: null, startDate: null, dueDate: null, ...overrides });
const gantt = (tasks: GanttTask[], links: Gantt['links'] = []): Gantt => ({ projectId: 'p1', name: 'Eluvo', today: FROM, startDate: null, targetDate: null, milestones: [], tasks, links });
const model = (tasks: GanttTask[], links: Gantt['links'] = []) => buildGantt(gantt(tasks, links), FROM, TO);

describe('dayWidth', () => {
  it('is the plotting width shared out over the days of the window', () => {
    expect(dayWidth(FROM, TO)).toBeCloseTo(DAY);
  });
});

describe('boxOf', () => {
  const span = (start: string | null, due: string | null) => model([task('t', { startDate: start, dueDate: due })]).groups[0].rows[0].span;

  it('runs from the left edge of the first day to the right edge of the last', () => {
    expect(boxOf(span('2026-12-15', '2026-12-17'), scale)).toEqual({ x: expect.closeTo(LABEL_WIDTH + 2 * DAY), width: expect.closeTo(3 * DAY) });
    expect(boxOf(span(null, '2026-12-13'), scale)).toEqual({ x: expect.closeTo(LABEL_WIDTH), width: expect.closeTo(DAY) });
  });

  it('is clipped at the edges of the window', () => {
    expect(boxOf(span('2026-12-01', '2026-12-14'), scale)).toEqual({ x: expect.closeTo(LABEL_WIDTH), width: expect.closeTo(2 * DAY) });
    const whole = boxOf(span('2026-12-20', '2027-02-01'), scale);
    expect((whole?.x ?? 0) + (whole?.width ?? 0)).toBeCloseTo(WIDTH - PAD);
  });

  it('is nothing for a span outside the window', () => {
    expect(boxOf(span('2026-12-01', '2026-12-05'), scale)).toBeNull();
    expect(boxOf(span(null, '2027-01-05'), scale)).toBeNull();
  });
});

describe('layoutGantt', () => {
  const tasks = [task('a', { startDate: '2026-12-14', dueDate: '2026-12-15' }), task('b', { dueDate: '2026-12-18' }), task('gone', { dueDate: '2026-11-01' })];

  it('gives each group a heading row and each task a row under it', () => {
    const laid = layoutGantt(model(tasks), scale);
    expect(laid.rows.map((row) => [row.kind, row.kind === 'task' ? row.row.task.id : row.group.title, row.y])).toEqual([
      ['group', 'No milestone', AXIS_HEIGHT + ROW / 2],
      ['task', 'gone', AXIS_HEIGHT + ROW * 1.5],
      ['task', 'a', AXIS_HEIGHT + ROW * 2.5],
      ['task', 'b', AXIS_HEIGHT + ROW * 3.5],
    ]);
    expect(laid.height).toBe(AXIS_HEIGHT + 4 * ROW + PAD);
  });

  it('remembers where each drawn bar begins and ends, for the arrows', () => {
    const laid = layoutGantt(model(tasks), scale);
    expect(laid.anchors.get('a')).toEqual({ left: expect.closeTo(LABEL_WIDTH + DAY), right: expect.closeTo(LABEL_WIDTH + 3 * DAY), y: AXIS_HEIGHT + ROW * 2.5 });
    expect(laid.anchors.has('gone')).toBe(false);
  });

  it('draws one row with other dates while it is being dragged, without moving it up or down', () => {
    const laid = layoutGantt(model(tasks), scale, { taskId: 'a', span: spanOf('2026-12-20', '2026-12-21', FROM, TO) });
    expect(laid.anchors.get('a')).toEqual({ left: expect.closeTo(LABEL_WIDTH + 7 * DAY), right: expect.closeTo(LABEL_WIDTH + 9 * DAY), y: AXIS_HEIGHT + ROW * 2.5 });
  });
});

describe('arrowPath', () => {
  it('goes right, then up or down, then right into the bar that waits', () => {
    expect(arrowPath({ right: 300, y: 50 }, { left: 400, y: 106 })).toBe(`M 300 50 H ${300 + STUB} V 106 H 400`);
    expect(arrowPath({ right: 300, y: 106 }, { left: 400, y: 50 })).toBe(`M 300 106 H ${300 + STUB} V 50 H 400`);
  });

  it('doubles back between the rows when the bar that waits begins before the other ends', () => {
    expect(arrowPath({ right: 400, y: 50 }, { left: 300, y: 106 })).toBe(`M 400 50 H ${400 + STUB} V ${50 + ROW / 2} H ${300 - STUB} V 106 H 300`);
    expect(arrowPath({ right: 400, y: 106 }, { left: 300, y: 50 })).toBe(`M 400 106 H ${400 + STUB} V ${106 - ROW / 2} H ${300 - STUB} V 50 H 300`);
  });
});

describe('layoutArrows', () => {
  it('draws an arrow for each link whose two bars are on the chart, ending at the start of the one that waits', () => {
    const tasks = [task('a', { startDate: '2026-12-14', dueDate: '2026-12-15' }), task('b', { startDate: '2026-12-18', dueDate: '2026-12-19' }), task('gone', { dueDate: '2026-11-01' })];
    const built = model(tasks, [{ taskId: 'b', blockedById: 'a' }, { taskId: 'a', blockedById: 'gone' }]);
    const arrows = layoutArrows(built.arrows, layoutGantt(built, scale).anchors);
    expect(arrows).toHaveLength(1);
    expect(arrows[0]).toMatchObject({ key: 'a>b', conflict: false, tip: { x: expect.closeTo(LABEL_WIDTH + 5 * DAY), y: AXIS_HEIGHT + ROW * 3.5 } });
    expect(arrows[0].d.startsWith(`M ${LABEL_WIDTH + 3 * DAY} `)).toBe(true);
  });
});
