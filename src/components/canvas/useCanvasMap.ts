import { useCallback, useMemo, useRef, useState } from 'react';
import type { EdgeChangeset, NodeChangeset } from '@xyflow/react';
import type { CanvasQueue } from '../../api/canvas';
import type { Canvas } from '../../shared/exec/canvasSchemas';
import { CARD_HEIGHT, CARD_WIDTH, aroundCards, freeSpot, resettle, segmentAt, type Point } from '../../shared/exec/canvas';
import { newId } from '../../lib/newId';
import { NO_ORIGIN, isSegment, isThought, linkEdge, nodeBox, placed, segmentBox, segmentNode, thoughtNode, toFlow, type CanvasNode, type LinkEdge, type SegmentNode, type ThoughtNode } from './nodes';

/** The colours a segment can wear: the tiles the rest of the app uses. */
export const SEGMENT_COLORS = ['#4573d2', '#f1bd6c', '#5da283', '#f06a6a', '#8d84e8', '#4ecbc4'];
const NEW_SEGMENT = { width: 360, height: 280 };

type Flow = { nodes: CanvasNode[]; edges: LinkEdge[] };

const withSegment = (node: ThoughtNode, segmentId: string | null): ThoughtNode => ({ ...node, data: { ...node.data, segmentId } });
const thoughtBody = (node: ThoughtNode) => ({ content: node.data.content, x: node.position.x, y: node.position.y, segmentId: node.data.segmentId, ...(node.data.source ? { source: node.data.source, follows: node.data.follows } : {}) });
const segmentBody = (node: SegmentNode) => ({ title: node.data.title, color: node.data.color, x: node.position.x, y: node.position.y, width: node.width ?? 0, height: node.height ?? 0, ...(node.data.source ? { source: node.data.source, follows: node.data.follows } : {}) });
const linkBody = (edge: LinkEdge) => ({ sourceThoughtId: edge.source, targetThoughtId: edge.target, label: edge.data?.label ?? null });

/** Cards whose segment changes, applied to the nodes and saved. */
function settle(nodes: CanvasNode[], changes: { id: string; segmentId: string | null }[], queue: CanvasQueue): CanvasNode[] {
  if (changes.length === 0) return nodes;
  const next = new Map(changes.map((change) => [change.id, change.segmentId]));
  next.forEach((segmentId, id) => queue.patch('thoughts', id, { segmentId }));
  return nodes.map((node) => (isThought(node) && next.has(node.id) ? withSegment(node, next.get(node.id) ?? null) : node));
}

/**
 * The map on the screen and everything that can be done to it. Each change is
 * made here at once and handed to the save queue; nothing waits for the server.
 * `canvasId` says whose canvas it is; null for the one that belongs to nothing.
 */
export function useCanvasMap(queue: CanvasQueue, canvasId: string | null = null) {
  const [flow, setFlow] = useState<Flow>({ nodes: [], edges: [] });
  const [overId, setOverId] = useState<string | null>(null);
  // The latest map, for handlers that run more than once between two renders.
  const latest = useRef(flow);

  const commit = useCallback((change: Partial<Flow>) => {
    latest.current = { ...latest.current, ...change };
    setFlow(latest.current);
  }, []);

  const load = useCallback(
    (canvas: Canvas) => {
      const known = new Map<string, CanvasNode>(latest.current.nodes.map((node) => [node.id, node]));
      const { nodes, edges } = toFlow(canvas);
      commit({
        edges,
        nodes: nodes.map((node) => {
          const before = known.get(node.id);
          return before ? ({ ...node, measured: before.measured, selected: before.selected } as CanvasNode) : node;
        }),
      });
    },
    [commit]
  );

  const onNodesChange = useCallback(
    (changes: NodeChangeset<CanvasNode>) => {
      const before = new Map(latest.current.nodes.map((node) => [node.id, node]));
      let nodes = changes.applyTo(latest.current.nodes);
      const moves = changes.getByType('position');
      const sizes = changes.getByType('dimensions');
      if (moves.length === 0 && !sizes.some((change) => change.resizing !== undefined)) return commit({ nodes });

      // A segment that is dragged, not resized, takes its own cards with it, except those being dragged themselves.
      const held = new Set(moves.map((change) => change.id));
      const resized = new Set(sizes.map((change) => change.id));
      const shifts = new Map<string, Point>();
      nodes.filter(isSegment).forEach((node) => {
        const was = before.get(node.id);
        if (was && held.has(node.id) && !resized.has(node.id)) shifts.set(node.id, { x: node.position.x - was.position.x, y: node.position.y - was.position.y });
      });
      nodes = nodes.map((node) => {
        const shift = isThought(node) && !held.has(node.id) ? shifts.get(node.data.segmentId ?? '') : undefined;
        return shift ? { ...node, position: { x: node.position.x + shift.x, y: node.position.y + shift.y } } : node;
      });

      nodes.forEach((node) => {
        const was = before.get(node.id);
        if (!was) return;
        const moved = was.position.x !== node.position.x || was.position.y !== node.position.y;
        const grew = isSegment(node) && (was.width !== node.width || was.height !== node.height);
        if (moved || grew) queue.patch(isSegment(node) ? 'segments' : 'thoughts', node.id, { ...node.position, ...(grew ? { width: node.width, height: node.height } : {}) });
      });

      // Which segment a card belongs to is decided when something is let go, not on the way.
      const dropped = moves.filter((change) => change.dragging === false).map((change) => change.id);
      const released = sizes.filter((change) => change.resizing === false).map((change) => change.id);
      const boxes = nodes.filter(isSegment).map(segmentBox);
      const cards = nodes.filter(isThought).map(placed);
      const settled = cards
        .filter((card) => dropped.includes(card.id))
        .map((card) => ({ id: card.id, segmentId: segmentAt(card, boxes)?.id ?? null, was: card.segmentId }))
        .filter((card) => card.segmentId !== card.was);
      nodes = settle(nodes, settled, queue);
      for (const id of [...dropped, ...released].filter((other) => boxes.some((box) => box.id === other))) {
        nodes = settle(nodes, resettle(id, nodes.filter(isThought).map(placed), boxes), queue);
      }

      const carried = moves.filter((change) => change.dragging).map((change) => cards.find((card) => card.id === change.id));
      const over = carried.length > 0 && carried[0] ? segmentAt(carried[0], boxes) : null;
      setOverId(over?.id ?? null);
      commit({ nodes });
    },
    [commit, queue]
  );

  const onEdgesChange = useCallback((changes: EdgeChangeset<LinkEdge>) => commit({ edges: changes.applyTo(latest.current.edges) }), [commit]);

  const actions = useMemo(() => {
    const createSegment = (node: SegmentNode) => queue.create('segments', node.id, { ...segmentBody(node), ...(canvasId ? { canvasId } : {}) });
    const createThought = (node: ThoughtNode) => queue.create('thoughts', node.id, { ...thoughtBody(node), ...(canvasId ? { canvasId } : {}) });
    const selectOnly = (nodes: CanvasNode[], id: string) => nodes.map((node) => (node.selected === (node.id === id) ? node : ({ ...node, selected: node.id === id } as CanvasNode)));

    /** As near the point as it goes without covering another card. Answers its id. */
    const addThought = (content: string, point: Point): string => {
      const { nodes } = latest.current;
      const spot = freeSpot(point, { width: CARD_WIDTH, height: CARD_HEIGHT }, nodes.filter(isThought).map(nodeBox));
      const segmentId = segmentAt(spot, nodes.filter(isSegment).map(segmentBox))?.id ?? null;
      const node = thoughtNode({ id: newId(), content, segmentId, ...spot, ...NO_ORIGIN });
      createThought(node);
      commit({ nodes: [...nodes, node] });
      return node.id;
    };

    /** As near the point as it goes without covering another segment, with its title clear of the cards there; loose cards it lands on are its own from then on. */
    const addSegment = (point: Point): string => {
      const { nodes } = latest.current;
      const segments = nodes.filter(isSegment);
      const used = segments.map((segment) => segment.data.color);
      const color = SEGMENT_COLORS.find((option) => !used.includes(option)) ?? SEGMENT_COLORS[segments.length % SEGMENT_COLORS.length];
      const taken = segments.map(nodeBox);
      const spot = { ...freeSpot(point, NEW_SEGMENT, taken), ...NEW_SEGMENT };
      const node = segmentNode({ id: newId(), title: 'New segment', color, source: null, follows: false, ...aroundCards(spot, nodes.filter(isThought).map(nodeBox), taken) });
      createSegment(node);
      const cards = nodes.filter(isThought).map(placed);
      const withNew = selectOnly([...segments, node, ...nodes.filter(isThought)], node.id);
      commit({ nodes: settle(withNew, resettle(node.id, cards, [...segments, node].map(segmentBox)), queue) });
      return node.id;
    };

    const canLink = (source: string, target: string): boolean => {
      const { nodes, edges } = latest.current;
      const thoughts = nodes.filter((node) => isThought(node) && (node.id === source || node.id === target));
      return thoughts.length === 2 && !edges.some((edge) => edge.source === source && edge.target === target);
    };

    const link = (source: string, target: string): void => {
      if (!canLink(source, target)) return;
      const edge = linkEdge({ id: newId(), sourceThoughtId: source, targetThoughtId: target, label: null });
      queue.create('connections', edge.id, linkBody(edge));
      commit({ edges: [...latest.current.edges, edge] });
    };

    const setText = (id: string, content: string): void => {
      queue.patch('thoughts', id, { content });
      commit({ nodes: latest.current.nodes.map((node) => (node.id === id && isThought(node) ? { ...node, ariaLabel: `Thought: ${content}`, data: { ...node.data, content, follows: false } } : node)) });
    };

    const changeSegment = (id: string, data: Partial<SegmentNode['data']>): void => {
      queue.patch('segments', id, data);
      commit({ nodes: latest.current.nodes.map((node) => (node.id === id && isSegment(node) ? { ...node, ariaLabel: `Segment: ${data.title ?? node.data.title}`, data: { ...node.data, ...data, follows: false } } : node)) });
    };
    const setTitle = (id: string, title: string): void => {
      if (title.trim()) changeSegment(id, { title: title.trim() });
    };
    const setColor = (id: string, color: string): void => changeSegment(id, { color });

    const setLabel = (id: string, label: string): void => {
      queue.patch('connections', id, { label: label.trim() || null });
      commit({ edges: latest.current.edges.map((edge) => (edge.id === id ? { ...edge, data: { label: label || null } } : edge)) });
    };

    /** Takes things off the canvas and answers how to put them back. A card goes with its links; a segment leaves its cards. */
    const remove = (nodeIds: readonly string[], edgeIds: readonly string[]): (() => void) => {
      const { nodes, edges } = latest.current;
      const gone = nodes.filter((node) => nodeIds.includes(node.id));
      const goneThoughts = gone.filter(isThought);
      const goneSegments = gone.filter(isSegment);
      const isGone = (id: string) => gone.some((node) => node.id === id);
      const goneEdges = edges.filter((edge) => edgeIds.includes(edge.id) || isGone(edge.source) || isGone(edge.target));
      const leftBehind = nodes.filter(isThought).filter((node) => !isGone(node.id) && node.data.segmentId !== null && isGone(node.data.segmentId));

      goneEdges.forEach((edge) => (isGone(edge.source) || isGone(edge.target) ? queue.forget('connections', edge.id) : queue.remove('connections', edge.id)));
      goneThoughts.forEach((node) => queue.remove('thoughts', node.id));
      const loosened = settle(nodes, leftBehind.map((node) => ({ id: node.id, segmentId: null })), queue);
      goneSegments.forEach((node) => queue.remove('segments', node.id));
      commit({ nodes: loosened.filter((node) => !isGone(node.id)), edges: edges.filter((edge) => !goneEdges.includes(edge)) });

      return () => {
        const now = latest.current;
        const segments = [...now.nodes.filter(isSegment), ...goneSegments];
        const there = (id: string | null) => segments.some((segment) => segment.id === id);
        const back = goneThoughts.map((node) => (there(node.data.segmentId) ? node : withSegment(node, null)));
        const thoughts = [...now.nodes.filter(isThought), ...back];
        const links = goneEdges.filter((edge) => [edge.source, edge.target].every((id) => thoughts.some((node) => node.id === id)));
        goneSegments.forEach(createSegment);
        back.forEach(createThought);
        links.forEach((edge) => queue.create('connections', edge.id, linkBody(edge)));
        const rejoin = leftBehind.filter((node) => thoughts.some((other) => other.id === node.id && other.data.segmentId === null)).map((node) => ({ id: node.id, segmentId: node.data.segmentId }));
        commit({ nodes: settle([...segments, ...thoughts], rejoin, queue), edges: [...now.edges, ...links] });
      };
    };

    return { addThought, addSegment, canLink, link, setText, setTitle, setColor, setLabel, remove };
  }, [commit, queue, canvasId]);

  return { ...flow, overId, load, onNodesChange, onEdgesChange, ...actions };
}

export type CanvasMap = ReturnType<typeof useCanvasMap>;
