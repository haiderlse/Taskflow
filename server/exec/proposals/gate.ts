import { describeRepeat } from '../../../src/shared/exec/repeat';
import { taskPatchSchema, taskRollSchema, projectPatchSchema } from '../../../src/shared/exec/schemas';
import { milestonePatchSchema, milestoneReorderSchema, taskChaseSchema, taskReceiveSchema, updatePatchSchema } from '../../../src/shared/exec/projectSchemas';
import type { Project, Task } from '../../../src/shared/exec/schemas';
import type { Milestone, Update } from '../../../src/shared/exec/projectSchemas';
import type { EntityType, Event } from '../../../src/shared/exec/eventSchemas';
import type { ProposalChange } from '../../../src/shared/exec/accessSchemas';
import { taskDependencyCreateSchema } from '../../../src/shared/exec/dependencySchemas';
import { personPatchSchema, personUpsertSchema, type PersonRecord } from '../../../src/shared/exec/peopleSchemas';
import { upsertPatch } from '../../../src/shared/exec/people';
import { linkKey, noteLinkSchema, notePatchSchema, type Note } from '../../../src/shared/exec/noteSchemas';
import { GOAL_ENDED, GOAL_STATUS_LABELS, goalCreateSchema, goalPatchSchema, goalProjectLinkSchema, type Goal, type GoalStatus } from '../../../src/shared/exec/goalSchemas';

/**
 * What a key with the `propose` scope may do at once, and what waits for Ali.
 *
 * At once: capture an ask, create a project, milestone, task, person, note or goal, add an update
 * (to a project's log, or the one line of latest news on any task), chase, and change
 * an item the same key created in the last 24 hours ("its own fresh items"),
 * which is how it files a new task and gives it a first due date.
 *
 * Waits for Ali on an item the key did not just create: any change at all
 * (making a task wait on another, or stop waiting, included), named by its sensitive part (a due date, a milestone's dates or status, a
 * project's RAG, goal or status). A person the key did not just add is changed
 * the same way, by a patch or by an upsert that finds them; so is a note, its
 * links included, and a goal with the projects linked to it.
 *
 * Waits for Ali always, the key's own items included: closing or killing a
 * task, tying a task to a weekly outcome, a Must Ship or a day, deleting,
 * marking received, undoing, and ending a goal (achieved or dropped), which
 * includes adding one that is already ended, and deciding a gate.
 *
 * Anything outside the project record (weeks, Must Ships, settings, deep work)
 * is refused: those are Ali's own commitments.
 */

export type GateRequest = { method: string; path: string; body: unknown };

/** How the gate reads the record. Passed in, so the rules are a pure function of what they are shown. */
export type Lookup = {
  task: (id: string) => Task | null;
  project: (id: string) => Project | null;
  milestone: (id: string) => Milestone | null;
  update: (id: string) => Update | null;
  person: (id: string) => PersonRecord | null;
  note: (id: string) => Note | null;
  goal: (id: string) => Goal | null;
  /** Whoever goes by this name, as a name or an alias. */
  personNamed: (name: string) => PersonRecord | null;
  event: (id: string) => Event | null;
  /** True when the caller created this item less than 24 hours ago. */
  ownFresh: (type: EntityType, id: string) => boolean;
};

export type Verdict =
  | { kind: 'direct' }
  | { kind: 'propose'; summary: string }
  | { kind: 'forbidden'; message: string }
  | { kind: 'missing'; what: EntityType | 'event' };

/** What a stored request is about and what it would change, for Ali to read before deciding. */
export type Preview = { target: string | null; changes: ProposalChange[] };

const DIRECT: Verdict = { kind: 'direct' };
const propose = (summary: string): Verdict => ({ kind: 'propose', summary });
const quote = (text: string): string => `“${text}”`;
const shown = (value: unknown): string => (value === null || value === undefined || value === '' ? 'none' : String(value));
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

type Row = Record<string, unknown>;

/** The fields of `body` that differ from the row as it is now. */
function changesOf(body: Row, row: Row): ProposalChange[] {
  return Object.keys(body)
    .filter((field) => !same(body[field], row[field]))
    .map((field) => ({ field, before: row[field] ?? null, after: body[field] ?? null }));
}

const fromTo = (change: ProposalChange): string => `from ${shown(change.before)} to ${shown(change.after)}`;
const list = (changes: ProposalChange[]): string => changes.map((change) => change.field).join(', ');

type Subject = { type: EntityType; id: string; label: string; row: Row };

function subjectOf(type: EntityType, id: string, lookup: Lookup): Subject | null {
  if (type === 'task') {
    const task = lookup.task(id);
    return task && { type, id, label: `task ${quote(task.title)}`, row: task };
  }
  if (type === 'project') {
    const project = lookup.project(id);
    return project && { type, id, label: `project ${quote(project.name)}`, row: project };
  }
  if (type === 'milestone') {
    const milestone = lookup.milestone(id);
    return milestone && { type, id, label: `${milestone.kind} ${quote(milestone.title)}`, row: milestone };
  }
  if (type === 'person') {
    const person = lookup.person(id);
    return person && { type, id, label: `person ${quote(person.name)}`, row: person };
  }
  if (type === 'note') {
    const note = lookup.note(id);
    return note && { type, id, label: `note ${quote(note.title)}`, row: note };
  }
  if (type === 'goal') {
    const goal = lookup.goal(id);
    return goal && { type, id, label: `goal ${quote(goal.title)}`, row: goal };
  }
  const update = lookup.update(id);
  return update && { type, id, label: `an update of ${update.occurredAt.slice(0, 10)}`, row: update };
}

type Parsed = { changes: ProposalChange[]; summary: (subject: Subject, changes: ProposalChange[], own: boolean) => string | null };

/** One gated route: which item it is about, how its body is read, and when it needs Ali. A null summary means "do it now". */
type Rule = {
  method: string;
  pattern: RegExp;
  type: EntityType;
  /** `params` are the path's further ids, after the subject's own. */
  read: (body: unknown, subject: Subject, params: string[], lookup: Lookup) => Parsed;
};

const always = (text: (subject: Subject, changes: ProposalChange[]) => string): Parsed['summary'] => (subject, changes) => text(subject, changes);

type Wording = (change: ProposalChange) => string | null;

const sentence = (parts: string[]): string | null => {
  const text = parts.join('; ');
  return text === '' ? null : text.charAt(0).toUpperCase() + text.slice(1);
};

/**
 * The parts of a change that wait for Ali, in words. `firm` names what waits
 * whoever made the item; `sensitive` and every other field wait only on an item
 * that is not the caller's own.
 */
function summarise(subject: Subject, changes: ProposalChange[], own: boolean, sensitive: Wording, firm: Wording = () => null): string | null {
  const parts = changes.map((change) => firm(change) ?? (own ? null : sensitive(change)));
  const named = parts.filter((part): part is string => part !== null);
  if (own) return sentence(named);
  const rest = changes.filter((_change, index) => parts[index] === null);
  return sentence([...named, ...(rest.length > 0 ? [`change ${list(rest)} of ${subject.label}`] : [])]);
}

/**
 * Closing or killing a task is Ali's call, and a task's ties to the week (its
 * outcome, its Must Ship, its day) are his commitments: these wait even on a
 * task the key has just created.
 */
function firmTaskChange(s: Subject, change: ProposalChange): string | null {
  const tie = (to: string) => (change.after === null ? `unlink ${s.label} from its ${to}` : `link ${s.label} to a ${to}`);
  if (change.field === 'status' && change.after === 'done') return `close ${s.label}`;
  if (change.field === 'status' && change.after === 'killed') return `kill ${s.label}`;
  if (change.field === 'outcomeId') return tie('weekly outcome');
  if (change.field === 'mustShipId') return tie('Must Ship');
  if (change.field === 'scheduledDate') return `schedule ${s.label} ${fromTo(change)}`;
  return null;
}

/** A rule in words, and the due date the server will add when the task has none: Ali approves both. */
function repeatChange(s: Subject, change: ProposalChange): string | null {
  if (change.field !== 'repeat') return null;
  if (typeof change.after !== 'string') return `stop ${s.label} repeating`;
  const words = describeRepeat(change.after);
  const firstDay = s.row.dueDate == null ? ', due from the first day that names' : '';
  return `make ${s.label} repeat ${words.charAt(0).toLowerCase()}${words.slice(1)}${firstDay}`;
}

/** Ending a goal is Ali's call: it waits even on a goal the key has just added. */
function firmGoalChange(s: Subject, change: ProposalChange): string | null {
  if (change.field === 'status' && change.after === 'achieved') return `mark ${s.label} as achieved`;
  if (change.field === 'status' && change.after === 'dropped') return `drop ${s.label}`;
  return null;
}

/**
 * Deciding a gate is Ali's: it waits even on a gate the key has just added, and
 * so does every other way to undo or reword a decision he has made (a new
 * status, a new note), and turning a gate into a milestone that needs none.
 */
function firmGateChange(s: Subject, change: ProposalChange): string | null {
  if (s.row.kind !== 'gate') return change.field === 'decision' ? `decide ${shown(change.after)} on ${s.label}` : null;
  if (change.field === 'decision') return change.after === null ? `take back the decision on ${s.label}` : `decide ${shown(change.after)} on ${s.label}`;
  if (change.field === 'kind') return `turn ${s.label} into a ${shown(change.after)}`;
  if (s.row.decision === null) return null;
  if (change.field === 'status') return `set ${s.label} to ${shown(change.after)}, which was decided ${shown(s.row.decision)}`;
  return change.field === 'decisionNote' ? `reword the decision on ${s.label}` : null;
}

/** What a goal's standing and its progress are is his to say on a goal the key did not just add. */
function sensitiveGoalChange(s: Subject, change: ProposalChange): string | null {
  if (change.field === 'status') return `set ${s.label} to ${GOAL_STATUS_LABELS[change.after as GoalStatus].toLowerCase()}`;
  if (change.field === 'manualPercent') return `set the progress of ${s.label} ${fromTo(change)}`;
  if (change.field === 'progressMode') return `count the progress of ${s.label} ${change.after === 'manual' ? 'by hand' : 'from its projects'}`;
  return null;
}

const projectLabel = (id: string, lookup: Lookup): string => subjectOf('project', id, lookup)?.label ?? 'a project';

const RULES: Rule[] = [
  {
    method: 'PATCH',
    pattern: /^\/tasks\/([^/]+)$/,
    type: 'task',
    read: (body, subject) => ({
      changes: changesOf(taskPatchSchema.parse(body), subject.row),
      summary: (s, changes, own) =>
        summarise(
          s,
          changes,
          own,
          (change) => {
            if (change.field === 'startDate') return `move the start of ${s.label} ${fromTo(change)}`;
            return change.field === 'dueDate' ? `move the due date of ${s.label} ${fromTo(change)}` : repeatChange(s, change);
          },
          (change) => firmTaskChange(s, change)
        ),
    }),
  },
  {
    method: 'POST',
    pattern: /^\/tasks\/([^/]+)\/chase$/,
    type: 'task',
    read: (body, subject) => {
      const { note: _note, ...dates } = taskChaseSchema.parse(body);
      return {
        changes: changesOf(dates, subject.row),
        // Chasing is the app's job; only a revised due date is Ali's call.
        summary: (s, changes, own) => {
          const due = changes.find((change) => change.field === 'dueDate');
          return due && !own ? `Chase ${s.label} and move its due date ${fromTo(due)}` : null;
        },
      };
    },
  },
  {
    method: 'POST',
    pattern: /^\/tasks\/([^/]+)\/receive$/,
    type: 'task',
    read: (body, subject) => {
      taskReceiveSchema.parse(body ?? {});
      return { changes: changesOf({ status: 'done' }, subject.row), summary: always((s) => `Mark ${s.label} as received, which closes it`) };
    },
  },
  {
    method: 'POST',
    pattern: /^\/tasks\/([^/]+)\/roll$/,
    type: 'task',
    read: (body, subject) => {
      const { date } = taskRollSchema.parse(body);
      return {
        changes: changesOf({ scheduledDate: date }, subject.row),
        summary: always((s) => `Move ${s.label} to ${date}`),
      };
    },
  },
  {
    method: 'DELETE',
    pattern: /^\/tasks\/([^/]+)$/,
    type: 'task',
    read: () => ({ changes: [], summary: always((s) => `Delete ${s.label}`) }),
  },
  {
    method: 'POST',
    pattern: /^\/tasks\/([^/]+)\/dependencies$/,
    type: 'task',
    read: (body, _subject, _params, lookup) => {
      const { blockedBy } = taskDependencyCreateSchema.parse(body);
      const blocker = lookup.task(blockedBy);
      return {
        changes: [{ field: 'blockedBy', before: null, after: blockedBy }],
        summary: (s, _changes, own) => (own ? null : `Make ${s.label} wait on ${blocker ? `task ${quote(blocker.title)}` : 'another task'}`),
      };
    },
  },
  {
    method: 'DELETE',
    pattern: /^\/tasks\/([^/]+)\/dependencies\/([^/]+)$/,
    type: 'task',
    read: (_body, _subject, params, lookup) => {
      const blocker = lookup.task(params[0] ?? '');
      return {
        changes: [{ field: 'blockedBy', before: params[0] ?? null, after: null }],
        summary: (s, _changes, own) => (own ? null : `Stop ${s.label} waiting on ${blocker ? `task ${quote(blocker.title)}` : 'another task'}`),
      };
    },
  },
  {
    method: 'PATCH',
    pattern: /^\/milestones\/([^/]+)$/,
    type: 'milestone',
    read: (body, subject) => ({
      changes: changesOf(milestonePatchSchema.parse(body), subject.row),
      summary: (s, changes, own) =>
        summarise(s, changes, own, (change) => {
          if (change.field === 'status') return `set ${s.label} to ${shown(change.after)}`;
          if (change.field === 'startDate') return `move the start of ${s.label} ${fromTo(change)}`;
          if (change.field === 'dueDate') return `move the due date of ${s.label} ${fromTo(change)}`;
          return null;
        }, (change) => firmGateChange(s, change)),
    }),
  },
  {
    method: 'POST',
    pattern: /^\/milestones\/([^/]+)\/reorder$/,
    type: 'milestone',
    read: (body) => {
      const { position } = milestoneReorderSchema.parse(body);
      return { changes: [{ field: 'position', before: null, after: position }], summary: (s, _changes, own) => (own ? null : `Move ${s.label} to position ${position}`) };
    },
  },
  {
    method: 'DELETE',
    pattern: /^\/milestones\/([^/]+)$/,
    type: 'milestone',
    read: () => ({ changes: [], summary: always((s) => `Delete ${s.label}; its tasks stay in the project`) }),
  },
  {
    method: 'PATCH',
    pattern: /^\/projects\/([^/]+)$/,
    type: 'project',
    read: (body, subject) => ({
      changes: changesOf(projectPatchSchema.parse(body), subject.row),
      summary: (s, changes, own) =>
        summarise(s, changes, own, (change) => {
          if (change.field === 'rag') return `change the RAG of ${s.label} ${fromTo(change)}`;
          if (change.field === 'status') return `set ${s.label} to ${shown(change.after)}`;
          if (change.field === 'goal') return `change the goal of ${s.label}`;
          if (change.field === 'targetDate') return `move the target date of ${s.label} ${fromTo(change)}`;
          return null;
        }),
    }),
  },
  {
    method: 'PATCH',
    pattern: /^\/updates\/([^/]+)$/,
    type: 'update',
    read: (body, subject) => ({
      changes: changesOf(updatePatchSchema.parse(body), subject.row),
      summary: (s, changes, own) => summarise(s, changes, own, () => null),
    }),
  },
  {
    method: 'PATCH',
    pattern: /^\/people\/([^/]+)$/,
    type: 'person',
    read: (body, subject) => ({
      changes: changesOf(personPatchSchema.parse(body), subject.row),
      summary: (s, changes, own) => summarise(s, changes, own, () => null),
    }),
  },
  {
    method: 'PATCH',
    pattern: /^\/notes\/([^/]+)$/,
    type: 'note',
    read: (body, subject) => ({
      changes: changesOf(notePatchSchema.parse(body), subject.row),
      summary: (s, changes, own) => summarise(s, changes, own, () => null),
    }),
  },
  {
    method: 'POST',
    pattern: /^\/notes\/([^/]+)\/links$/,
    type: 'note',
    read: (body, _subject, _params, lookup) => {
      const link = noteLinkSchema.parse(body);
      const to = subjectOf(link.entityType, link.entityId, lookup)?.label ?? `a ${link.entityType}`;
      return { changes: [{ field: 'links', before: null, after: linkKey(link) }], summary: (s, _changes, own) => (own ? null : `Link ${s.label} to ${to}`) };
    },
  },
  {
    method: 'DELETE',
    pattern: /^\/notes\/([^/]+)\/links\/([^/]+)\/([^/]+)$/,
    type: 'note',
    read: (_body, _subject, params, lookup) => {
      const link = noteLinkSchema.parse({ entityType: params[0], entityId: params[1] });
      const from = subjectOf(link.entityType, link.entityId, lookup)?.label ?? `a ${link.entityType}`;
      return { changes: [{ field: 'links', before: linkKey(link), after: null }], summary: (s, _changes, own) => (own ? null : `Unlink ${s.label} from ${from}`) };
    },
  },
  {
    method: 'PATCH',
    pattern: /^\/goals\/([^/]+)$/,
    type: 'goal',
    read: (body, subject) => ({
      changes: changesOf(goalPatchSchema.parse(body), subject.row),
      summary: (s, changes, own) => summarise(s, changes, own, (change) => sensitiveGoalChange(s, change), (change) => firmGoalChange(s, change)),
    }),
  },
  {
    method: 'POST',
    pattern: /^\/goals\/([^/]+)\/projects$/,
    type: 'goal',
    read: (body, _subject, _params, lookup) => {
      const { projectId } = goalProjectLinkSchema.parse(body);
      return { changes: [{ field: 'projects', before: null, after: projectId }], summary: (s, _changes, own) => (own ? null : `Link ${s.label} to ${projectLabel(projectId, lookup)}`) };
    },
  },
  {
    method: 'DELETE',
    pattern: /^\/goals\/([^/]+)\/projects\/([^/]+)$/,
    type: 'goal',
    read: (_body, _subject, params, lookup) => {
      const { projectId } = goalProjectLinkSchema.parse({ projectId: params[0] });
      return { changes: [{ field: 'projects', before: projectId, after: null }], summary: (s, _changes, own) => (own ? null : `Unlink ${s.label} from ${projectLabel(projectId, lookup)}`) };
    },
  },
];

/** Creating is always the app's to do; the item it creates is then its own for a day. */
const CREATES: { method: string; pattern: RegExp; under?: EntityType }[] = [
  { method: 'POST', pattern: /^\/projects$/ },
  { method: 'POST', pattern: /^\/tasks$/ },
  { method: 'POST', pattern: /^\/people$/ },
  { method: 'POST', pattern: /^\/notes$/ },
  { method: 'POST', pattern: /^\/goals$/ },
  // Capture only ever makes an inbox item, and news on a task is the app's to report.
  { method: 'POST', pattern: /^\/capture$/ },
  { method: 'POST', pattern: /^\/capture\/text$/ },
  { method: 'POST', pattern: /^\/tasks\/([^/]+)\/updates$/, under: 'task' },
  { method: 'POST', pattern: /^\/projects\/([^/]+)\/milestones$/, under: 'project' },
  { method: 'POST', pattern: /^\/projects\/([^/]+)\/updates$/, under: 'project' },
];

const UNDO = /^\/events\/([^/]+)\/undo$/;
const NEW_GOAL = /^\/goals$/;

/**
 * Adding a goal is the app's to do, but ending one is Ali's call, so a goal
 * that would be born achieved or dropped waits like the change would. Null
 * when the request is not that; a body the route would refuse throws here.
 */
function endedGoalCreate(request: GateRequest): string | null {
  if (request.method !== 'POST' || !NEW_GOAL.test(clean(request.path))) return null;
  const goal = goalCreateSchema.parse(request.body);
  return GOAL_ENDED.includes(goal.status) ? `Add goal ${quote(goal.title)} as already ${goal.status}` : null;
}
const UPSERT = /^\/people\/upsert$/;

const clean = (path: string): string => (path.length > 1 ? path.replace(/\/+$/, '') : path);

function findRule(request: GateRequest): { rule: Rule; id: string; params: string[] } | null {
  const path = clean(request.path);
  for (const rule of RULES) {
    const match = rule.method === request.method ? rule.pattern.exec(path) : null;
    if (match) return { rule, id: match[1], params: match.slice(2) };
  }
  return null;
}

function undoSubject(request: GateRequest, lookup: Lookup): { event: Event; subject: Subject | null } | null {
  const match = request.method === 'POST' ? UNDO.exec(clean(request.path)) : null;
  const event = match ? lookup.event(match[1]) : null;
  return event ? { event, subject: subjectOf(event.entityType, event.entityId, lookup) } : null;
}

/**
 * An upsert names its person in the body, not the path. Null when the request
 * is not one; no subject when nobody goes by the name, so it is a creation.
 */
function readUpsert(request: GateRequest, lookup: Lookup): { subject: Subject | null; changes: ProposalChange[] } | null {
  if (request.method !== 'POST' || !UPSERT.test(clean(request.path))) return null;
  const input = personUpsertSchema.parse(request.body);
  const person = lookup.personNamed(input.name);
  if (!person) return { subject: null, changes: [] };
  return { subject: subjectOf('person', person.id, lookup), changes: changesOf(upsertPatch(person, input), person) };
}

const undoChanges = (event: Event): ProposalChange[] =>
  Object.keys(event.before ?? {}).map((field) => ({ field, before: event.after?.[field] ?? null, after: event.before?.[field] ?? null }));

/**
 * The verdict on a write from a `propose` key. A body the route would refuse is
 * refused here too (the schema throws), so nothing invalid is ever queued for Ali.
 */
export function judge(request: GateRequest, lookup: Lookup): Verdict {
  const path = clean(request.path);
  const ended = endedGoalCreate(request);
  if (ended !== null) return propose(ended);
  if (CREATES.some((create) => create.method === request.method && create.pattern.test(path))) return DIRECT;

  if (request.method === 'POST' && UNDO.test(path)) {
    const undo = undoSubject(request, lookup);
    if (!undo) return { kind: 'missing', what: 'event' };
    return propose(`Undo a change to ${undo.subject?.label ?? `a deleted ${undo.event.entityType}`} (${list(undoChanges(undo.event)) || undo.event.kind})`);
  }

  const upsert = readUpsert(request, lookup);
  if (upsert) {
    const { subject, changes } = upsert;
    if (!subject || changes.length === 0 || lookup.ownFresh('person', subject.id)) return DIRECT;
    return propose(`Change ${list(changes)} of ${subject.label}`);
  }

  const found = findRule(request);
  if (!found) {
    return {
      kind: 'forbidden',
      message: 'a key with the propose scope can change only projects, milestones, tasks, updates, people, notes and goals; this needs Ali or a key with the write scope',
    };
  }
  const subject = subjectOf(found.rule.type, found.id, lookup);
  if (!subject) return { kind: 'missing', what: found.rule.type };
  const parsed = found.rule.read(request.body, subject, found.params, lookup);
  const summary = parsed.summary(subject, parsed.changes, lookup.ownFresh(subject.type, subject.id));
  return summary === null ? DIRECT : propose(summary);
}

/** What a stored request is about and would change, against the record as it is now. Never throws: an old proposal may no longer parse. */
export function preview(request: GateRequest, lookup: Lookup): Preview {
  try {
    const undo = undoSubject(request, lookup);
    if (undo) return { target: undo.subject?.label ?? null, changes: undoChanges(undo.event) };
    const upsert = readUpsert(request, lookup);
    if (upsert) return { target: upsert.subject?.label ?? null, changes: upsert.changes };
    const found = findRule(request);
    const subject = found ? subjectOf(found.rule.type, found.id, lookup) : null;
    if (!found || !subject) return { target: null, changes: [] };
    return { target: subject.label, changes: found.rule.read(request.body, subject, found.params, lookup).changes };
  } catch {
    return { target: null, changes: [] };
  }
}
