import type { ProposalView } from '../shared/exec/accessSchemas';
import type { DeepWorkBlock, DayView, MustShip } from '../shared/exec/todaySchemas';
import type { Scoreboard } from '../shared/exec/reviewSchemas';
import type { Outcome, Project, ProjectSummary, Settings, Task, Week, WeekLookup, WeekView } from '../shared/exec/schemas';
import type { Milestone, Update } from '../shared/exec/projectSchemas';
import type { Event } from '../shared/exec/eventSchemas';
import type { Brief } from '../shared/exec/recordViews';
import type { PersonSummary } from '../shared/exec/peopleSchemas';
import type { Note } from '../shared/exec/noteSchemas';
import type { Goal, GoalProject } from '../shared/exec/goalSchemas';

export const SETTINGS: Settings = {
  timezone: 'Asia/Karachi',
  weekStartDay: 0,
  workDays: [1, 2, 3, 4, 5],
  deepWorkStart: '08:35',
  deepWorkMinutes: 90,
  shutdownTime: '17:00',
  officeStart: '08:15',
  officeEnd: '18:00',
  buildBlocks: [
    { weekday: 2, start: '06:30', minutes: 50 },
    { weekday: 4, start: '06:30', minutes: 50 },
    { weekday: 6, start: '09:00', minutes: 180 },
  ],
};

let counter = 0;

/** A captured task with every field set the way the server returns it. */
export function makeTask(overrides: Partial<Task> = {}): Task {
  counter += 1;
  const stamp = `2026-09-22T03:${String(counter).padStart(2, '0')}:00.000Z`;
  return {
    id: `00000000-0000-4000-8000-${String(counter).padStart(12, '0')}`,
    title: `Task ${counter}`,
    notes: '',
    context: 'work',
    status: 'inbox',
    projectId: null,
    outcomeId: null,
    mustShipId: null,
    milestoneId: null,
    scheduledDate: null,
    startDate: null,
    dueDate: null,
    ownerName: null,
    expectedOutput: null,
    followUpDate: null,
    askedBy: null,
    lastUpdate: '',
    lastUpdateAt: null,
    repeat: null,
    repeatedFrom: null,
    type: null,
    area: null,
    tags: [],
    rollCount: 0,
    rolledAt: null,
    capturedAt: stamp,
    processedAt: null,
    delegatedAt: null,
    closedAt: null,
    createdAt: stamp,
    updatedAt: stamp,
    ...overrides,
  };
}

export const WEEK_ID = '20000000-0000-4000-8000-000000000001';
const STAMP = '2026-09-20T03:00:00.000Z';

/** An outcome as the server returns it; slot 1 in the week of 20 Sep 2026 unless overridden. */
export function makeOutcome(overrides: Partial<Outcome> = {}): Outcome {
  counter += 1;
  return {
    id: `10000000-0000-4000-8000-${String(counter).padStart(12, '0')}`,
    weekId: WEEK_ID,
    slot: 1,
    title: `Outcome ${counter}`,
    description: '',
    category: 'office',
    definitionOfDone: 'It exists',
    targetDate: '2026-09-25',
    projectId: null,
    progress: 0,
    status: 'active',
    reviewGrade: null,
    reviewReason: null,
    reviewDisposition: null,
    rolledFromId: null,
    notes: '',
    closedAt: null,
    createdAt: STAMP,
    updatedAt: STAMP,
    ...overrides,
  };
}

export function makeWeekView(outcomes: Outcome[] = [], weekOverrides: Partial<Week> = {}): WeekView {
  return {
    week: { id: WEEK_ID, startDate: '2026-09-20', reviewedAt: null, reviewNotes: '', createdAt: STAMP, updatedAt: STAMP, ...weekOverrides },
    outcomes,
  };
}

export const makeLookup = (overrides: Partial<WeekLookup> = {}): WeekLookup => ({ current: null, previous: null, hasHistory: false, ...overrides });

/** The record fields of a project as the server returns them when none has been filled in. */
export const PROJECT_RECORD_DEFAULTS = {
  area: 'business',
  goal: '',
  why: '',
  rag: 'none',
  vision: '',
  successCriteria: [],
  ownerName: null,
  startDate: null,
  targetDate: null,
  nextMove: '',
  parentId: null,
  people: [],
  links: [],
  sortOrder: null,
} satisfies Partial<ProjectSummary>;

export function makeProjectSummary(overrides: Partial<ProjectSummary> = {}): ProjectSummary {
  counter += 1;
  return {
    id: `30000000-0000-4000-8000-${String(counter).padStart(12, '0')}`,
    name: `Project ${counter}`,
    context: 'work',
    status: 'active',
    notes: '',
    ...PROJECT_RECORD_DEFAULTS,
    createdAt: STAMP,
    updatedAt: STAMP,
    activeOutcomes: 0,
    openTasks: 0,
    mustShipCandidates: 0,
    ...overrides,
  };
}

/** A project as the record routes return it: no list counts. */
export function makeProject(overrides: Partial<Project> = {}): Project {
  const { activeOutcomes: _a, openTasks: _o, mustShipCandidates: _m, ...project } = makeProjectSummary();
  return { ...project, ...overrides };
}

/** A planned milestone with no dates, first in its project, unless overridden. */
export function makeMilestone(overrides: Partial<Milestone> = {}): Milestone {
  counter += 1;
  return {
    id: `60000000-0000-4000-8000-${String(counter).padStart(12, '0')}`,
    projectId: '30000000-0000-4000-8000-000000000000',
    title: `Milestone ${counter}`,
    definitionOfDone: '',
    startDate: null,
    dueDate: null,
    status: 'planned',
    kind: 'milestone',
    ownerName: null,
    decision: null,
    decisionNote: '',
    decidedAt: null,
    sortOrder: 1,
    closedAt: null,
    createdAt: STAMP,
    updatedAt: STAMP,
    ...overrides,
  };
}

/** A plain update written by Ali on 13 Dec 2026 (Karachi), unless overridden. */
export function makeUpdate(overrides: Partial<Update> = {}): Update {
  counter += 1;
  return {
    id: `70000000-0000-4000-8000-${String(counter).padStart(12, '0')}`,
    projectId: '30000000-0000-4000-8000-000000000000',
    milestoneId: null,
    taskId: null,
    kind: 'update',
    body: `Update ${counter}`,
    actor: 'ali',
    occurredAt: '2026-12-13T05:00:00.000Z',
    createdAt: '2026-12-13T05:00:00.000Z',
    updatedAt: '2026-12-13T05:00:00.000Z',
    ...overrides,
  };
}

/** A task status change recorded on 13 Dec 2026, unless overridden. */
export function makeEvent(overrides: Partial<Event> = {}): Event {
  counter += 1;
  return {
    id: `80000000-0000-4000-8000-${String(counter).padStart(12, '0')}`,
    writeId: `write-${counter}`,
    entityType: 'task',
    entityId: '00000000-0000-4000-8000-000000000000',
    projectId: null,
    kind: 'status_changed',
    before: { status: 'inbox' },
    after: { status: 'later' },
    actor: 'ali',
    reason: '',
    undoes: null,
    occurredAt: '2026-12-13T05:00:00.000Z',
    ...overrides,
  };
}

/** An empty brief for a project, read on 13 Dec 2026, unless overridden. */
export function makeBrief(overrides: Partial<Brief> = {}): Brief {
  const project = overrides.project ?? makeProject();
  return { today: '2026-12-13', project, milestones: [], otherTasks: [], owedToMe: [], updates: [], context: project.notes, linkedNotes: [], goals: [], ...overrides };
}

/** A work Must Ship for Tuesday 29 Sep 2026, planned, unless overridden. */
export function makeMustShip(overrides: Partial<MustShip> = {}): MustShip {
  counter += 1;
  return {
    id: `40000000-0000-4000-8000-${String(counter).padStart(12, '0')}`,
    title: `Must Ship ${counter}`,
    definitionOfDone: '',
    context: 'work',
    date: '2026-09-29',
    outcomeId: null,
    projectId: null,
    status: 'planned',
    blockerWhat: null,
    blockerOwner: null,
    blockerNextAction: null,
    notes: '',
    rolledFromId: null,
    rollCount: 0,
    closedAt: null,
    createdAt: STAMP,
    updatedAt: STAMP,
    ...overrides,
  };
}

/** An empty Tuesday 29 Sep 2026 as GET /days/:date returns it. */
export const makeDayView = (overrides: Partial<DayView> = {}): DayView => ({
  date: '2026-09-29',
  day: null,
  week: null,
  hasHistory: false,
  mustShip: null,
  buildMustShip: null,
  secondaries: [],
  waiting: [],
  blocks: [],
  inboxCount: 0,
  ...overrides,
});

/** An unstarted work block for Tuesday 29 Sep 2026, 08:35 for 90 minutes, unless overridden. */
export function makeBlock(overrides: Partial<DeepWorkBlock> = {}): DeepWorkBlock {
  counter += 1;
  return {
    id: `50000000-0000-4000-8000-${String(counter).padStart(12, '0')}`,
    date: '2026-09-29',
    context: 'work',
    plannedStart: '08:35',
    plannedMinutes: 90,
    outcomeId: null,
    mustShipId: null,
    startedAt: null,
    endedAt: null,
    pausedSeconds: 0,
    pauseStartedAt: null,
    result: null,
    notes: '',
    createdAt: STAMP,
    updatedAt: STAMP,
    ...overrides,
  };
}

/** The numbers of the week of 20 Sep 2026, all zero and a strip with no Must Ships, unless overridden. */
export const makeScoreboard = (overrides: Partial<Scoreboard> = {}): Scoreboard => ({
  weekId: WEEK_ID,
  startDate: '2026-09-20',
  reviewedAt: null,
  outcomes: { shipped: 0, total: 0 },
  mustShips: { shipped: 0, total: 0 },
  deepWorkMinutes: 0,
  rolledForward: 0,
  killed: 0,
  delegated: 0,
  strip: ['2026-09-21', '2026-09-22', '2026-09-23', '2026-09-24', '2026-09-25'].map((date) => ({ date, status: null })),
  ...overrides,
});

/** A person as the list returns them: no aliases, nothing open, unless overridden. */
export function makePerson(overrides: Partial<PersonSummary> = {}): PersonSummary {
  counter += 1;
  return {
    id: `a0000000-0000-4000-8000-${String(counter).padStart(12, '0')}`,
    name: `Person ${counter}`,
    aliases: [],
    org: '',
    role: '',
    notes: '',
    createdAt: STAMP,
    updatedAt: STAMP,
    openAsks: 0,
    openWaiting: 0,
    ...overrides,
  };
}

/** A decision note with no body, date or links, unless overridden. */
export function makeNote(overrides: Partial<Note> = {}): Note {
  counter += 1;
  return {
    id: `b0000000-0000-4000-8000-${String(counter).padStart(12, '0')}`,
    kind: 'decision',
    title: `Note ${counter}`,
    body: '',
    date: null,
    links: [],
    createdAt: STAMP,
    updatedAt: STAMP,
    ...overrides,
  };
}

/** A project as a goal lists it: active, with nothing in it yet, unless overridden. */
export function makeGoalProject(overrides: Partial<GoalProject> = {}): GoalProject {
  counter += 1;
  return {
    id: `30000000-0000-4000-8000-${String(counter).padStart(12, '0')}`,
    name: `Project ${counter}`,
    status: 'active',
    rag: 'none',
    progress: { percent: 0, basis: 'nothing', done: 0, total: 0 },
    ...overrides,
  };
}

/** A business goal with no status, no period and no project, counted from its projects, unless overridden. */
export function makeGoal(overrides: Partial<Goal> = {}): Goal {
  counter += 1;
  return {
    id: `c0000000-0000-4000-8000-${String(counter).padStart(12, '0')}`,
    title: `Goal ${counter}`,
    why: '',
    area: 'business',
    periodStart: null,
    periodEnd: null,
    status: 'none',
    progressMode: 'projects',
    manualPercent: 0,
    percent: 0,
    projects: [],
    createdAt: STAMP,
    updatedAt: STAMP,
    ...overrides,
  };
}

let proposals = 0;
export function makeProposal(overrides: Partial<ProposalView> = {}): ProposalView {
  proposals += 1;
  return {
    id: `90000000-0000-4000-8000-${String(proposals).padStart(12, '0')}`,
    actor: 'app:hermes',
    summary: 'Close task “Sign off the wording”',
    reason: 'Kiran replied on WhatsApp',
    request: { method: 'PATCH', path: '/tasks/abc', body: { status: 'done' } },
    status: 'pending',
    result: null,
    decisionReason: '',
    createdAt: '2026-12-13T05:32:00.000Z',
    decidedAt: null,
    target: 'task “Sign off the wording”',
    changes: [{ field: 'status', before: 'waiting', after: 'done' }],
    ...overrides,
  };
}
