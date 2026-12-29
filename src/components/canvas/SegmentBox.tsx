import { memo, useLayoutEffect, useRef, useState } from 'react';
import { NodeResizeControl, NodeResizer, NodeToolbar, Position, type NodeProps } from '@xyflow/react';
import { SEGMENT_TITLE_MAX } from '../../shared/exec/canvasSchemas';
import { Icon } from '../Icon';
import { SMALL_BUTTON } from '../ui';
import { useCanvasActions } from './CanvasActions';
import { SEGMENT_COLORS } from './useCanvasMap';
import type { SegmentNode } from './nodes';

const SMALLEST = { minWidth: 200, minHeight: 130 };
const COLOR_NAMES: Record<string, string> = { '#4573d2': 'Blue', '#f1bd6c': 'Yellow', '#5da283': 'Green', '#f06a6a': 'Red', '#8d84e8': 'Purple', '#4ecbc4': 'Teal' };

/** The title while it is being typed. What is typed is kept here, so a space or an empty moment is not tidied away mid-word. */
function TitleEditor({ id, title }: { id: string; title: string }) {
  const { setTitle, edit } = useCanvasActions();
  const [draft, setDraft] = useState(title);
  const field = useRef<HTMLInputElement>(null);
  // Without scrolling to it: the browser would push the whole canvas aside to show a title near its edge.
  useLayoutEffect(() => {
    field.current?.focus({ preventScroll: true });
    field.current?.select();
  }, []);
  return (
    <input
      ref={field}
      dir="auto"
      aria-label="Segment title"
      maxLength={SEGMENT_TITLE_MAX}
      value={draft}
      onChange={(event) => {
        setDraft(event.target.value);
        setTitle(id, event.target.value);
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter' || event.key === 'Escape') edit(null);
      }}
      onBlur={() => edit(null)}
      className="nodrag nopan w-full bg-transparent font-semibold outline-none"
    />
  );
}

/** A coloured area that thoughts are grouped in: held by its title bar, pulled bigger or smaller by its corners. */
export const SegmentBox = memo(function SegmentBox({ id, data, selected }: NodeProps<SegmentNode>) {
  const { editingId, edit, remove, setColor, overId } = useCanvasActions();
  const editing = editingId === id;
  return (
    <>
      <NodeToolbar isVisible={selected ? undefined : false} position={Position.Top} align="start" className="nodrag nopan flex items-center gap-1">
        <span role="group" aria-label="Colour" className="flex gap-1 rounded-md border border-line bg-paper-raised p-1 dark:border-ink-muted dark:bg-ink">
          {SEGMENT_COLORS.map((color) => (
            <button key={color} type="button" aria-label={COLOR_NAMES[color]} aria-pressed={data.color === color} onClick={() => setColor(id, color)} className="canvas-swatch" style={{ background: color }} />
          ))}
        </span>
        <button type="button" onClick={() => edit(id)} className={SMALL_BUTTON}><Icon name="pencil" className="h-3.5 w-3.5" />Rename</button>
        <button type="button" onClick={() => remove([id], [])} className={SMALL_BUTTON}><Icon name="trash" className="h-3.5 w-3.5" />Delete</button>
      </NodeToolbar>
      <div data-testid="segment" className={`canvas-segment h-full w-full rounded-2xl ${overId === id ? 'is-over' : ''}`} style={{ '--segment': data.color } as React.CSSProperties}>
        <div className="canvas-segment-bar px-4 py-2.5" onDoubleClick={() => edit(id)}>
          {editing ? <TitleEditor id={id} title={data.title} /> : <p dir="auto" className="truncate font-semibold">{data.title}</p>}
        </div>
      </div>
      {selected ? (
        <NodeResizer {...SMALLEST} color={data.color} handleClassName="canvas-corner" />
      ) : (
        <NodeResizeControl {...SMALLEST} position="bottom-right" className="canvas-grip">
          <svg aria-hidden="true" viewBox="0 0 12 12" className="h-3 w-3" fill="none" stroke={data.color} strokeWidth="1.8" strokeLinecap="round"><path d="M11 4L4 11 M11 8.5L8.5 11" /></svg>
        </NodeResizeControl>
      )}
    </>
  );
});
