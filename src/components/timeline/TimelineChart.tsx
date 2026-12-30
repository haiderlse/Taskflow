import { Link } from 'react-router-dom';
import { AXIS_HEIGHT, LABEL_WIDTH, PAD, WIDTH, axisTicks, clip, dayScale, laneY, layoutRows, type DotGroup, type RowLayout } from './layout';
import { FLAG_WIDTH, GateFlag } from './GateFlag';
import { GATE_DECISION_LABELS } from '../../shared/exec/structure';
import { MILESTONE_STATUS_LABELS } from '../../lib/labels';
import { formatDay } from '../../shared/exec/dates';
import { OPEN_STATUSES } from '../../shared/exec/schemas';
import type { Timeline, TimelineBar, TimelineTaskBar } from '../../shared/exec/recordViews';
import type { Zoom } from '../../shared/exec/timeline';

type Scale = ReturnType<typeof dayScale>;

export const BAR_FILL: Record<TimelineBar['status'], string> = {
  planned: 'fill-paper-raised stroke-ink dark:fill-ink dark:stroke-paper',
  active: 'fill-ink stroke-ink dark:fill-paper dark:stroke-paper',
  done: 'fill-ink-muted stroke-ink-muted opacity-60',
  dropped: 'fill-none stroke-ink-muted',
};

const DOT_FILL: Record<DotGroup['state'], string> = {
  overdue: 'fill-red-600',
  done: 'fill-ink-muted',
  due: 'fill-ink dark:fill-paper',
};

const BAR_HEIGHT = 15;
const CHAR = 6.2;

function Bar({ bar, project, scale, y, today }: { bar: TimelineBar; project: string; scale: Scale; y: number; today: string }) {
  const gate = bar.kind === 'gate';
  const x = gate ? scale.mid(bar.to) : scale.start(bar.from);
  const width = gate ? FLAG_WIDTH : scale.end(bar.to) - x;
  const title = clip(bar.title, 36);
  const textWidth = title.length * CHAR;
  // Beside the bar when there is room; inside a long bar that runs to the edge; before it as a last resort.
  const place = x + width + 6 + textWidth < WIDTH - PAD ? 'right' : width > textWidth + 12 ? 'inside' : 'left';
  const textX = place === 'right' ? x + width + 6 : place === 'inside' ? x + 6 : x - 6;
  const span = bar.startDate === bar.dueDate ? formatDay(bar.dueDate, today) : `${formatDay(bar.startDate, today)} to ${formatDay(bar.dueDate, today)}`;
  const standing = gate ? (bar.decision ? GATE_DECISION_LABELS[bar.decision] : 'not decided') : MILESTONE_STATUS_LABELS[bar.status];
  const label = `${project}: ${bar.kind} ${bar.title}, ${span}, ${standing.toLowerCase()}`;
  return (
    <g>
      {gate ? (
        <GateFlag x={x} y={y} decision={bar.decision} label={label} />
      ) : (
        <rect role="img" aria-label={label} x={x} y={y - BAR_HEIGHT / 2} width={Math.max(width, 3)} height={BAR_HEIGHT} rx={3} strokeWidth={1.5} className={BAR_FILL[bar.status]}>
          <title>{label}</title>
        </rect>
      )}
      <text
        aria-hidden="true"
        data-place={place}
        x={textX}
        y={y + 4}
        textAnchor={place === 'left' ? 'end' : 'start'}
        className={`text-xs ${place === 'inside' && bar.status !== 'planned' ? 'fill-paper dark:fill-ink' : 'fill-ink dark:fill-paper'}`}
      >
        {title}
      </text>
    </g>
  );
}

const TASK_BAR_HEIGHT = 9;

/** A task that has a start date: a thinner bar than a milestone's, red when late and grey when done. */
function TaskBar({ bar, project, scale, y, today }: { bar: TimelineTaskBar; project: string; scale: Scale; y: number; today: string }) {
  // A sliver is left free at each end, so two bars on neighbouring days do not read as one.
  const x = scale.start(bar.from) + 1;
  const state = !OPEN_STATUSES.includes(bar.status) ? 'done' : bar.dueDate < today ? 'overdue' : 'due';
  const span = bar.startDate === bar.dueDate ? formatDay(bar.dueDate, today) : `${formatDay(bar.startDate, today)} to ${formatDay(bar.dueDate, today)}`;
  const label = `${project}: task ${bar.title}, ${span}${{ due: '', overdue: ', late', done: ', done' }[state]}`;
  return (
    <rect role="img" aria-label={label} x={x} y={y - TASK_BAR_HEIGHT / 2} width={Math.max(scale.end(bar.to) - 1 - x, 3)} height={TASK_BAR_HEIGHT} rx={4} className={DOT_FILL[state]}>
      <title>{label}</title>
    </rect>
  );
}

function Dot({ group, project, scale, y, today }: { group: DotGroup; project: string; scale: Scale; y: number; today: string }) {
  const count = group.tasks.length;
  const state = group.state === 'overdue' ? ', late' : group.state === 'done' ? ', done' : '';
  const what = count === 1 ? `task ${group.tasks[0].title}, due` : `${count} tasks due`;
  const names = count === 1 ? '' : `: ${group.tasks.map((task) => task.title).join('; ')}`;
  const label = `${project}: ${what} ${formatDay(group.date, today)}${state}${names}`;
  return (
    <g>
      <circle role="img" aria-label={label} cx={scale.mid(group.date)} cy={y} r={count === 1 ? 5 : 8} className={DOT_FILL[group.state]}>
        <title>{label}</title>
      </circle>
      {count > 1 && (
        <text aria-hidden="true" x={scale.mid(group.date)} y={y + 3.5} textAnchor="middle" className={`pointer-events-none text-xs font-medium ${group.state === 'overdue' ? 'fill-white' : 'fill-paper dark:fill-ink'}`}>
          {count}
        </text>
      )}
    </g>
  );
}

function Row({ layout, scale, today }: { layout: RowLayout; scale: Scale; today: string }) {
  const { row } = layout;
  return (
    <g>
      <line x1={0} x2={WIDTH} y1={layout.y} y2={layout.y} className="stroke-line dark:stroke-edge" />
      <Link to={`/projects/${row.projectId}`}>
        <text x={PAD} y={layout.y + 22} className="fill-ink text-[13px] font-medium underline-offset-2 hover:underline dark:fill-paper">
          <title>{row.name}</title>
          {clip(row.name, 23)}
        </text>
      </Link>
      {row.bars.map((bar, lane) => <Bar key={bar.milestoneId} bar={bar} project={row.name} scale={scale} y={laneY(layout, lane)} today={today} />)}
      {layout.taskLanes.map((lane, index) => lane.map((bar) => <TaskBar key={bar.taskId} bar={bar} project={row.name} scale={scale} y={laneY(layout, layout.taskLane + index)} today={today} />))}
      {layout.dots.map((group) => <Dot key={group.date} group={group} project={row.name} scale={scale} y={laneY(layout, layout.dotLane)} today={today} />)}
    </g>
  );
}

/** A date axis across, a row per project: milestones as bars, started tasks as thinner bars, due tasks as dots, and a line for today. */
export function TimelineChart({ timeline, zoom }: { timeline: Timeline; zoom: Zoom }) {
  const { from, to, today } = timeline;
  const scale = dayScale(from, to);
  const { rows, height } = layoutRows(timeline.rows, today);
  const showToday = today >= from && today <= to;
  return (
    <div className="overflow-x-auto">
      <svg
        role="group"
        aria-label={`Timeline from ${formatDay(from, today)} to ${formatDay(to, today)}`}
        viewBox={`0 0 ${WIDTH} ${height}`}
        className="w-full min-w-[960px] font-sans"
      >
        {axisTicks(from, to, zoom).map((tick) => (
          <g key={tick.date} aria-hidden="true">
            <line x1={scale.start(tick.date)} x2={scale.start(tick.date)} y1={AXIS_HEIGHT - 8} y2={height - PAD} className="stroke-line dark:stroke-edge" />
            <text x={scale.start(tick.date) + 3} y={AXIS_HEIGHT - 12} className="fill-ink-muted text-xs">{tick.label}</text>
          </g>
        ))}
        {rows.map((layout) => <Row key={layout.row.projectId} layout={layout} scale={scale} today={today} />)}
        <line x1={0} x2={WIDTH} y1={height - PAD} y2={height - PAD} className="stroke-line dark:stroke-edge" />
        <line x1={LABEL_WIDTH} x2={LABEL_WIDTH} y1={AXIS_HEIGHT - 8} y2={height - PAD} className="stroke-line dark:stroke-edge" />
        {showToday && (
          <g>
            <line role="img" aria-label={`Today, ${formatDay(today)}`} x1={scale.mid(today)} x2={scale.mid(today)} y1={AXIS_HEIGHT - 8} y2={height - PAD} strokeWidth={1.5} className="stroke-red-600" />
            <text aria-hidden="true" x={scale.mid(today)} y={height - 1} textAnchor="middle" className="fill-red-700 text-xs dark:fill-red-400 font-medium">Today</text>
          </g>
        )}
      </svg>
    </div>
  );
}
