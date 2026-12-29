import { describe, it, expect } from 'vitest';
import { CARD_WIDTH, cardBox, type Box } from './canvas';
import { areaGroups, cardHeight, drawMap, itemsOf, layOut, readStanding, type MapInput } from './projectMap';
import type { Project, Task } from './schemas';
import type { Milestone } from './projectSchemas';

const TODAY = '2026-12-29';
const NOTES = `## Where it stands, 28 Dec 2026 (evening)
RED: two checks are open.
Nothing new since 21 Dec.

Done
- Till works again.
- Statements page is live.

Open (as of the sheet)
- Quarter-end orders:
  - First supplier: 25
  - Second supplier: 5
  No confirmation seen.
- Item costs. Waits on you.

The phone line stays off.

## Background
Side project.
- Not a card
`;

const project = (over: Partial<Project> = {}): Project =>
  ({ id: 'p1', name: 'Corner shop', status: 'active', area: 'business', rag: 'red', goal: 'A profitable shop', why: '', nextMove: 'Check the shelf', people: [], links: [], notes: NOTES, ...over }) as Project;
const task = (id: string, over: Partial<Task> = {}): Task =>
  ({ id, title: `Task ${id}`, projectId: 'p1', milestoneId: null, status: 'later', dueDate: null, followUpDate: null, ownerName: null, repeat: null, capturedAt: `2026-12-01T00:00:0${id}.000Z`, ...over }) as Task;
const milestone = (id: string, over: Partial<Milestone> = {}): Milestone =>
  ({ id, projectId: 'p1', title: `Step ${id}`, definitionOfDone: '', dueDate: null, status: 'planned', sortOrder: Number(id), createdAt: '2026-12-01T00:00:00.000Z', ...over }) as Milestone;
const input = (over: Partial<MapInput> = {}): MapInput => ({ project: project(), milestones: [], tasks: [], blocks: [], updates: [], notes: [], today: TODAY, ...over });
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe('readStanding', () => {
  it('reads the date, the opening lines, the headed lists and what stands alone', () => {
    expect(readStanding(NOTES)).toEqual({
      date: '28 Dec 2026 (evening)',
      lead: 'RED: two checks are open.\nNothing new since 21 Dec.',
      sections: [
        { title: 'Done', items: ['Till works again.', 'Statements page is live.'] },
        { title: 'Open (as of the sheet)', items: ['Quarter-end orders:\n- First supplier: 25\n- Second supplier: 5\nNo confirmation seen.', 'Item costs. Waits on you.'] },
        { title: 'Also noted', items: ['The phone line stays off.'] },
      ],
    });
  });

  it('answers null when the notes have no such part, and drops the line an import left', () => {
    expect(readStanding('## Background\nSide project.')).toBeNull();
    expect(readStanding('')).toBeNull();
    expect(readStanding('## Where it stands\nAMBER: fine.\n\nasana:123')).toEqual({ date: null, lead: 'AMBER: fine.', sections: [] });
  });
});

describe('itemsOf', () => {
  it('groups what Taskflow holds: where it stands, steps, the notes, the open tasks', () => {
    const groups = itemsOf(
      input({
        milestones: [milestone('2'), milestone('1'), milestone('3', { status: 'dropped' })],
        tasks: [task('1'), task('2', { milestoneId: '1' }), task('3', { status: 'done' }), task('4', { status: 'waiting', ownerName: 'Sam' }), task('5', { milestoneId: '3' })],
      })
    );
    expect(groups.map((group) => [group.title, group.items.map((item) => item.source)])).toEqual([
      ['Where it stands', ['standing', 'next_move', 'goal']],
      ['Steps to the goal', ['milestone:1', 'milestone:2']],
      ['Open (as of the sheet)', [expect.stringMatching(/^line:Quarter-end/), 'line:Item costs. Waits on you.']],
      ['Also noted', ['line:The phone line stays off.']],
      ['Step 1', ['task:2']],
      ['Open tasks', ['task:1', 'task:5']],
      ['Owed to you', ['task:4']],
      ['Done', ['line:Till works again.', 'line:Statements page is live.']],
    ]);
  });

  it('puts the soonest task first and says what each card is', () => {
    const groups = itemsOf(input({ tasks: [task('1'), task('2', { dueDate: '2027-01-04' }), task('3', { dueDate: '2026-12-17' }), task('4', { status: 'waiting', ownerName: 'Sam', followUpDate: '2026-12-31' })] }));
    const live = Object.fromEntries(groups.flatMap((group) => group.items).map((item) => [item.source, item.live]));
    expect(groups.find((group) => group.title === 'Open tasks')?.items.map((item) => item.source)).toEqual(['task:3', 'task:2', 'task:1']);
    expect(live['task:3']).toEqual({ label: 'Late, was due Thu 17 Dec', tone: 'late' });
    expect(live['task:2']).toEqual({ label: 'Due Mon 4 Jan 2027', tone: 'plain' });
    expect(live['task:1']).toEqual({ label: 'No date', tone: 'plain' });
    expect(live['task:4']).toEqual({ label: 'Waiting on Sam, chase Thu 31 Dec', tone: 'waiting' });
    expect(live.standing).toEqual({ label: 'Status on 28 Dec 2026 (evening)', tone: 'plain' });
    expect([live.goal?.label, live.next_move?.label]).toEqual(['Goal', 'Next move']);
  });

  it('does not draw a single step twice', () => {
    const only = [milestone('1')];
    expect(itemsOf(input({ milestones: only, tasks: [task('1', { milestoneId: '1' })] })).map((group) => group.title)).not.toContain('Steps to the goal');
    expect(itemsOf(input({ milestones: only })).map((group) => group.title)).toContain('Steps to the goal');
  });

  it('uses the latest updates when the notes say nothing on where it stands', () => {
    const groups = itemsOf(input({ project: project({ notes: '', goal: '', nextMove: '' }), updates: [{ id: 'u1', body: 'Met Noor', date: '2026-12-27' }] }));
    expect(groups.map((group) => [group.title, group.items.map((item) => item.text)])).toEqual([['Latest updates', ['Met Noor']]]);
  });

  it('has nothing for a project that holds nothing', () => {
    expect(itemsOf(input({ project: project({ notes: '', goal: '', nextMove: '' }) }))).toEqual([]);
  });

  it('makes one card of a line written twice', () => {
    const notes = '## Where it stands\nOK.\n\nOpen\n- Same\n- Same';
    expect(itemsOf(input({ project: project({ notes }) })).find((group) => group.title === 'Open')?.items).toHaveLength(1);
  });
});

describe('drawMap', () => {
  const many = Array.from({ length: 24 }, (_, index) => task(String(index), { capturedAt: `2026-12-01T00:00:${String(index).padStart(2, '0')}.000Z`, title: 'A task with a title that is long enough to run over several lines of a card '.repeat(1 + (index % 3)) }));
  const full = input({ milestones: [milestone('1'), milestone('2')], tasks: [...many, task('30', { milestoneId: '1' })], blocks: [{ taskId: '1', blockedById: '2' }, { taskId: '1', blockedById: 'gone' }] });

  it('lays every card inside its own segment, and nothing over anything else', () => {
    const map = drawMap(full);
    const boxes = map.cards.map((card) => ({ ...cardBox({ ...card, height: cardHeight(card.text, card.live) }), segment: card.segment }));
    boxes.forEach((box, index) => {
      const home = map.segments[box.segment];
      expect(box.x >= home.x && box.x + CARD_WIDTH <= home.x + home.width && box.y >= home.y + 46 && box.y + box.height <= home.y + home.height).toBe(true);
      expect(boxes.slice(index + 1).some((other) => overlaps(box, other))).toBe(false);
    });
    map.segments.forEach((segment, index) => expect(map.segments.slice(index + 1).some((other) => overlaps(segment, other))).toBe(false));
  });

  it('comes out about as wide as a screen, not a ribbon', () => {
    const { segments } = drawMap(full);
    const width = Math.max(...segments.map((segment) => segment.x + segment.width)) - Math.min(...segments.map((segment) => segment.x));
    const height = Math.max(...segments.map((segment) => segment.y + segment.height)) - Math.min(...segments.map((segment) => segment.y));
    expect(width / height).toBeGreaterThan(0.9);
    expect(width / height).toBeLessThan(3);
  });

  it('links only what Taskflow says is linked: next move to goal, one step to the next, a task to what waits on it', () => {
    const { links } = drawMap(full);
    expect(links).toEqual([
      { from: 'next_move', to: 'goal' },
      { from: 'milestone:1', to: 'milestone:2' },
      { from: 'task:2', to: 'task:1' },
    ]);
  });

  it('is empty for a project that holds nothing', () => {
    expect(drawMap(input({ project: project({ notes: '', goal: '', nextMove: '' }) }))).toEqual({ segments: [], cards: [], links: [] });
  });
});

describe('areaGroups', () => {
  const entry = (id: string, over: Partial<Project>, tasks: Task[] = []) => ({ project: project({ id, name: `Project ${id}`, sortOrder: null, ...over }), tasks });

  it('keeps every project to itself, the ones in trouble first, with the way into its own canvas', () => {
    const groups = areaGroups(
      [
        entry('a', { rag: 'green', notes: '', nextMove: '' }),
        entry('b', { rag: 'red' }, [task('1', { dueDate: '2026-12-17' }), task('2'), task('3', { status: 'done' })]),
        entry('c', { status: 'archived' }),
      ],
      TODAY
    );
    expect(groups).toEqual([
      {
        title: 'Project b',
        color: '#f06a6a',
        source: 'project:b',
        items: [
          { source: 'status:b', text: 'RED: two checks are open.\nNothing new since 21 Dec.', live: { label: 'Red, 2 open tasks, 1 late', tone: 'late', to: '/projects/b/canvas' } },
          { source: 'next:b', text: 'Check the shelf', live: { label: 'Next move', tone: 'plain' } },
        ],
      },
      { title: 'Project a', color: '#5da283', source: 'project:a', items: [{ source: 'status:a', text: 'A profitable shop', live: { label: 'Green, no open tasks', tone: 'good', to: '/projects/a/canvas' } }] },
    ]);
  });
});

describe('layOut', () => {
  it('makes a segment wide enough for its title, up to a point', () => {
    const wide = (title: string) => layOut([{ title, color: '#4573d2', items: [{ source: 'line:x', text: 'x', live: null }] }]).segments[0].width;
    expect(wide('Open')).toBe(280);
    expect(wide('Supplier agreements and credit terms')).toBeGreaterThan(340);
    expect(wide('A title that goes on and on '.repeat(4))).toBe(520);
  });
});
