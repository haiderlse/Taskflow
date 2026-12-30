import { describe, it, expect } from 'vitest';
import { dueNow, filterCounts, groupOpenTasks, inboxSplit, matchesFilter, matchesSearch, statusLabel, type WeekSpan } from './allTasks';
import { makeTask } from '../../test/fixtures';

// Friday 18 December 2026; the week runs Sunday 13 to Saturday 19.
const TODAY = '2026-12-18';
const WEEK: WeekSpan = { start: '2026-12-13', end: '2026-12-19' };
const P = { supply: '11111111-1111-4111-8111-111111111111', eluvo: '22222222-2222-4222-8222-222222222222', old: '33333333-3333-4333-8333-333333333333' };
const PROJECTS = [
  { id: P.supply, name: 'Supply Chain', status: 'active' as const },
  { id: P.eluvo, name: 'Eluvo', status: 'active' as const },
  { id: P.old, name: 'Weekly Tasklist', status: 'archived' as const },
];

describe('groupOpenTasks', () => {
  const tasks = [
    makeTask({ title: 'Old chore', status: 'later', projectId: P.old }),
    makeTask({ title: 'OTIF send', status: 'later', projectId: P.supply, dueDate: '2026-12-14' }),
    makeTask({ title: 'Sell-out data', status: 'later', projectId: P.supply }),
    makeTask({ title: 'Forecast', status: 'later', projectId: P.supply, dueDate: '2026-12-18' }),
    makeTask({ title: 'Older miss', status: 'waiting', ownerName: 'Fahad', projectId: P.supply, dueDate: '2026-12-01' }),
    makeTask({ title: 'Next month', status: 'later', projectId: P.supply, dueDate: '2027-01-03' }),
    makeTask({ title: 'Logo', status: 'later', projectId: P.eluvo, dueDate: '2026-12-25' }),
    makeTask({ title: 'A capture', status: 'inbox' }),
    makeTask({ title: 'Filed capture', status: 'inbox', projectId: P.eluvo }),
    makeTask({ title: 'Loose end', status: 'later' }),
    makeTask({ title: 'Finished', status: 'done', projectId: P.eluvo }),
    makeTask({ title: 'Dropped', status: 'killed' }),
  ];
  const groups = groupOpenTasks(tasks, PROJECTS, TODAY);

  it('puts the Inbox first, then tasks with no project, then projects by name, and archived projects last', () => {
    expect(groups.map((group) => [group.name, group.archived])).toEqual([
      ['Inbox', false],
      ['No project', false],
      ['Eluvo', false],
      ['Supply Chain', false],
      ['Weekly Tasklist', true],
    ]);
  });

  it('leaves out finished and killed tasks, and keeps a capture that has a project under its project', () => {
    expect(groups.flatMap((group) => group.tasks.map((task) => task.title))).not.toEqual(expect.arrayContaining(['Finished', 'Dropped']));
    expect(groups[0].tasks.map((task) => task.title)).toEqual(['A capture']);
    expect(groups[2].tasks.map((task) => task.title)).toEqual(['Logo', 'Filed capture']);
  });

  it('orders a group overdue first (oldest first), then due today, then by date, then the undated by title', () => {
    expect(groups[3].tasks.map((task) => task.title)).toEqual(['Older miss', 'OTIF send', 'Forecast', 'Next month', 'Sell-out data']);
  });

  it('counts what is overdue and due today in each group', () => {
    expect(groups[3]).toMatchObject({ overdue: 2, dueToday: 1 });
    expect(groups[0]).toMatchObject({ overdue: 0, dueToday: 0 });
  });

  it('names a project it was not given, and makes no group for a project with nothing open', () => {
    const lone = groupOpenTasks([makeTask({ status: 'later', projectId: '44444444-4444-4444-8444-444444444444' })], PROJECTS, TODAY);
    expect(lone.map((group) => group.name)).toEqual(['Unknown project']);
  });
});

describe('matchesFilter', () => {
  const on = (overrides: Parameters<typeof makeTask>[0], filter: Parameters<typeof matchesFilter>[1]) => matchesFilter(makeTask({ status: 'later', ...overrides }), filter, TODAY, WEEK);

  it('reads each quick filter', () => {
    expect(on({ dueDate: '2026-12-17' }, 'overdue')).toBe(true);
    expect(on({ dueDate: '2026-12-18' }, 'overdue')).toBe(false);
    expect(on({ dueDate: '2026-12-18' }, 'today')).toBe(true);
    expect(on({ dueDate: null }, 'today')).toBe(false);
    expect(on({ dueDate: '2026-12-19' }, 'this_week')).toBe(true);
    expect(on({ dueDate: '2026-12-13' }, 'this_week')).toBe(true);
    expect(on({ dueDate: '2026-12-20' }, 'this_week')).toBe(false);
    expect(on({ status: 'this_week', dueDate: null }, 'this_week')).toBe(true);
    expect(on({ status: 'waiting', ownerName: 'Fahad' }, 'waiting')).toBe(true);
    expect(on({ status: 'delegated', ownerName: 'Fahad' }, 'waiting')).toBe(true);
    expect(on({}, 'waiting')).toBe(false);
    expect(on({ repeat: 'daily' }, 'recurring')).toBe(true);
    expect(on({}, 'recurring')).toBe(false);
    expect(on({ projectId: null }, 'no_project')).toBe(true);
    expect(on({ projectId: P.eluvo }, 'no_project')).toBe(false);
    expect(on({}, 'all')).toBe(true);
  });

  it('counts every filter over the open tasks only', () => {
    const counts = filterCounts(
      [makeTask({ status: 'later', dueDate: '2026-12-01', repeat: 'daily' }), makeTask({ status: 'inbox', dueDate: '2026-12-18' }), makeTask({ status: 'done', dueDate: '2026-12-01' })],
      TODAY,
      WEEK
    );
    expect(counts).toEqual({ all: 2, overdue: 1, today: 1, this_week: 1, waiting: 0, recurring: 1, no_project: 2 });
  });
});

describe('matchesSearch', () => {
  const task = makeTask({ title: 'Reply to M&P on credit', notes: 'They want 20 days', askedBy: 'Ayaz Qamar', ownerName: 'Fahad', lastUpdate: 'Sent the draft' });

  it('finds every word somewhere in the title, notes, people, update or project, whatever the case', () => {
    expect(matchesSearch(task, 'Supplier JBPs', 'credit')).toBe(true);
    expect(matchesSearch(task, 'Supplier JBPs', 'AYAZ credit')).toBe(true);
    expect(matchesSearch(task, 'Supplier JBPs', 'jbp 20')).toBe(true);
    expect(matchesSearch(task, 'Supplier JBPs', 'fahad draft')).toBe(true);
    expect(matchesSearch(task, 'Supplier JBPs', 'credit nestle')).toBe(false);
    expect(matchesSearch(task, 'Supplier JBPs', '   ')).toBe(true);
  });
});

describe('dueNow and statusLabel', () => {
  it('lists what is overdue and due today, oldest first, and nothing else', () => {
    const tasks = [
      makeTask({ title: 'Today', status: 'later', dueDate: '2026-12-18' }),
      makeTask({ title: 'Tomorrow', status: 'later', dueDate: '2026-12-19' }),
      makeTask({ title: 'Missed', status: 'inbox', dueDate: '2026-12-07' }),
      makeTask({ title: 'Closed', status: 'done', dueDate: '2026-12-07' }),
      makeTask({ title: 'Undated', status: 'later' }),
    ];
    expect(dueNow(tasks, TODAY).map((task) => task.title)).toEqual(['Missed', 'Today']);
  });

  it('says a status in words, with the person for a task that is with someone', () => {
    expect(statusLabel(makeTask({ status: 'inbox' }))).toBe('Inbox');
    expect(statusLabel(makeTask({ status: 'this_week' }))).toBe('This week');
    expect(statusLabel(makeTask({ status: 'later' }))).toBe('Later');
    expect(statusLabel(makeTask({ status: 'waiting', ownerName: 'Fahad' }))).toBe('Waiting on Fahad');
    expect(statusLabel(makeTask({ status: 'delegated', ownerName: 'Arqam' }))).toBe('With Arqam');
  });
});

describe('inboxSplit', () => {
  it('counts what is undecided, and how much of it already sits in a project', () => {
    const tasks = [makeTask(), makeTask({ projectId: P.supply }), makeTask({ projectId: P.eluvo }), makeTask({ status: 'later' })];
    expect(inboxSplit(tasks)).toEqual({ total: 3, inProjects: 2, loose: 1 });
  });
});
