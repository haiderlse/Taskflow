import { memo, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { Handle, NodeToolbar, Position, useConnection, useNodesData, type NodeProps } from '@xyflow/react';
import { THOUGHT_MAX, type CardState } from '../../shared/exec/canvasSchemas';
import { CARD_WIDTH } from '../../shared/exec/canvas';
import { Icon } from '../Icon';
import { opensCanvas } from '../../shared/exec/projectMap';
import { LINK, SMALL_BUTTON } from '../ui';
import { useCanvasActions } from './CanvasActions';
import type { SegmentNode, ThoughtNode } from './nodes';

const TONES: Record<CardState['tone'], string> = {
  plain: 'text-ink-muted dark:text-[#b3b5b9]',
  late: 'font-medium text-red-700 dark:text-red-300',
  waiting: 'font-medium text-amber-800 dark:text-amber-200',
  good: 'font-medium text-green-800 dark:text-green-300',
  done: 'font-medium text-green-800 dark:text-green-300',
  gone: 'text-ink-muted italic dark:text-[#b3b5b9]',
};

const SIDES = [Position.Top, Position.Right, Position.Bottom, Position.Left];

/** The text of a card while it is being typed: grows with its words, and saves as it goes. */
function ThoughtEditor({ id, content }: { id: string; content: string }) {
  const { setText, edit } = useCanvasActions();
  const field = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    field.current?.focus({ preventScroll: true });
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
        {data.state?.to && !opensCanvas(data.state) && <Link to={data.state.to} className={SMALL_BUTTON}><Icon name="tasks" className="h-3.5 w-3.5" />Open task</Link>}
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
          <p dir="auto" className={`whitespace-pre-wrap text-sm leading-snug [overflow-wrap:anywhere] ${data.state?.tone === 'done' ? 'line-through decoration-ink-muted/60' : ''}`}>
            {data.content.trim() ? data.content : <span className="text-ink-muted">Empty thought</span>}
          </p>
        )}
        {data.state && <p className={`mt-1.5 text-xs leading-4 ${TONES[data.state.tone]}`}>{data.state.label}</p>}
        {data.state?.to && opensCanvas(data.state) && <Link to={data.state.to} className={`nodrag nopan mt-1 inline-block text-sm ${LINK}`}>Open its canvas</Link>}
      </div>
      <Handle type="target" id="card" position={Position.Top} isConnectableStart={false} className={`canvas-target ${linking ? 'is-open' : ''}`} />
      {SIDES.map((side) => <Handle key={side} type="source" id={side} position={side} title="Drag to another thought to link them" className="canvas-dot" />)}
    </>
  );
});
