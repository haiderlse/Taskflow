import { describe, it, expect } from 'vitest';
import { daysText, formatStamp, linksToText, peopleToText, textToLinks, textToPeople } from './recordText';
import { canUndo, describeEvent } from './eventText';
import { makeEvent } from '../test/fixtures';

describe('people as lines', () => {
  it('round-trips names and roles, keeping commas inside a role', () => {
    const people = [{ name: 'Kiran', role: 'partner, coach' }, { name: 'Kim', role: '' }];
    expect(peopleToText(people)).toBe('Kiran, partner, coach\nKim');
    expect(textToPeople('Kiran, partner, coach\n\n  Kim  ')).toEqual({ ok: true, value: people });
    expect(textToPeople('')).toEqual({ ok: true, value: [] });
  });

  it('refuses a line with no name or an over-long one', () => {
    expect(textToPeople(', coach').ok).toBe(false);
    expect(textToPeople('x'.repeat(121)).ok).toBe(false);
  });
});

describe('links as lines', () => {
  it('round-trips labels with spaces, web addresses and folders', () => {
    const links = [{ label: 'launch doc', url: 'https://docs.example.org/a' }, { label: 'repo', url: '/mnt/clarus_nvme/Eluvo' }];
    expect(linksToText(links)).toBe('launch doc https://docs.example.org/a\nrepo /mnt/clarus_nvme/Eluvo');
    expect(textToLinks(linksToText(links))).toEqual({ ok: true, value: links });
  });

  it.each(['https://no-label.example', 'click javascript:alert(1)', 'data data:text/html,<script>', 'x //evil.example/path', 'file file:///etc/passwd'])(
    'refuses %s',
    (line) => expect(textToLinks(line).ok).toBe(false)
  );
});

describe('formatStamp and daysText', () => {
  it('writes a timestamp in the given zone, across midnight', () => {
    expect(formatStamp('2026-12-11T19:30:00.000Z', 'Asia/Karachi', '2026-12-13')).toBe('Sat 12 Dec 00:30');
    expect(formatStamp('2026-12-11T19:30:00.000Z', 'UTC')).toBe('Fri 11 Dec 19:30');
    expect(formatStamp('2025-12-31T05:05:00.000Z', 'Asia/Karachi', '2026-12-13')).toBe('Wed 31 Dec 2025 10:05');
  });

  it('counts days in words', () => {
    expect([daysText(0), daysText(1), daysText(20)]).toEqual(['today', '1 day', '20 days']);
  });
});

describe('describeEvent', () => {
  const names = new Map([['t1', 'Call supplier'], ['m1', 'Pilot'], ['p1', 'Eluvo']]);
  const task = { entityType: 'task' as const, entityId: 't1' };

  it('names the thing by its current title, else by what the event recorded, else by its kind', () => {
    expect(describeEvent(makeEvent({ ...task, kind: 'created', before: null, after: { title: 'Old title' } }), names)).toBe('Task “Call supplier” added');
    expect(describeEvent(makeEvent({ entityType: 'milestone', entityId: 'gone', kind: 'deleted', before: { title: 'Android app', status: 'planned' }, after: null }), names)).toBe('Milestone “Android app” deleted');
    expect(describeEvent(makeEvent({ entityType: 'update', entityId: 'u1', kind: 'created', before: null, after: { kind: 'decision' } }), names)).toBe('Update added (decision)');
    expect(describeEvent(makeEvent({ entityType: 'project', entityId: 'p1', kind: 'created', before: null, after: { name: 'Eluvo' } }), names)).toBe('Project “Eluvo” added');
  });

  it('says what changed, leaving out the stamps that ride along with a status', () => {
    const event = makeEvent({ ...task, kind: 'status_changed', before: { status: 'this_week', closedAt: null }, after: { status: 'done', closedAt: '2026-12-13T05:00:00.000Z' } });
    expect(describeEvent(event, names)).toBe('Task “Call supplier”: status this week → done');
    expect(describeEvent(makeEvent({ entityType: 'project', entityId: 'p1', kind: 'status_changed', before: { rag: 'green' }, after: { rag: 'amber' } }), names)).toBe('Project “Eluvo”: RAG green → amber');
  });

  it('names a milestone or project a task moved to, and says "another one" when it is not on the page', () => {
    const moved = makeEvent({ ...task, kind: 'moved', before: { projectId: null, milestoneId: null }, after: { projectId: 'p1', milestoneId: 'm1' } });
    expect(describeEvent(moved, names)).toBe('Task “Call supplier”: project none → Eluvo, milestone none → Pilot');
    expect(describeEvent(makeEvent({ ...task, kind: 'moved', before: { milestoneId: 'gone' }, after: { milestoneId: null } }), names)).toBe('Task “Call supplier”: milestone another one → none');
  });

  it('writes dates as days, shortens long text and does not print lists', () => {
    expect(describeEvent(makeEvent({ entityType: 'milestone', entityId: 'm1', kind: 'due_set', before: { dueDate: '2026-12-18' }, after: { dueDate: null } }), names)).toBe('Milestone “Pilot”: due date Fri 18 Dec → none');
    const long = makeEvent({ entityType: 'project', entityId: 'p1', kind: 'changed', before: { goal: '' }, after: { goal: 'g'.repeat(80) } });
    expect(describeEvent(long, names)).toBe(`Project “Eluvo”: goal none → ${'g'.repeat(59)}…`);
    const lists = makeEvent({ entityType: 'project', entityId: 'p1', kind: 'changed', before: { people: [], notes: 'a' }, after: { people: [{ name: 'Kim' }], notes: 'b' } });
    expect(describeEvent(lists, names)).toBe('Project “Eluvo”: people edited, notes edited');
    expect(describeEvent(makeEvent({ entityType: 'milestone', entityId: 'm1', kind: 'moved', before: { sortOrder: 2 }, after: { sortOrder: 1 } }), names)).toBe('Milestone “Pilot”: position 2 → 1');
  });

  it('leaves the year off a date a few weeks away, whatever its year', () => {
    const event = makeEvent({ ...task, kind: 'due_set', before: { dueDate: null }, after: { dueDate: '2027-01-02' } });
    expect(describeEvent(event, names, '2026-12-13')).toBe('Task “Call supplier”: due date none → Sat 2 Jan');
    expect(describeEvent(event, names, '2027-01-01')).toBe('Task “Call supplier”: due date none → Sat 2 Jan');
  });

  it('tells a chase, a receipt and an undo', () => {
    expect(describeEvent(makeEvent({ ...task, kind: 'chased', before: { followUpDate: '2026-12-13' }, after: { followUpDate: '2026-12-16' } }), names)).toBe('Task “Call supplier” chased; chase again Wed 16 Dec');
    expect(describeEvent(makeEvent({ ...task, kind: 'received', before: { status: 'waiting' }, after: { status: 'done' } }), names)).toBe('Task “Call supplier” received');
    expect(describeEvent(makeEvent({ ...task, kind: 'undone', before: { status: 'done' }, after: { status: 'later' } }), names)).toBe('Undid a change to task “Call supplier”: status done → later');
  });

  it('falls back to the stamps when they are all that changed', () => {
    expect(describeEvent(makeEvent({ ...task, kind: 'changed', before: { rollCount: 0 }, after: { rollCount: 1 } }), names)).toBe('Task “Call supplier”: roll count 0 → 1');
  });

  it('offers undo for everything except a creation and an undo', () => {
    expect(['created', 'undone', 'changed', 'deleted', 'chased'].map((kind) => canUndo(makeEvent({ kind: kind as 'created' })))).toEqual([false, false, true, true, true]);
  });
});
