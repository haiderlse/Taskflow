import { memo } from 'react';
import { BaseEdge, EdgeLabelRenderer, Position, getBezierPath, useInternalNode, type EdgeProps } from '@xyflow/react';
import { LABEL_MAX } from '../../shared/exec/canvasSchemas';
import { linkEnds, type Side } from '../../shared/exec/canvas';
import { Icon } from '../Icon';
import { SMALL_BUTTON } from '../ui';
import { useCanvasActions } from './CanvasActions';
import { nodeBox, type LinkEdge, type ThoughtNode } from './nodes';

const FACING: Record<Side, Position> = { left: Position.Left, right: Position.Right, top: Position.Top, bottom: Position.Bottom };

/** An arrow between two thoughts. It meets each card on the side that faces the other, wherever they are dragged. Click it to label or unlink it. */
export const LinkArrow = memo(function LinkArrow({ id, source, target, markerEnd, selected, data }: EdgeProps<LinkEdge>) {
  const { setLabel, remove } = useCanvasActions();
  const from = useInternalNode<ThoughtNode>(source);
  const to = useInternalNode<ThoughtNode>(target);
  if (!from || !to) return null;
  const ends = linkEnds(nodeBox(from), nodeBox(to));
  const [path, x, y] = getBezierPath({ sourceX: ends.from.x, sourceY: ends.from.y, sourcePosition: FACING[ends.from.side], targetX: ends.to.x, targetY: ends.to.y, targetPosition: FACING[ends.to.side] });
  const label = data?.label ?? '';
  return (
    <>
      <BaseEdge path={path} markerEnd={markerEnd} interactionWidth={28} />
      <EdgeLabelRenderer>
        <div className={`nodrag nopan absolute z-[3] ${selected ? 'pointer-events-auto' : 'pointer-events-none'}`} style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}>
          {selected ? (
            <span className="flex items-center gap-1">
              <input
                dir="auto"
                aria-label="Link label"
                placeholder="Add a label"
                maxLength={LABEL_MAX}
                value={label}
                onChange={(event) => setLabel(id, event.target.value)}
                onKeyDown={(event) => event.stopPropagation()}
                className="w-32 rounded-md border border-line bg-paper-raised px-2 py-1 text-xs outline-none focus:border-brand dark:border-ink-muted dark:bg-ink"
              />
              <button type="button" onClick={() => remove([], [id])} className={SMALL_BUTTON}><Icon name="trash" className="h-3.5 w-3.5" />Unlink</button>
            </span>
          ) : (
            label && <span dir="auto" className="block max-w-40 truncate rounded-md bg-paper-raised px-1.5 py-0.5 text-xs text-ink-muted dark:bg-ink">{label}</span>
          )}
        </div>
      </EdgeLabelRenderer>
    </>
  );
});
