import type { KeyboardEvent, PointerEvent } from 'react';
import { LABEL_WIDTH, PAD, WIDTH, clip } from '../timeline/layout';
import { formatDay } from '../../shared/exec/dates';
import type { DragMode } from '../../shared/exec/gantt';
import { ROW, type TaskLine } from './ganttLayout';
import { rowLabel } from './words';

const BAR_HEIGHT = 14;
/** How wide the strip at each end of a bar is that changes one date, and the narrowest bar that has them. */
const HANDLE = 7;
const MIN_FOR_HANDLES = 24;
/** The word "overdue" stands clear of an arrow leaving the bar. */
const WORD_GAP = 13;

const FILL: Record<TaskLine['row']['state'], string> = {
  open: 'fill-brand dark:fill-[#8fb0f0]',
  overdue: 'fill-red-600 dark:fill-red-500',
  done: 'fill-ink-muted opacity-45',
};

type DragHandlers = {
  onPointerDown: (event: PointerEvent<SVGElement>) => void;
  onPointerMove: (event: PointerEvent<SVGElement>) => void;
  onPointerUp: (event: PointerEvent<SVGElement>) => void;
  onPointerCancel: () => void;
};

type Props = {
  line: TaskLine;
  today: string;
  selected: boolean;
  moving: boolean;
  onSelect: () => void;
  drag: (mode: DragMode) => DragHandlers;
};

/** One task: its name in the label column and its bar (a diamond when it has one date). The whole row is one button. */
export function GanttRowBar({ line, today, selected, moving, onSelect, drag }: Props) {
  const { row, span, box, y } = line;
  const label = rowLabel(row, span, today);
  const conflict = row.waitsOn.some((other) => other.conflict);
  const ring = selected ? 'stroke-ink dark:stroke-paper' : 'stroke-transparent';
  const onKeyDown = (event: KeyboardEvent<SVGGElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    onSelect();
  };
  const handles = box !== null && !span.single && box.width >= MIN_FOR_HANDLES;
  const middle = box ? box.x + box.width / 2 : 0;
  const half = BAR_HEIGHT / 2;
  // The mark for "starts before what it waits on" sits inside the start of a bar, and before a diamond or a sliver.
  const markX = box === null ? 0 : !span.single && box.width >= 18 ? box.x + 9 : Math.max(box.x - 9, LABEL_WIDTH + 7);
  const wordRight = box !== null && box.x + box.width + WORD_GAP + 40 < WIDTH - PAD;
  return (
    <g role="button" tabIndex={0} aria-label={label} aria-pressed={selected} data-task={row.task.id} onClick={onSelect} onKeyDown={onKeyDown} className="group cursor-pointer outline-none">
      <title>{label}</title>
      <rect x={0} y={y - ROW / 2} width={WIDTH} height={ROW} className={`group-hover:fill-brand-soft/60 group-focus-visible:fill-brand-soft dark:group-hover:fill-paper/10 dark:group-focus-visible:fill-paper/15 ${selected ? 'fill-brand-soft dark:fill-paper/15' : 'fill-transparent'}`} />
      <text x={PAD + 10} y={y + 4} className={`text-[12px] ${row.state === 'done' ? 'fill-ink-muted line-through' : 'fill-ink dark:fill-paper'}`}>
        {clip(row.task.title, 24)}
      </text>
      {box && !span.single && (
        <rect data-bar x={box.x} y={y - half} width={Math.max(box.width, 3)} height={BAR_HEIGHT} rx={3} strokeWidth={2} {...drag('move')} className={`cursor-grab ${FILL[row.state]} ${ring} ${moving ? 'opacity-70' : ''}`} />
      )}
      {box && span.single && (
        <path data-bar d={`M ${middle} ${y - half - 1} L ${middle + half + 1} ${y} L ${middle} ${y + half + 1} L ${middle - half - 1} ${y} Z`} strokeWidth={2} {...drag('move')} className={`cursor-grab ${FILL[row.state]} ${ring}`} />
      )}
      {box && handles && (
        <>
          <rect data-handle="start" x={box.x} y={y - half} width={HANDLE} height={BAR_HEIGHT} {...drag('start')} className="cursor-ew-resize fill-transparent" />
          <rect data-handle="due" x={box.x + box.width - HANDLE} y={y - half} width={HANDLE} height={BAR_HEIGHT} {...drag('due')} className="cursor-ew-resize fill-transparent" />
        </>
      )}
      {box && conflict && (
        <g aria-hidden="true" className="pointer-events-none">
          <circle cx={markX} cy={y} r={6} className="fill-amber-400 stroke-ink" strokeWidth={0.75} />
          <text x={markX} y={y + 3.5} textAnchor="middle" className="fill-ink text-[10px] font-bold">!</text>
        </g>
      )}
      {box && row.state === 'overdue' && (
        <text aria-hidden="true" x={wordRight ? box.x + box.width + WORD_GAP : box.x - WORD_GAP} y={y + 3.5} textAnchor={wordRight ? 'start' : 'end'} className="pointer-events-none fill-red-700 text-[10px] font-medium dark:fill-red-300">
          overdue
        </text>
      )}
      {span.outside === 'before' && (
        <text aria-hidden="true" x={LABEL_WIDTH + 6} y={y + 3.5} className="fill-ink-muted text-[10px]">‹ {formatDay(span.dueDate, today)}</text>
      )}
      {span.outside === 'after' && (
        <text aria-hidden="true" x={WIDTH - PAD - 6} y={y + 3.5} textAnchor="end" className="fill-ink-muted text-[10px]">{formatDay(span.startDate, today)} ›</text>
      )}
    </g>
  );
}
