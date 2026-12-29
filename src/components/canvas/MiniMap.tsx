import { CARD_WIDTH } from '../../shared/exec/canvas';
import type { CanvasGlance } from '../../shared/exec/canvasSchemas';

const MARGIN = 40;

/** A canvas drawn small: its segments in their colours and its cards as plain blocks. */
export function MiniMap({ segments, thoughts }: Pick<CanvasGlance, 'segments' | 'thoughts'>) {
  const boxes = [...segments, ...thoughts.map((thought) => ({ ...thought, width: CARD_WIDTH }))];
  if (boxes.length === 0) return <span className="flex h-40 items-center justify-center bg-paper text-sm text-ink-muted dark:bg-ink-muted/10">Nothing on it yet</span>;
  const left = Math.min(...boxes.map((box) => box.x)) - MARGIN;
  const top = Math.min(...boxes.map((box) => box.y)) - MARGIN;
  const right = Math.max(...boxes.map((box) => box.x + box.width)) + MARGIN;
  const bottom = Math.max(...boxes.map((box) => box.y + box.height)) + MARGIN;
  const colorOf = new Map(segments.map((segment) => [segment.id, segment.color]));
  return (
    <svg aria-hidden="true" viewBox={`${left} ${top} ${right - left} ${bottom - top}`} preserveAspectRatio="xMidYMid meet" className="h-40 w-full bg-paper p-2 dark:bg-ink-muted/10">
      {segments.map((segment) => (
        <rect key={segment.id} x={segment.x} y={segment.y} width={segment.width} height={segment.height} rx={20} fill={segment.color} fillOpacity={0.16} stroke={segment.color} strokeOpacity={0.6} strokeWidth={5} />
      ))}
      {thoughts.map((thought) => (
        <rect key={thought.id} x={thought.x} y={thought.y} width={CARD_WIDTH} height={thought.height} rx={12} fill={colorOf.get(thought.segmentId ?? '') ?? '#8a8d91'} fillOpacity={0.55} />
      ))}
    </svg>
  );
}
