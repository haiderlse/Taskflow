import { describe, it, expect, beforeEach } from 'vitest';
import type Database from 'better-sqlite3';
import { prepareExecDb } from '../db/prepare';
import { createTask, deleteTask, getTask, patchTask, rollTask } from '../tasks/store';
import { fileHandedOffTask } from '../tasks/file';
import { chaseTask, receiveTask } from '../tasks/chase';
import { createProject, getProject, patchProject } from '../projects/store';
import { createMilestone } from '../milestones/store';
import { listUpdates } from '../updates/store';
import { groupChanges, listEvents } from '../events/store';
import { ApiError } from '../http';
import type { WriteContext } from '../actor';

const T0 = '2026-12-13T03:00:00.000Z';
const T1 = '2026-12-13T03:05:00.000Z';
const T2 = '2026-12-13T03:10:00.000Z';
const hermes = (now: string, reason = ''): WriteContext => ({ actor: 'app:hermes', reason, now });

let db: Database.Database;

/** A task's events oldest first, reduced to what each test asserts on. */
const history = (entityId: string) =>
  listEvents(db, { entityId })
    .reverse()
    .map(({ kind, before, after, actor, reason }) => ({ kind, before, after, actor, reason }));

const capture = (title = 'Call the supplier') => createTask(db, { title, context: 'work', notes: '' }, T0);
const project = (name = 'Agreements') => createProject(db, { name, context: 'work', notes: '' }, T0);
const eventCount = () => db.prepare('SELECT COUNT(*) FROM events').pluck().get() as number;

beforeEach(() => {
  db = prepareExecDb(':memory:');
});

describe('groupChanges', () => {
  const kinds = { status: 'status_changed', dueDate: 'due_set' } as const;

  it('is empty when nothing differs, ignoring updatedAt', () => {
    expect(groupChanges({ title: 'a', updatedAt: T0 }, { title: 'a', updatedAt: T1 }, kinds)).toEqual([]);
  });

  it('holds only the changed fields, grouped by the kind each belongs to', () => {
    const before = { title: 'a', notes: '', status: 'inbox', dueDate: null, people: [{ name: 'Kim' }] };
    const after = { title: 'b', notes: '', status: 'later', dueDate: '2026-12-20', people: [{ name: 'Kim' }] };
    expect(groupChanges(before, after, kinds)).toEqual([
      { kind: 'changed', before: { title: 'a' }, after: { title: 'b' } },
      { kind: 'status_changed', before: { status: 'inbox' }, after: { status: 'later' } },
      { kind: 'due_set', before: { dueDate: null }, after: { dueDate: '2026-12-20' } },
    ]);
  });

  it('compares lists and objects by value', () => {
    expect(groupChanges({ people: [{ name: 'Kim' }] }, { people: [{ name: 'Kiran' }] }, {})).toEqual([
      { kind: 'changed', before: { people: [{ name: 'Kim' }] }, after: { people: [{ name: 'Kiran' }] } },
    ]);
  });
});

describe('task writes', () => {
  it('logs created on capture, by Ali when the caller gives only a time', () => {
    const task = capture();
    expect(history(task.id)).toEqual([{ kind: 'created', before: null, after: { title: 'Call the supplier' }, actor: 'ali', reason: '' }]);
  });

  it('logs one event per kind of change, with the actor and reason of the write', () => {
    const task = capture();
    const p = project();
    patchTask(db, task.id, { status: 'this_week', dueDate: '2026-12-20', projectId: p.id, title: 'Call Searle' }, hermes(T1, 'asked on the call'));
    expect(history(task.id).slice(1)).toEqual([
      { kind: 'changed', before: { title: 'Call the supplier' }, after: { title: 'Call Searle' }, actor: 'app:hermes', reason: 'asked on the call' },
      {
        kind: 'status_changed',
        before: { status: 'inbox', processedAt: null },
        after: { status: 'this_week', processedAt: T1 },
        actor: 'app:hermes',
        reason: 'asked on the call',
      },
      { kind: 'moved', before: { projectId: null }, after: { projectId: p.id }, actor: 'app:hermes', reason: 'asked on the call' },
      { kind: 'due_set', before: { dueDate: null }, after: { dueDate: '2026-12-20' }, actor: 'app:hermes', reason: 'asked on the call' },
    ]);
    expect(listEvents(db, { projectId: p.id }).map((event) => event.entityId)).toContain(task.id);
  });

  it('logs nothing when a patch changes nothing', () => {
    const task = capture();
    patchTask(db, task.id, { title: 'Call the supplier' }, T1);
    expect(history(task.id)).toHaveLength(1);
  });

  it('logs nothing, and changes nothing, when the write is refused', () => {
    const task = capture();
    const before = eventCount();
    expect(() => patchTask(db, task.id, { status: 'delegated' }, T1)).toThrow(ApiError);
    expect(eventCount()).toBe(before);
    expect(getTask(db, task.id)).toEqual(task);
  });

  it('rolls the row back with the event when the event cannot be written', () => {
    const task = capture();
    // A reason over the column's limit can only arrive by bypassing the route; the table refuses it.
    expect(() => patchTask(db, task.id, { title: 'New title' }, hermes(T1, 'x'.repeat(2001)))).toThrow(/CHECK constraint failed/);
    expect(getTask(db, task.id)).toEqual(task);
    expect(history(task.id)).toHaveLength(1);
  });

  it('logs a roll, a handed-off task and a deletion', () => {
    const task = capture();
    rollTask(db, task.id, '2026-12-14', T1);
    expect(history(task.id)[1]).toMatchObject({
      kind: 'changed',
      before: { scheduledDate: null, rollCount: 0, rolledAt: null },
      after: { scheduledDate: '2026-12-14', rollCount: 1, rolledAt: T1 },
    });

    const handed = fileHandedOffTask(
      db,
      { title: 'Unblock the PO', notes: '', context: 'work', status: 'waiting', ownerName: 'Finance', expectedOutput: null, followUpDate: '2026-12-15', projectId: null, outcomeId: null, mustShipId: null },
      T1
    );
    expect(history(handed.id)).toEqual([
      { kind: 'created', before: null, after: { title: 'Unblock the PO', status: 'waiting', ownerName: 'Finance' }, actor: 'ali', reason: '' },
    ]);

    const stray = capture('Stray');
    expect(deleteTask(db, stray.id, hermes(T2, 'duplicate'))).toBe('deleted');
    const [, deleted] = history(stray.id);
    expect(deleted).toMatchObject({ kind: 'deleted', actor: 'app:hermes', reason: 'duplicate', after: null });
    expect(deleted.before).toEqual(stray);
  });
});

describe('a task and its milestone', () => {
  it('takes a milestone of its own project and refuses one of another, saying what to send', () => {
    const mine = project('Mine');
    const theirs = project('Theirs');
    const m1 = createMilestone(db, mine.id, { title: 'M1', definitionOfDone: '', startDate: null, dueDate: null, status: 'planned', kind: 'milestone', ownerName: null }, T0)!;
    const m2 = createMilestone(db, theirs.id, { title: 'M2', definitionOfDone: '', startDate: null, dueDate: null, status: 'planned', kind: 'milestone', ownerName: null }, T0)!;
    const task = capture();

    expect(() => patchTask(db, task.id, { milestoneId: m1.id }, T1)).toThrow(/belongs to another project/);
    expect(patchTask(db, task.id, { projectId: mine.id, milestoneId: m1.id }, T1)).toMatchObject({ projectId: mine.id, milestoneId: m1.id });
    expect(() => patchTask(db, task.id, { milestoneId: m2.id }, T2)).toThrow(/belongs to another project/);
    expect(() => patchTask(db, task.id, { milestoneId: '4f5a1b3c-2d7e-4c9a-8b1f-0a2b3c4d5e6f' }, T2)).toThrow(/no such milestone/);
    expect(getTask(db, task.id)).toMatchObject({ projectId: mine.id, milestoneId: m1.id });
  });

  it('leaves its milestone when it moves to another project, logged as one move', () => {
    const mine = project('Mine');
    const theirs = project('Theirs');
    const m1 = createMilestone(db, mine.id, { title: 'M1', definitionOfDone: '', startDate: null, dueDate: null, status: 'planned', kind: 'milestone', ownerName: null }, T0)!;
    const task = capture();
    patchTask(db, task.id, { projectId: mine.id, milestoneId: m1.id }, T1);
    expect(patchTask(db, task.id, { projectId: theirs.id }, T2)).toMatchObject({ projectId: theirs.id, milestoneId: null });
    expect(history(task.id).at(-1)).toMatchObject({
      kind: 'moved',
      before: { projectId: mine.id, milestoneId: m1.id },
      after: { projectId: theirs.id, milestoneId: null },
    });
  });
});

describe("a project's timeline", () => {
  it('shows a task arriving and leaving, and nothing of what the task did elsewhere', () => {
    const a = project('A');
    const b = project('B');
    const task = capture();
    patchTask(db, task.id, { projectId: a.id }, T1);
    patchTask(db, task.id, { projectId: b.id }, T2);
    patchTask(db, task.id, { title: 'Renamed in B' }, T2);

    const ofA = listEvents(db, { projectId: a.id }).filter((event) => event.entityId === task.id);
    expect(ofA.map(({ kind, before, after }) => ({ kind, before, after }))).toEqual([
      { kind: 'moved', before: { projectId: a.id }, after: { projectId: b.id } },
      { kind: 'moved', before: { projectId: null }, after: { projectId: a.id } },
    ]);
    const ofB = listEvents(db, { projectId: b.id }).filter((event) => event.entityId === task.id);
    expect(ofB.map((event) => event.kind)).toEqual(['changed', 'moved']);
  });

  it('releases an update from an inbox task that is deleted, with an event', () => {
    const p = project();
    const task = capture();
    patchTask(db, task.id, { projectId: p.id }, T1);
    db.prepare("INSERT INTO updates (id, project_id, task_id, kind, body, actor, occurred_at, created_at, updated_at) VALUES ('u1', ?, ?, 'update', 'x', 'ali', ?, ?, ?)").run(p.id, task.id, T1, T1, T1);
    expect(deleteTask(db, task.id, T2)).toBe('deleted');
    expect(db.prepare("SELECT task_id FROM updates WHERE id = 'u1'").pluck().get()).toBeNull();
    expect(listEvents(db, { entityId: 'u1' })[0]).toMatchObject({ kind: 'changed', before: { taskId: task.id }, after: { taskId: null } });
  });
});

describe('chase and receive', () => {
  const owed = () => {
    const task = capture('Signed agreement from Searle');
    return patchTask(db, task.id, { status: 'waiting', ownerName: 'Searle', followUpDate: '2026-12-14', dueDate: '2026-12-20' }, T0)!;
  };

  it('chase sets the next follow-up, logs chased with the note, and logs a revised due date apart', () => {
    const task = owed();
    const chased = chaseTask(db, task.id, { note: 'legal is reviewing', followUpDate: '2026-12-17', dueDate: '2026-12-24' }, T1)!;
    expect(chased).toMatchObject({ followUpDate: '2026-12-17', dueDate: '2026-12-24', status: 'waiting' });
    expect(history(task.id).slice(-2)).toEqual([
      { kind: 'due_set', before: { dueDate: '2026-12-20' }, after: { dueDate: '2026-12-24' }, actor: 'ali', reason: 'legal is reviewing' },
      { kind: 'chased', before: { followUpDate: '2026-12-14' }, after: { followUpDate: '2026-12-17' }, actor: 'ali', reason: 'legal is reviewing' },
    ]);
  });

  it('still records a chase that keeps the same follow-up day', () => {
    const task = owed();
    const before = history(task.id).length;
    chaseTask(db, task.id, { note: '', followUpDate: '2026-12-14' }, T1);
    const events = history(task.id);
    expect(events).toHaveLength(before + 1);
    expect(events.at(-1)).toMatchObject({ kind: 'chased', before: { followUpDate: '2026-12-14' }, after: { followUpDate: '2026-12-14' } });
  });

  it('receive closes the task as done in one received event', () => {
    const task = owed();
    const received = receiveTask(db, task.id, { note: 'countersigned copy in Drive' }, hermes(T2))!;
    expect(received).toMatchObject({ status: 'done', closedAt: T2 });
    expect(history(task.id).at(-1)).toEqual({
      kind: 'received',
      before: { status: 'waiting', closedAt: null },
      after: { status: 'done', closedAt: T2 },
      actor: 'app:hermes',
      reason: 'countersigned copy in Drive',
    });
  });

  it('refuses a task that is not in someone else\'s hands, and one that does not exist', () => {
    const mine = capture();
    const before = eventCount();
    expect(() => chaseTask(db, mine.id, { note: '', followUpDate: '2026-12-17' }, T1)).toThrow(/only a delegated or waiting task can be chased; this one is inbox/);
    expect(() => receiveTask(db, mine.id, { note: '' }, T1)).toThrow(/only a delegated or waiting task can be received/);
    expect(chaseTask(db, 'nope', { note: '', followUpDate: '2026-12-17' }, T1)).toBeNull();
    expect(receiveTask(db, 'nope', { note: '' }, T1)).toBeNull();
    expect(eventCount()).toBe(before);
  });
});

describe('project writes', () => {
  it('logs created, and puts a build project in the build area unless told otherwise', () => {
    const work = project();
    const build = createProject(db, { name: 'Taskflow', context: 'build', notes: '' }, T0);
    const partner = createProject(db, { name: 'Eluvo', context: 'build', notes: '', area: 'partner' }, T0);
    expect([work.area, build.area, partner.area]).toEqual(['business', 'build', 'partner']);
    expect(history(work.id)).toEqual([{ kind: 'created', before: null, after: { name: 'Agreements' }, actor: 'ali', reason: '' }]);
  });

  it('stores people and links as lists and logs their change by value', () => {
    const p = project();
    const patched = patchProject(db, p.id, { people: [{ name: 'Kiran', role: 'partner' }], links: [{ label: 'live', url: 'https://eluvo.theclarus.org' }], goal: 'open to the public' }, T1)!;
    expect(patched.people).toEqual([{ name: 'Kiran', role: 'partner' }]);
    expect(getProject(db, p.id)?.links).toEqual([{ label: 'live', url: 'https://eluvo.theclarus.org' }]);
    expect(history(p.id).at(-1)).toMatchObject({
      kind: 'changed',
      before: { people: [], links: [], goal: '' },
      after: { people: [{ name: 'Kiran', role: 'partner' }], goal: 'open to the public' },
    });
  });

  it('writes a status update when the RAG changes, in the same write, with the reason', () => {
    const p = project();
    patchProject(db, p.id, { rag: 'amber' }, hermes(T1, 'sign-off slipped a week'));
    expect(listUpdates(db, p.id).map(({ kind, body, actor, occurredAt }) => ({ kind, body, actor, occurredAt }))).toEqual([
      { kind: 'status', body: 'RAG none → amber: sign-off slipped a week', actor: 'app:hermes', occurredAt: T1 },
    ]);
    expect(history(p.id).at(-1)).toMatchObject({ kind: 'status_changed', before: { rag: 'none' }, after: { rag: 'amber' } });

    patchProject(db, p.id, { rag: 'amber', nextMove: 'Chase Kiran' }, T2);
    expect(listUpdates(db, p.id)).toHaveLength(1);
  });

  it('logs area and position as a move and status as a status change', () => {
    const p = project();
    patchProject(db, p.id, { area: 'job', sortOrder: 2, status: 'done' }, T1);
    expect(history(p.id).slice(1).map(({ kind, after }) => ({ kind, after }))).toEqual([
      { kind: 'status_changed', after: { status: 'done' } },
      { kind: 'moved', after: { area: 'job', sortOrder: 2 } },
    ]);
  });
});
