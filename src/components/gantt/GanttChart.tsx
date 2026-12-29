import { useMemo, useRef } from 'react';
import { AXIS_HEIGHT, LABEL_WIDTH, PAD, WIDTH, axisTicks, clip, dayScale } from '../timeline/layout';
import { BAR_FILL } from '../timeline/TimelineChart';
import { formatDay } from '../../shared/exec/dates';
import { spanOf, type GanttModel, type TaskDates } from '../../shared/exec/gantt';
import type { Gantt, GanttTask } from '../../shared/exec/recordViews';
import type { Zoom } from '../../shared/exec/timeline';
import { ROW, dayWidth, layoutArrows, layoutGantt, type GroupLine } from './ganttLayout';
import { GateFlag } from '../timeline/GateFlag';
import { isGate } from '../../shared/exec/structure';
import { GanttRowBar } from './GanttRowBar';
import { useBarDrag, type DragPreview } from './useBarDrag';
import { arrowLabel, datesInWords, milestoneLabel } from './words';

type Props = {
  gantt: Gantt;
  model: GanttModel;
  from: string;
  to: string;
  zoom: Zoom;
  selectedId: string | null;
  /** A change on its way to the server: the bar is drawn where it was dropped until the answer comes. */
  pending: DragPreview | null;
  onSelect: (task: GanttTask) => void;
  onReschedule: (task: GanttTask, dates: TaskDates) => void;
};

const MILESTONE_HEIGHT = 8;

function GroupRow({ line, today }: { line: GroupLine; today: string }) {
  const { group, box, y } = line;
  return (
    <g>
      <rect aria-hidden="true" x={0} y={y - ROW / 2} width={WIDTH} height={ROW} className="fill-paper dark:fill-ink-muted/15" />
      <text x={PAD} y={y + 4} className="fill-ink text-[12px] font-semibold dark:fill-paper">
        {group.title.length > 24 && <title>{group.title}</title>}
        {clip(group.title, 24)}
      </text>
      {group.milestone && isGate(group.milestone) && box && <GateFlag x={box.x + box.width / 2} y={y} decision={group.milestone.decision} label={milestoneLabel(group, today)} />}
      {group.milestone && !isGate(group.milestone) && box && (
        <rect role="img" aria-label={milestoneLabel(group, today)} x={box.x} y={y - MILESTONE_HEIGHT / 2} width={Math.max(box.width, 3)} height={MILESTONE_HEIGHT} rx={2} strokeWidth={1.5} className={BAR_FILL[group.milestone.status]}>
          <title>{milestoneLabel(group, today)}</title>
        </rect>
      )}
    </g>
  );
}

/** One project on a date axis: a heading row per milestone, a bar per dated task, arrows for what waits on what, and a line for today. */
export function GanttChart({ gantt, model, from, to, zoom, selectedId, pending, onSelect, onReschedule }: Props) {
  const { today } = gantt;
  const svg = useRef<SVGSVGElement>(null);
  const scale = useMemo(() => dayScale(from, to), [from, to]);
  const { preview, handlers, consumeDrop } = useBarDrag(svg, dayWidth(from, to), onReschedule);
  const moved = preview ?? pending;
  const layout = layoutGantt(model, scale, moved ? { taskId: moved.taskId, span: spanOf(moved.dates.startDate, moved.dates.dueDate, from, to) } : null);
  const arrows = layoutArrows(model.arrows, layout.anchors);
  const titles = new Map(gantt.tasks.map((task) => [task.id, task.title]));
  const bottom = layout.height - PAD;
  const showToday = today >= from && today <= to;
  const previewAnchor = preview ? layout.anchors.get(preview.taskId) : undefined;
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-paper-raised dark:border-ink-muted dark:bg-ink">
      <svg
        ref={svg}
        role="group"
        aria-label={`Gantt chart of ${gantt.name} from ${formatDay(from, today)} to ${formatDay(to, today)}`}
        viewBox={`0 0 ${WIDTH} ${layout.height}`}
        className="w-full min-w-[880px] select-none font-sans"
      >
        {layout.rows.map((line) => (line.kind === 'group' ? <GroupRow key={`g-${line.group.key}`} line={line} today={today} /> : null))}
        {axisTicks(from, to, zoom).map((tick) => (
          <g key={tick.date} aria-hidden="true">
            <line x1={scale.start(tick.date)} x2={scale.start(tick.date)} y1={AXIS_HEIGHT - 8} y2={bottom} className="stroke-line dark:stroke-ink-muted/60" />
            <text x={scale.start(tick.date) + 3} y={AXIS_HEIGHT - 12} className="fill-ink-muted text-[11px]">{tick.label}</text>
          </g>
        ))}
        <line x1={LABEL_WIDTH} x2={LABEL_WIDTH} y1={AXIS_HEIGHT - 8} y2={bottom} className="stroke-line dark:stroke-ink-muted" />
        <line x1={0} x2={WIDTH} y1={bottom} y2={bottom} className="stroke-line dark:stroke-ink-muted" />
        {layout.rows.map((line) =>
          line.kind === 'task' ? (
            <GanttRowBar
              key={line.row.task.id}
              line={line}
              today={today}
              selected={selectedId === line.row.task.id}
              moving={moved?.taskId === line.row.task.id}
              onSelect={() => {
                if (!consumeDrop()) onSelect(line.row.task);
              }}
              drag={(mode) => handlers(line.row.task, mode)}
            />
          ) : null
        )}
        {arrows.map((arrow) => {
          const [waitedOn, waiting] = arrow.key.split('>');
          const colour = arrow.conflict ? 'stroke-red-600 dark:stroke-red-400' : 'stroke-ink-muted dark:stroke-paper/70';
          return (
            <g key={arrow.key} role="img" aria-label={arrowLabel(arrow, titles.get(waiting) ?? 'A task', titles.get(waitedOn) ?? 'another task')} className="pointer-events-none">
              <path d={arrow.d} fill="none" strokeWidth={1.5} strokeDasharray={arrow.conflict ? '4 3' : undefined} className={colour} />
              <path d={`M ${arrow.tip.x - 6} ${arrow.tip.y - 4} L ${arrow.tip.x} ${arrow.tip.y} L ${arrow.tip.x - 6} ${arrow.tip.y + 4} Z`} className={arrow.conflict ? 'fill-red-600 dark:fill-red-400' : 'fill-ink-muted dark:fill-paper/70'} />
            </g>
          );
        })}
        {gantt.targetDate !== null && gantt.targetDate >= from && gantt.targetDate <= to && (
          <g className="pointer-events-none">
            <line role="img" aria-label={`Target date, ${formatDay(gantt.targetDate, today)}`} x1={scale.end(gantt.targetDate)} x2={scale.end(gantt.targetDate)} y1={AXIS_HEIGHT - 8} y2={bottom} strokeWidth={1.5} strokeDasharray="6 4" className="stroke-brand" />
            <text aria-hidden="true" x={scale.end(gantt.targetDate) - 4} y={layout.height - 1} textAnchor="end" className="fill-brand-strong text-[10px] font-medium dark:fill-[#a9c1f5]">Target</text>
          </g>
        )}
        {showToday && (
          <g className="pointer-events-none">
            <line role="img" aria-label={`Today, ${formatDay(today)}`} x1={scale.mid(today)} x2={scale.mid(today)} y1={AXIS_HEIGHT - 8} y2={bottom} strokeWidth={1.5} className="stroke-red-600" />
            <text aria-hidden="true" x={scale.mid(today)} y={layout.height - 1} textAnchor="middle" className="fill-red-600 text-[10px] font-medium">Today</text>
          </g>
        )}
        {preview && previewAnchor && (
          <text aria-hidden="true" x={Math.min(previewAnchor.left, WIDTH - PAD - 150)} y={previewAnchor.y - ROW / 2 - 1} className="pointer-events-none fill-ink text-[10px] font-medium dark:fill-paper">
            {datesInWords(preview.dates, today)}
          </text>
        )}
      </svg>
    </div>
  );
}
