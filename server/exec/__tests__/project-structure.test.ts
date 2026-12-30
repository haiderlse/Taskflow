import { describe, it, expect, beforeEach } from 'vitest';
import type Database from 'better-sqlite3';
import { prepareExecDb } from '../db/prepare';
import { createProject, getProject, patchProject } from '../projects/store';
import { createMilestone, getMilestone, patchMilestone } from '../milestones/store';
import { listEvents } from '../events/store';
import { undoEvent } from '../events/undo';
import { loadBrief, loadGantt, loadPortfolio } from '../portfolio/store';
import { briefToMarkdown } from '../../../src/shared/exec/brief';
import { milestoneCreateSchema, milestonePatchSchema } from '../../../src/shared/exec/projectSchemas';
import { projectCreateSchema, projectPatchSchema } from '../../../src/shared/exec/schemas';

const T0 = '2026-12-29T03:00:00.000Z';
const T1 = '2026-12-29T04:00:00.000Z';
const T2 = '2026-12-29T05:00:00.000Z';
const TODAY = '2026-12-29';

let db: Database.Database;
let projectId: string;

const add = (title: string, extra: Record<string, unknown> = {}) => createMilestone(db, projectId, milestoneCreateSchema.parse({ title, ...extra }), T0)!;
const change = (id: string, patch: Record<string, unknown>, at = T1) => patchMilestone(db, id, milestonePatchSchema.parse(patch), at)!;
const latest = (entityId: string) => listEvents(db, { entityId })[0];

beforeEach(() => {
  db = prepareExecDb(':memory:');
  projectId = createProject(db, projectCreateSchema.parse({ name: 'Open the shop', context: 'work' }), T0).id;
});

describe('what a project is run by', () => {
  it('starts with nothing set', () => {
    expect(getProject(db, projectId)).toMatchObject({ vision: '', successCriteria: [], ownerName: null, startDate: null, targetDate: null });
  });

  it('keeps the vision, the success criteria, the owner and the dates, and logs them', () => {
    const patch = projectPatchSchema.parse({ vision: 'A shop people trust', successCriteria: [{ text: '100 orders a day' }, { text: 'Licence held', met: true }], ownerName: ' Sara ', startDate: '2027-01-01', targetDate: '2027-03-31' });
    expect(patchProject(db, projectId, patch, T1)).toMatchObject({
      vision: 'A shop people trust',
      successCriteria: [{ text: '100 orders a day', met: false }, { text: 'Licence held', met: true }],
      ownerName: 'Sara',
      startDate: '2027-01-01',
      targetDate: '2027-03-31',
    });
    expect(listEvents(db, { entityId: projectId }).map((event) => event.kind)).toEqual(['due_set', 'changed', 'created']);
  });

  it('refuses a start after the target, across two changes as well', () => {
    expect(projectCreateSchema.safeParse({ name: 'x', context: 'work', startDate: '2027-02-01', targetDate: '2027-01-01' }).success).toBe(false);
    patchProject(db, projectId, { targetDate: '2027-01-31' }, T1);
    expect(() => patchProject(db, projectId, { startDate: '2027-02-01' }, T2)).toThrow(/must not be after/);
  });

  it('will not undo a date into the wrong order', () => {
    patchProject(db, projectId, { startDate: '2027-01-01', targetDate: '2027-01-10' }, T1);
    patchProject(db, projectId, { targetDate: '2027-03-01' }, T1);
    const moved = latest(projectId);
    patchProject(db, projectId, { startDate: '2027-02-01' }, T2);
    expect(() => undoEvent(db, moved.id, T2)).toThrow(/after its target/);
  });
});

describe('gates', () => {
  it('leaves an ordinary milestone as it was, and refuses it a decision', () => {
    const milestone = add('Fit-out');
    expect(milestone).toMatchObject({ kind: 'milestone', ownerName: null, decision: null, decisionNote: '', decidedAt: null });
    expect(() => change(milestone.id, { decision: 'go' })).toThrow(/only a gate/i);
    expect(change(milestone.id, { ownerName: 'Umair' }).ownerName).toBe('Umair');
  });

  it('is closed by go or stop, with the note and the moment', () => {
    const gate = add('Sign the lease?', { kind: 'gate', dueDate: '2027-01-15' });
    expect(change(gate.id, { decision: 'go', decisionNote: 'Rent agreed' })).toMatchObject({ status: 'done', decision: 'go', decisionNote: 'Rent agreed', decidedAt: T1, closedAt: T1 });
    expect(change(gate.id, { decision: 'stop' }, T2)).toMatchObject({ status: 'done', decision: 'stop', decisionNote: '', decidedAt: T2 });
  });

  it('stays open on hold, and is undecided again when it is reopened', () => {
    const gate = add('Sign the lease?', { kind: 'gate', status: 'active' });
    expect(change(gate.id, { decision: 'hold', decisionNote: 'Rent still high' })).toMatchObject({ status: 'active', decision: 'hold', closedAt: null });
    change(gate.id, { decision: 'go' });
    expect(change(gate.id, { status: 'active' }, T2)).toMatchObject({ status: 'active', decision: null, decisionNote: '', decidedAt: null, closedAt: null });
  });

  it('cannot be done without a decision, nor open with one', () => {
    expect(milestoneCreateSchema.safeParse({ title: 'x', kind: 'gate', status: 'done' }).success).toBe(false);
    const gate = add('Sign the lease?', { kind: 'gate' });
    expect(() => change(gate.id, { status: 'done' })).toThrow(/go or stop/);
    expect(() => change(gate.id, { decision: 'go', status: 'active' })).toThrow(/go or stop/);
    const done = add('Fit-out', { status: 'done' });
    expect(() => change(done.id, { kind: 'gate' })).toThrow(/go or stop/);
  });

  it('loses its decision when it becomes a milestone', () => {
    const gate = add('Sign the lease?', { kind: 'gate' });
    change(gate.id, { decision: 'hold', decisionNote: 'Later' });
    expect(change(gate.id, { kind: 'milestone' }, T2)).toMatchObject({ kind: 'milestone', decision: null, decisionNote: '', decidedAt: null });
  });

  it('puts the whole decision back with one undo', () => {
    const gate = add('Sign the lease?', { kind: 'gate' });
    change(gate.id, { decision: 'go', decisionNote: 'Rent agreed' });
    undoEvent(db, latest(gate.id).id, T2);
    expect(getMilestone(db, gate.id)).toMatchObject({ status: 'planned', decision: null, decisionNote: '', decidedAt: null, closedAt: null });
  });
});

describe('where it shows', () => {
  it('is in the brief, as data and as markdown', () => {
    patchProject(db, projectId, { vision: 'A shop people trust', successCriteria: [{ text: '100 orders a day', met: false }, { text: 'Licence held', met: true }], ownerName: 'Sara', targetDate: '2027-03-31' }, T1);
    add('Sign the lease?', { kind: 'gate', dueDate: '2027-01-15', ownerName: 'Umair' });
    const brief = loadBrief(db, projectId, TODAY)!;
    expect(brief.milestones[0].milestone.kind).toBe('gate');
    const text = briefToMarkdown(brief);
    expect(text).toContain('Vision: A shop people trust');
    expect(text).toContain('Owner: Sara');
    expect(text).toContain('Dates: target Wed 31 Mar 2027');
    expect(text).toContain('## Success criteria\n- [ ] 100 orders a day\n- [x] Licence held');
    expect(text).toContain('1. GATE Sign the lease?: due Fri 15 Jan 2027 · not decided · owner Umair');
  });

  it('gives the portfolio the next gate, how many milestones are done and what is still to set', () => {
    add('Fit-out', { status: 'done' });
    add('Sign the lease?', { kind: 'gate', dueDate: '2027-01-15' });
    add('Old idea', { status: 'dropped' });
    const card = loadPortfolio(db, TODAY).areas[0].cards[0];
    expect(card.nextGate?.title).toBe('Sign the lease?');
    expect(card.milestones).toEqual({ done: 1, total: 2 });
    expect(card.gaps).toEqual(['vision', 'goal', 'success criteria', 'owner', 'target date']);
  });

  it('gives the Gantt chart the dates of the project', () => {
    patchProject(db, projectId, { startDate: '2027-01-01', targetDate: '2027-03-31' }, T1);
    expect(loadGantt(db, projectId, TODAY)).toMatchObject({ startDate: '2027-01-01', targetDate: '2027-03-31' });
  });
});
