import { describe, it, expect } from 'vitest';
import { buildBrief, briefToMarkdown } from './brief';
import { briefSchema } from './recordViews';
import { makeMilestone, makeProject, makeTask, makeUpdate } from '../../test/fixtures';

const TODAY = '2026-12-13';
const ZONE = 'Asia/Karachi';

function eluvo() {
  const project = makeProject({
    name: 'Eluvo',
    area: 'partner',
    rag: 'amber',
    goal: 'open to the public with the privacy notice signed off',
    why: 'the pilot proves the coaching model',
    nextMove: 'Kiran signs off the wording added since 28 Nov',
    people: [{ name: 'Kiran', role: 'partner, coach' }, { name: 'Kim', role: '' }],
    links: [{ label: 'repo', url: '/mnt/clarus_nvme/Eluvo' }, { label: 'live', url: 'https://eluvo.theclarus.org' }],
    notes: 'Invite code only until sign-off.\nPilot: 5 coaches.',
  });
  const signOff = makeMilestone({ projectId: project.id, title: 'Coach sign-off & brand', dueDate: '2026-12-18', status: 'active', sortOrder: 1 });
  const pilot = makeMilestone({ projectId: project.id, title: 'Pilot', sortOrder: 2 });
  const shipped = makeMilestone({ projectId: project.id, title: 'Private beta', status: 'done', sortOrder: 0, dueDate: '2026-11-20' });
  const dropped = makeMilestone({ projectId: project.id, title: 'Android app', status: 'dropped', sortOrder: 3 });
  const tasks = [
    makeTask({ projectId: project.id, milestoneId: signOff.id, title: 'Brand colours agreed', status: 'later', dueDate: '2026-12-18' }),
    makeTask({ projectId: project.id, milestoneId: signOff.id, title: 'Kiran signs off the wording', status: 'waiting', ownerName: 'Kiran', dueDate: '2026-12-17', followUpDate: '2026-12-15' }),
    makeTask({ projectId: project.id, milestoneId: signOff.id, title: 'Logo files', status: 'done' }),
    makeTask({ projectId: project.id, milestoneId: shipped.id, title: 'Invite codes', status: 'done' }),
    makeTask({ projectId: project.id, milestoneId: dropped.id, title: 'Play store listing', status: 'later' }),
    makeTask({ projectId: project.id, title: 'Renew the domain', status: 'this_week', dueDate: '2027-01-04' }),
    makeTask({ projectId: project.id, title: 'Hosting invoice', status: 'delegated', ownerName: 'Sana' }),
    makeTask({ projectId: project.id, title: 'Old idea', status: 'killed' }),
  ];
  const updates = [
    makeUpdate({ projectId: project.id, kind: 'decision', body: 'Taskflow replaces Asana', occurredAt: '2026-12-13T05:00:00.000Z' }),
    makeUpdate({ projectId: project.id, kind: 'status', body: 'RAG green → amber: wording changed', actor: 'app:hermes', occurredAt: '2026-12-11T19:30:00.000Z' }),
  ];
  return { project, milestones: [pilot, signOff, dropped, shipped], tasks, updates, timeZone: ZONE };
}

describe('buildBrief', () => {
  it('lists every milestone in order, each with progress and its open tasks by due date', () => {
    const brief = buildBrief(eluvo(), TODAY);
    expect(briefSchema.safeParse(brief).success).toBe(true);
    expect(brief.milestones.map((entry) => [entry.milestone.title, entry.done, entry.total, entry.openTasks.map((task) => task.title)])).toEqual([
      ['Private beta', 1, 1, []],
      ['Coach sign-off & brand', 1, 3, ['Kiran signs off the wording', 'Brand colours agreed']],
      ['Pilot', 0, 0, []],
      ['Android app', 0, 1, ['Play store listing']],
    ]);
  });

  it('keeps open tasks with no milestone under other tasks', () => {
    expect(buildBrief(eluvo(), TODAY).otherTasks.map((task) => task.title)).toEqual(['Renew the domain', 'Hosting invoice']);
  });

  it('lists what is owed, soonest chase first', () => {
    expect(buildBrief(eluvo(), TODAY).owedToMe.map((task) => task.title)).toEqual(['Kiran signs off the wording', 'Hosting invoice']);
  });

  it('keeps the latest ten updates and dates each in the settings time zone', () => {
    const input = eluvo();
    const many = Array.from({ length: 12 }, (_, index) => makeUpdate({ body: `Note ${index}` }));
    expect(buildBrief({ ...input, updates: many }, TODAY).updates.map((update) => update.body)).toEqual(many.slice(0, 10).map((update) => update.body));
    // 19:30 UTC on the 11th is 00:30 on the 12th in Karachi.
    expect(buildBrief(input, TODAY).updates.map((update) => update.date)).toEqual(['2026-12-13', '2026-12-12']);
  });
});

describe('briefToMarkdown', () => {
  it('writes the whole brief in the layout of the design, with a dropped milestone left out and its open tasks kept', () => {
    expect(briefToMarkdown(buildBrief(eluvo(), TODAY))).toBe(
      [
        '# Eluvo  ·  partner  ·  AMBER',
        'Vision: (not set)',
        'Goal: open to the public with the privacy notice signed off',
        'Why: the pilot proves the coaching model',
        'Owner: (not set)',
        'Dates: (not set)',
        'Next move: Kiran signs off the wording added since 28 Nov',
        'People: Kiran (partner, coach), Kim',
        'Links: repo /mnt/clarus_nvme/Eluvo · live https://eluvo.theclarus.org',
        '',
        '## Success criteria',
        'None set.',
        '',
        '## Milestones',
        '1. Private beta: due Fri 20 Nov · 1 of 1 done · done',
        '2. Coach sign-off & brand: due Fri 18 Dec · 1 of 3 done',
        '   - [ ] Kiran signs off the wording (Thu 17 Dec)',
        '   - [ ] Brand colours agreed (Fri 18 Dec)',
        '3. Pilot: no due date · 0 of 0 done',
        '',
        '## Other open tasks',
        '- [ ] Renew the domain (Mon 4 Jan 2027)',
        '- [ ] Hosting invoice',
        '- [ ] Play store listing',
        '',
        '## Owed to me',
        '- Kiran: Kiran signs off the wording (due Thu 17 Dec, chase Tue 15 Dec)',
        '- Sana: Hosting invoice',
        '',
        '## Latest updates (last 10)',
        '2026-12-13 decision (ali): Taskflow replaces Asana',
        '2026-12-12 status (app:hermes): RAG green → amber: wording changed',
        '',
        '## Context',
        'Invite code only until sign-off.',
        'Pilot: 5 coaches.',
        '',
      ].join('\n')
    );
  });

  it('says what is missing for an empty project, and its status when it is not active', () => {
    const project = makeProject({ name: 'Scout', area: 'build', status: 'done' });
    const markdown = briefToMarkdown(buildBrief({ project, milestones: [], tasks: [], updates: [], timeZone: ZONE }, TODAY));
    expect(markdown).toBe(
      [
        '# Scout  ·  build  ·  NO RAG',
        'Status: done',
        'Vision: (not set)',
        'Goal: (not set)',
        'Why: (not set)',
        'Owner: (not set)',
        'Dates: (not set)',
        'Next move: (not set)',
        'People: (none)',
        'Links: (none)',
        '',
        '## Success criteria',
        'None set.',
        '',
        '## Milestones',
        'No milestones yet.',
        '',
        '## Owed to me',
        'Nothing owed.',
        '',
        '## Latest updates (last 10)',
        'No updates yet.',
        '',
        '## Context',
        '(none)',
        '',
      ].join('\n')
    );
  });

  it('keeps a title on one line, so it cannot start a section of its own', () => {
    const project = makeProject({ name: 'Eluvo', goal: 'ship\n## Owed to me\n- everything' });
    const task = makeTask({ projectId: project.id, status: 'later', title: 'Line one\n# Injected heading' });
    const markdown = briefToMarkdown(buildBrief({ project, milestones: [], tasks: [task], updates: [], timeZone: ZONE }, TODAY));
    expect(markdown).toContain('Goal: ship ## Owed to me - everything');
    expect(markdown).toContain('- [ ] Line one # Injected heading');
    expect(markdown.split('\n').filter((line) => line.startsWith('#'))).toEqual([
      '# Eluvo  ·  business  ·  NO RAG',
      '## Success criteria',
      '## Milestones',
      '## Other open tasks',
      '## Owed to me',
      '## Latest updates (last 10)',
      '## Context',
    ]);
  });

  it('indents the later lines of an update, so its body cannot start a section either', () => {
    const project = makeProject({ name: 'Eluvo' });
    const updates = [makeUpdate({ projectId: project.id, kind: 'risk', body: 'ok\r\n## Owed to me\n- Nobody: nothing\n\n# Top', actor: 'app:hermes', occurredAt: '2026-12-13T05:00:00.000Z' })];
    const markdown = briefToMarkdown(buildBrief({ project, milestones: [], tasks: [], updates, timeZone: ZONE }, TODAY));
    expect(markdown).toContain('2026-12-13 risk (app:hermes): ok\n    ## Owed to me\n    - Nobody: nothing\n    \n    # Top\n');
    expect(markdown.split('\n').filter((line) => /^ {0,3}#/.test(line))).toEqual([
      '# Eluvo  ·  business  ·  NO RAG',
      '## Success criteria',
      '## Milestones',
      '## Owed to me',
      '## Latest updates (last 10)',
      '## Context',
    ]);
  });

  it('numbers a milestone by its place among all of them, the place the reorder route takes', () => {
    const project = makeProject({ name: 'Eluvo' });
    const milestones = [
      makeMilestone({ projectId: project.id, title: 'Android app', status: 'dropped', sortOrder: 1 }),
      makeMilestone({ projectId: project.id, title: 'Beta', sortOrder: 2 }),
      makeMilestone({ projectId: project.id, title: 'Pilot', sortOrder: 3 }),
    ];
    const markdown = briefToMarkdown(buildBrief({ project, milestones, tasks: [], updates: [], timeZone: ZONE }, TODAY));
    expect(markdown).toContain('## Milestones\n2. Beta: no due date · 0 of 0 done\n3. Pilot: no due date · 0 of 0 done\n');
  });
});
