import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { NodeChangeset, type NodeChange } from '@xyflow/react';
import { useCanvasMap } from './useCanvasMap';
import { isSegment, isThought, type CanvasNode } from './nodes';
import type { Canvas } from '../../shared/exec/canvasSchemas';
import type { CanvasQueue } from '../../api/canvas';

const AT = '2026-12-29T05:00:00.000Z';
const IDEAS = 'ideas';
const LATER = 'later';
const canvas: Canvas = {
  segments: [
    { id: IDEAS, canvasId: null, source: null, follows: false, title: 'Ideas', color: '#4573d2', x: 0, y: 0, width: 400, height: 300, createdAt: AT },
    { id: LATER, canvasId: null, source: null, follows: false, title: 'Later', color: '#5da283', x: 1000, y: 0, width: 400, height: 300, createdAt: AT },
  ],
  thoughts: [
    { id: 'in', canvasId: null, source: null, follows: false, state: null, segmentId: IDEAS, content: 'Inside', x: 20, y: 50, createdAt: AT, updatedAt: AT },
    { id: 'in2', canvasId: null, source: null, follows: false, state: null, segmentId: IDEAS, content: 'Inside too', x: 20, y: 180, createdAt: AT, updatedAt: AT },
    { id: 'loose', canvasId: null, source: null, follows: false, state: null, segmentId: null, content: 'Loose', x: 0, y: 600, createdAt: AT, updatedAt: AT },
  ],
  connections: [
    { id: 'l1', sourceThoughtId: 'in', targetThoughtId: 'in2', label: null },
    { id: 'l2', sourceThoughtId: 'in2', targetThoughtId: 'loose', label: 'so' },
  ],
};

/** The hook over a queue that only writes down what it is asked to save. */
function setup() {
  const saves: unknown[][] = [];
  const queue = {
    create: (...args: unknown[]) => saves.push(['create', ...args]),
    patch: (...args: unknown[]) => saves.push(['patch', ...args]),
    remove: (...args: unknown[]) => saves.push(['remove', ...args]),
    forget: (...args: unknown[]) => saves.push(['forget', ...args]),
  } as unknown as CanvasQueue;
  const view = renderHook(() => useCanvasMap(queue));
  act(() => view.result.current.load(canvas));
  const map = () => view.result.current;
  const change = (...changes: NodeChange<CanvasNode>[]) => act(() => map().onNodesChange(new NodeChangeset<CanvasNode>(changes)));
  const node = (id: string) => map().nodes.find((other) => other.id === id);
  const segmentOf = (id: string) => {
    const found = node(id);
    return found && isThought(found) ? found.data.segmentId : undefined;
  };
  /** The last value saved for each field of an item. */
  const saved = (id: string) => Object.assign({}, ...saves.filter(([type, , other]) => type === 'patch' && other === id).map(([, , , body]) => body)) as Record<string, unknown>;
  return { map, change, node, segmentOf, saves, saved };
}

const drag = (id: string, x: number, y: number, dragging: boolean): NodeChange<CanvasNode> => ({ id, type: 'position', position: { x, y }, dragging });

describe('dragging a card', () => {
  it('saves where it is, and joins the segment only when it is dropped there', () => {
    const { change, segmentOf, saved, map } = setup();
    change(drag('loose', 1050, 60, true));
    expect(saved('loose')).toEqual({ x: 1050, y: 60 });
    expect(segmentOf('loose')).toBeNull();
    expect(map().overId).toBe(LATER);
    change(drag('loose', 1050, 60, false));
    expect(segmentOf('loose')).toBe(LATER);
    expect(saved('loose')).toEqual({ x: 1050, y: 60, segmentId: LATER });
    expect(map().overId).toBeNull();
  });

  it('leaves its segment when dropped outside every one', () => {
    const { change, segmentOf, saved } = setup();
    change(drag('in', 600, 600, false));
    expect(segmentOf('in')).toBeNull();
    expect(saved('in')).toEqual({ x: 600, y: 600, segmentId: null });
  });

  it('does not touch the segment when it is dropped back inside the same one', () => {
    const { change, saved } = setup();
    change(drag('in', 40, 60, false));
    expect(saved('in')).toEqual({ x: 40, y: 60 });
  });

  it('saves nothing when a card is only measured or selected', () => {
    const { change, saves } = setup();
    change({ id: 'in', type: 'dimensions', dimensions: { width: 240, height: 90 } }, { id: 'in', type: 'select', selected: true });
    expect(saves).toEqual([]);
  });
});

describe('moving and resizing a segment', () => {
  it('carries its cards along and saves them all, leaving other cards where they are', () => {
    const { change, node, saved, segmentOf } = setup();
    change(drag(IDEAS, 100, 40, true));
    change(drag(IDEAS, 150, 50, false));
    expect(node('in')?.position).toEqual({ x: 170, y: 100 });
    expect(node('in2')?.position).toEqual({ x: 170, y: 230 });
    expect(node('loose')?.position).toEqual({ x: 0, y: 600 });
    expect(saved(IDEAS)).toEqual({ x: 150, y: 50 });
    expect(saved('in')).toEqual({ x: 170, y: 100 });
    expect(segmentOf('in')).toBe(IDEAS);
    expect(saved('loose')).toEqual({});
  });

  it('does not move a card twice when both it and its segment are being dragged', () => {
    const { change, node } = setup();
    change(drag(IDEAS, 100, 0, false), drag('in', 120, 50, false));
    expect(node('in')?.position).toEqual({ x: 120, y: 50 });
    expect(node('in2')?.position).toEqual({ x: 120, y: 180 });
  });

  it('takes in the loose cards it is dropped over', () => {
    const { change, segmentOf } = setup();
    change(drag(LATER, -20, 550, false));
    expect(segmentOf('loose')).toBe(LATER);
  });

  it('keeps its cards still when a corner is pulled, then lets go of the ones left outside', () => {
    const { change, node, saved, segmentOf } = setup();
    // The top left corner pulled down: position and size change together.
    change({ id: IDEAS, type: 'position', position: { x: 0, y: 150 } }, { id: IDEAS, type: 'dimensions', dimensions: { width: 400, height: 150 }, setAttributes: true, resizing: true });
    expect(node('in')?.position).toEqual({ x: 20, y: 50 });
    expect(segmentOf('in')).toBe(IDEAS);
    change({ id: IDEAS, type: 'dimensions', dimensions: { width: 400, height: 150 }, resizing: false });
    expect(saved(IDEAS)).toEqual({ x: 0, y: 150, width: 400, height: 150 });
    expect([segmentOf('in'), segmentOf('in2')]).toEqual([null, IDEAS]);
    expect(saved('in')).toEqual({ segmentId: null });
  });
});

describe('adding', () => {

  it('puts a quick thought in the middle of the view, in the segment that is there', () => {
    const { map, saves, node } = setup();
    let id = '';
    act(() => void (id = map().addThought('New', { x: 1200, y: 150 })));
    expect(saves).toEqual([['create', 'thoughts', id, { content: 'New', x: 1080, y: 112, segmentId: LATER }]]);
    expect(node(id)?.position).toEqual({ x: 1080, y: 112 });
  });

  it('puts the next one beside it rather than on top', () => {
    const { map, node } = setup();
    const ids: string[] = [];
    act(() => void ids.push(map().addThought('One', { x: 5000, y: 0 })));
    act(() => void ids.push(map().addThought('Two', { x: 5000, y: 0 })));
    expect(node(ids[0])?.position).not.toEqual(node(ids[1])?.position);
  });

  it('adds a segment clear of the others, in a colour not in use, around the loose cards there', () => {
    const { map, saves, node, segmentOf } = setup();
    let id = '';
    act(() => void (id = map().addSegment({ x: 120, y: 638 })));
    const segment = node(id);
    expect(segment && isSegment(segment) && segment.data).toMatchObject({ title: 'New segment' });
    expect(canvas.segments.map((other) => other.color)).not.toContain(segment && isSegment(segment) && segment.data.color);
    expect(segmentOf('loose')).toBe(id);
    expect(saves[0].slice(0, 3)).toEqual(['create', 'segments', id]);
    expect(saves.at(-1)).toEqual(['patch', 'thoughts', 'loose', { segmentId: id }]);
  });

  it('keeps the title of a new segment clear of the loose cards there, and leaves every card and segment where it was', () => {
    const { map, node, segmentOf, saves } = setup();
    const before = map().nodes.map((other) => [other.id, other.position, other.width, other.height]);
    let id = '';
    // The loose card at (0, 600) would lie right across the title.
    act(() => void (id = map().addSegment({ x: 120, y: 750 })));
    const segment = node(id);
    expect(segment?.position.y).toBeLessThanOrEqual(600 - 46);
    expect((segment?.position.y ?? 0) + (segment?.height ?? 0)).toBe(750 + 140);
    expect(segmentOf('loose')).toBe(id);
    expect(saves[0][3]).toMatchObject({ y: segment?.position.y, height: segment?.height });
    expect(map().nodes.filter((other) => other.id !== id).map((other) => [other.id, other.position, other.width, other.height])).toEqual(before);
  });

  it('links two cards once, and never a card to itself or to a segment', () => {
    const { map, saves } = setup();
    expect(map().canLink('loose', 'in')).toBe(true);
    for (const [source, target] of [['in', 'in2'], ['in', 'in'], ['in', IDEAS], [IDEAS, 'in']]) {
      expect([source, target, map().canLink(source, target)]).toEqual([source, target, false]);
      act(() => map().link(source, target));
    }
    expect(saves).toEqual([]);
    act(() => map().link('loose', 'in'));
    expect(saves).toEqual([['create', 'connections', expect.any(String), { sourceThoughtId: 'loose', targetThoughtId: 'in', label: null }]]);
    expect(map().edges).toHaveLength(3);
  });
});

describe('editing in place', () => {
  it('saves the text of a card, the title and colour of a segment and the label of a link', () => {
    const { map, saves } = setup();
    act(() => map().setText('in', 'Inside, reworded'));
    act(() => map().setTitle(IDEAS, 'Best ideas'));
    act(() => map().setColor(IDEAS, '#f06a6a'));
    act(() => map().setLabel('l1', 'because'));
    expect(saves).toEqual([
      ['patch', 'thoughts', 'in', { content: 'Inside, reworded' }],
      ['patch', 'segments', IDEAS, { title: 'Best ideas' }],
      ['patch', 'segments', IDEAS, { color: '#f06a6a' }],
      ['patch', 'connections', 'l1', { label: 'because' }],
    ]);
  });

  it('never saves a blank title: the last one stays until something is typed', () => {
    const { map, saves } = setup();
    act(() => map().setTitle(IDEAS, '  '));
    expect(saves).toEqual([]);
  });
});

describe('deleting', () => {
  it('takes a card away with its links, and undo puts all of it back', () => {
    const { map, saves, node } = setup();
    let undo = () => {};
    act(() => void (undo = map().remove(['in2'], [])));
    expect(node('in2')).toBeUndefined();
    expect(map().edges).toEqual([]);
    // The server drops the links with the card.
    expect(saves).toEqual([['forget', 'connections', 'l1'], ['forget', 'connections', 'l2'], ['remove', 'thoughts', 'in2']]);
    saves.length = 0;
    act(() => undo());
    expect(node('in2')?.position).toEqual({ x: 20, y: 180 });
    expect(map().edges.map((edge) => edge.id)).toEqual(['l1', 'l2']);
    expect(saves).toEqual([
      ['create', 'thoughts', 'in2', { content: 'Inside too', x: 20, y: 180, segmentId: IDEAS }],
      ['create', 'connections', 'l1', { sourceThoughtId: 'in', targetThoughtId: 'in2', label: null }],
      ['create', 'connections', 'l2', { sourceThoughtId: 'in2', targetThoughtId: 'loose', label: 'so' }],
    ]);
  });

  it('takes a segment away and leaves its cards where they are; undo takes them back in', () => {
    const { map, saves, node, segmentOf } = setup();
    let undo = () => {};
    act(() => void (undo = map().remove([IDEAS], [])));
    expect(node(IDEAS)).toBeUndefined();
    expect([segmentOf('in'), segmentOf('in2')]).toEqual([null, null]);
    expect(node('in')?.position).toEqual({ x: 20, y: 50 });
    expect(saves).toContainEqual(['remove', 'segments', IDEAS]);
    saves.length = 0;
    act(() => undo());
    expect(segmentOf('in')).toBe(IDEAS);
    expect(saves[0]).toEqual(['create', 'segments', IDEAS, { title: 'Ideas', color: '#4573d2', x: 0, y: 0, width: 400, height: 300 }]);
    expect(saves).toContainEqual(['patch', 'thoughts', 'in', { segmentId: IDEAS }]);
    // Segments are drawn first, under the cards.
    expect(map().nodes.findIndex((other) => other.id === IDEAS)).toBeLessThan(map().nodes.findIndex((other) => other.id === 'in'));
  });

  it('unlinks two cards and nothing more', () => {
    const { map, saves } = setup();
    act(() => void map().remove([], ['l1']));
    expect(map().edges.map((edge) => edge.id)).toEqual(['l2']);
    expect(saves).toEqual([['remove', 'connections', 'l1']]);
  });

  it('puts a card back loose when its segment has gone meanwhile, and without a link whose other end has', () => {
    const { map, saves, segmentOf } = setup();
    let undo = () => {};
    act(() => void (undo = map().remove(['in2'], [])));
    act(() => void map().remove([IDEAS, 'in'], []));
    saves.length = 0;
    act(() => undo());
    expect(segmentOf('in2')).toBeNull();
    expect(saves).toEqual([
      ['create', 'thoughts', 'in2', { content: 'Inside too', x: 20, y: 180, segmentId: null }],
      ['create', 'connections', 'l2', { sourceThoughtId: 'in2', targetThoughtId: 'loose', label: 'so' }],
    ]);
  });
});

describe('loading again', () => {
  it('takes what the server has and keeps what is selected and measured', () => {
    const { map, change, node } = setup();
    change({ id: 'in', type: 'select', selected: true }, { id: 'in', type: 'dimensions', dimensions: { width: 240, height: 90 } });
    act(() => map().load({ ...canvas, thoughts: canvas.thoughts.map((thought) => ({ ...thought, x: thought.x + 5 })) }));
    expect(node('in')).toMatchObject({ position: { x: 25, y: 50 }, selected: true, measured: { width: 240, height: 90 } });
  });
});
