import { MarkerType, type Edge, type Node } from '@xyflow/react';
import type { Canvas, CardState } from '../../shared/exec/canvasSchemas';
import { cardBox, type Box, type PlacedThought } from '../../shared/exec/canvas';

/** The canvas as React Flow draws it. Segments lie at the bottom, arrows over them, cards on top. */

/** What in a project something was made from, whether it still takes on those words, and where that stands now. All empty for a card Ali wrote. */
export type Origin = { source: string | null; follows: boolean; state: CardState | null };
export const NO_ORIGIN: Origin = { source: null, follows: false, state: null };

export type ThoughtNode = Node<{ content: string; segmentId: string | null } & Origin, 'thought'>;
export type SegmentNode = Node<{ title: string; color: string } & Pick<Origin, 'source' | 'follows'>, 'segment'>;
export type CanvasNode = ThoughtNode | SegmentNode;
export type LinkEdge = Edge<{ label: string | null }, 'link'>;

const LAYER = { segment: 0, link: 1, thought: 2 } as const;

export const segmentNode = (segment: { id: string; title: string; color: string; source: string | null; follows: boolean } & Box): SegmentNode => ({
  id: segment.id,
  type: 'segment',
  position: { x: segment.x, y: segment.y },
  width: segment.width,
  height: segment.height,
  zIndex: LAYER.segment,
  // Only its title bar is held, so a drag inside a segment still moves the canvas.
  dragHandle: '.canvas-segment-bar',
  ariaLabel: `Segment: ${segment.title}`,
  data: { title: segment.title, color: segment.color, source: segment.source, follows: segment.follows },
});

export const thoughtNode = (thought: { id: string; content: string; segmentId: string | null; x: number; y: number } & Origin): ThoughtNode => ({
  id: thought.id,
  type: 'thought',
  position: { x: thought.x, y: thought.y },
  zIndex: LAYER.thought,
  ariaLabel: `Thought: ${thought.content}${thought.state ? `. ${thought.state.label}` : ''}`,
  data: { content: thought.content, segmentId: thought.segmentId, source: thought.source, follows: thought.follows, state: thought.state },
});

export const linkEdge = (link: { id: string; sourceThoughtId: string; targetThoughtId: string; label: string | null }): LinkEdge => ({
  id: link.id,
  type: 'link',
  source: link.sourceThoughtId,
  target: link.targetThoughtId,
  zIndex: LAYER.link,
  markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18, color: '#8a8d91' },
  data: { label: link.label },
});

export const toFlow = (canvas: Canvas): { nodes: CanvasNode[]; edges: LinkEdge[] } => ({
  nodes: [...canvas.segments.map(segmentNode), ...canvas.thoughts.map(thoughtNode)],
  edges: canvas.connections.map(linkEdge),
});

export const isThought = (node: CanvasNode): node is ThoughtNode => node.type === 'thought';
export const isSegment = (node: CanvasNode): node is SegmentNode => node.type === 'segment';

export const segmentBox = (node: SegmentNode): Box & { id: string } => ({ id: node.id, ...node.position, width: node.width ?? 0, height: node.height ?? 0 });

export const placed = (node: ThoughtNode): PlacedThought => ({ id: node.id, ...node.position, segmentId: node.data.segmentId, height: node.measured?.height });

export const nodeBox = (node: CanvasNode): Box => (isSegment(node) ? segmentBox(node) : cardBox(placed(node)));
