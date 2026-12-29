import { memo, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { Handle, NodeToolbar, Position, useConnection, useNodesData, type NodeProps } from '@xyflow/react';
import { THOUGHT_MAX } from '../../shared/exec/canvasSchemas';
import { CARD_WIDTH } from '../../shared/exec/canvas';
import { Icon } from '../Icon';
import { SMALL_BUTTON } from '../ui';
import { useCanvasActions } from './CanvasActions';
import type { SegmentNode, ThoughtNode } from './nodes';

const SIDES = [Position.Top, Position.Right, Position.Bottom, Position.Left];

/** The text of a card while it is being typed: grows with its words, and saves as it goes. */
function ThoughtEditor({ id, content }: { id: string; content: string }) {
  const { setText, edit } = useCanvasActions();
  const field = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    field.current?.focus();
    field.current?.setSelectionRange(content.length, content.length);
    // Only when it opens: later the caret is the writer's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useLayoutEffect(() => {
    if (!field.current) return;
    field.current.style.height = 'auto';
    field.current.style.height = `${field.current.scrollHeight}px`;
  }, [content]);

  const onKeyDown = (event: KeyboardEvent) => {
    // The canvas must not take these keys for its own: Delete removes a letter here, not the card.
    event.stopPropagation();
    if (event.key === 'Escape' || (event.key === 'Enter' && (event.metaKey || event.ctrlKey))) edit(null);
  };

  return (
    <textarea
      ref={field}
      dir="auto"
      rows={1}
      aria-label="Thought"
      maxLength={THOUGHT_MAX}
      value={content}
      onChange={(event) => setText(id, event.target.value)}
      onKeyDown={onKeyDown}
      onBlur={() => edit(null)}
      className="nodrag nopan nowheel block w-full resize-none overflow-hidden bg-transparent text-sm leading-snug outline-none"
    />
  );
}

/** A thought: drag it anywhere, double-click to write in it, pull a dot to another card to link them. */
export const ThoughtCard = memo(function ThoughtCard({ id, data, selected }: NodeProps<ThoughtNode>) {
  const { editingId, edit, remove } = useCanvasActions();
  const segment = useNodesData<SegmentNode>(data.segmentId ?? '');
  // While an arrow is being pulled from another card, all of this one is a place to drop it.
  const linking = useConnection((connection) => connection.inProgress && connection.fromNode.id !== id);
  const editing = editingId === id;

  return (
    <>
      <NodeToolbar isVisible={selected && !editing ? undefined : false} position={Position.Top} className="nodrag nopan flex gap-1">
        <button type="button" onClick={() => edit(id)} className={SMALL_BUTTON}><Icon name="pencil" className="h-3.5 w-3.5" />Edit</button>
        <button type="button" onClick={() => remove([id], [])} className={SMALL_BUTTON}><Icon name="trash" className="h-3.5 w-3.5" />Delete</button>
      </NodeToolbar>
      <div
        data-testid="thought"
        data-segment={data.segmentId ?? ''}
        onDoubleClick={() => edit(id)}
        className="canvas-card rounded-xl px-3.5 py-3"
        style={{ width: CARD_WIDTH, ...(segment ? { '--segment': segment.data.color } : {}) } as React.CSSProperties}
      >
        {editing ? (
          <ThoughtEditor id={id} content={data.content} />
        ) : (
          <p dir="auto" className="whitespace-pre-wrap text-sm leading-snug [overflow-wrap:anywhere]">
            {data.content.trim() ? data.content : <span className="text-ink-muted">Empty thought</span>}
          </p>
        )}
      </div>
      <Handle type="target" id="card" position={Position.Top} isConnectableStart={false} className={`canvas-target ${linking ? 'is-open' : ''}`} />
      {SIDES.map((side) => <Handle key={side} type="source" id={side} position={side} title="Drag to another thought to link them" className="canvas-dot" />)}
    </>
  );
});
