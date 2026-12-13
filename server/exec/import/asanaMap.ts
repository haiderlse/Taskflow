import { daysBetween, isCalendarDate } from '../../../src/shared/exec/dates';
import type { Area, Context, Rag } from '../../../src/shared/exec/schemas';
import type { AsanaExport, AsanaProject, AsanaSection, AsanaTask } from './asanaSchema';

/** What the import would create, worked out from the export alone. Nothing here reads or writes Taskflow. */

export type PlannedMilestone = { key: string; title: string; dueDate: string | null };
export type PlannedTask = {
  gid: string;
  title: string;
  notes: string;
  dueDate: string | null;
  status: 'later' | 'waiting';
  ownerName: string | null;
  /** The `key` of a milestone of the same project. */
  milestoneKey: string | null;
};
export type PlannedProject = {
  gid: string;
  name: string;
  area: Area;
  context: Context;
  notes: string;
  rag: Rag;
  milestones: PlannedMilestone[];
  tasks: PlannedTask[];
};
export type Skipped = { name: string; why: string };
export type ImportPlan = { projects: PlannedProject[]; skipped: Skipped[]; warnings: string[] };

const TITLE_MAX = 200;
const NAME_MAX = 120;
const TASK_NOTES_MAX = 4000;
const PROJECT_NOTES_MAX = 20000;
const EXTRA_MAX = 1000;

/** How an imported item is recognised on a second run: its Asana gid, on the last line of its notes. */
export const gidMark = (gid: string): string => `asana:${gid}`;
export const gidIn = (notes: string): string | null => /(?:^|\s)asana:(\S+)\s*$/.exec(notes)?.[1] ?? null;

function withMark(notes: string, gid: string, max: number, extra = ''): string {
  // The extra text is cut first, so the notes and the mark always fit under the limit.
  const added = extra.length > EXTRA_MAX ? `${extra.slice(0, EXTRA_MAX - 1)}…` : extra;
  const tail = `${added ? `${added}\n\n` : ''}${gidMark(gid)}`;
  const body = notes.trim();
  const room = max - tail.length - 2;
  const kept = body.length > room ? `${body.slice(0, room - 1)}…` : body;
  return kept ? `${kept}\n\n${tail}` : tail;
}

/** The area each Asana project belongs to, by a word in its name (design, section 8). First match wins. */
const AREA_RULES: [RegExp, Area][] = [
  [/commercial/i, 'job'],
  [/healify|absolute|franchise/i, 'business'],
  [/eluvo|distributor routes|new brand/i, 'partner'],
  [/pipeline|leads|personal brand/i, 'future'],
  [/clarus|scout|akd|taskflow/i, 'build'],
  [/personal/i, 'personal'],
];

export function areaOf(name: string): Area | null {
  return AREA_RULES.find(([pattern]) => pattern.test(name))?.[1] ?? null;
}

/** Recurring checklists, not projects: they stay in Asana's past. */
const CADENCE = /pharma ops|reporting cadence|\baop\b/i;
const PORTFOLIO = /commercial portfolio/i;
const SOMEDAY = /someday/i;
const CHECKPOINT = /◆\s*checkpoint/i;
const MILESTONE = /^M\d+\s*[·•:.\-–—]\s*(.+)$/i;
const WAITING_ON = /^waiting on\s+(.+)$/i;
const WAITING = /^waiting\b/i;

export function ragOf(text: string | null): Rag {
  const value = (text ?? '').toLowerCase();
  if (/red|off track|blocked/.test(value)) return 'red';
  if (/amber|yellow|orange|at risk/.test(value)) return 'amber';
  if (/green|on track/.test(value)) return 'green';
  return 'none';
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const HALF_YEAR_DAYS = 183;
const pad = (value: number): string => String(value).padStart(2, '0');

/**
 * A date written in a section name: `2026-12-18`, `18 Dec`, `Dec 18`, `18 December 2026`.
 * Without a year it is the year of the export, or the next one when that would be
 * more than six months in the past. Null when the text is not a date.
 */
export function parseDate(text: string, reference: string): string | null {
  const clean = text.trim().replace(/,/g, ' ');
  const iso = /(\d{4}-\d{2}-\d{2})/.exec(clean)?.[1];
  if (iso) return isCalendarDate(iso) ? iso : null;
  // The day is one or two digits and no more: "Mar 2027" names no day, and is not the 20th.
  const dayFirst = /\b(\d{1,2})(?!\d)(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?(?:\s+(\d{4}))?/.exec(clean);
  const monthFirst = /\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?!\d)(?:st|nd|rd|th)?(?:\s+(\d{4}))?/.exec(clean);
  const monthOf = (word: string): number => MONTHS.indexOf(word.slice(0, 3).toLowerCase());
  const readings = [
    dayFirst && { day: dayFirst[1], month: dayFirst[2], year: dayFirst[3] },
    monthFirst && { day: monthFirst[2], month: monthFirst[1], year: monthFirst[3] },
  ];
  // "5 days before Dec 18": the first reading is not a month, the second is.
  const parts = readings.find((reading) => reading && monthOf(reading.month) >= 0);
  if (!parts) return null;
  const month = monthOf(parts.month);
  const referenceYear = Number(reference.slice(0, 4));
  const build = (year: number) => `${year}-${pad(month + 1)}-${pad(Number(parts.day))}`;
  if (parts.year) return isCalendarDate(build(Number(parts.year))) ? build(Number(parts.year)) : null;
  const sameYear = build(referenceYear);
  if (!isCalendarDate(sameYear)) return null;
  return daysBetween(sameYear, reference) > HALF_YEAR_DAYS ? build(referenceYear + 1) : sameYear;
}

/** `M1 · Coach sign-off — 18 Dec` → the title and the date after the last dash. */
function milestoneOf(section: AsanaSection, reference: string): (PlannedMilestone & { unread: string | null }) | null {
  const rest = MILESTONE.exec(section.name.trim())?.[1];
  if (rest === undefined) return null;
  const split = /^(.*\S)\s+[—–-]\s+(\S.*)$/.exec(rest);
  if (!split) return { key: section.gid, title: rest.trim().slice(0, TITLE_MAX), dueDate: null, unread: null };
  const dueDate = parseDate(split[2], reference);
  // A tail that is not a date is part of the title ("M2 · Pilot — phase one").
  return dueDate
    ? { key: section.gid, title: split[1].trim().slice(0, TITLE_MAX), dueDate, unread: null }
    : { key: section.gid, title: rest.trim().slice(0, TITLE_MAX), dueDate: null, unread: split[2] };
}

function toTask(task: AsanaTask, section: AsanaSection | null, milestoneKey: string | null, warnings: string[], projectName: string): PlannedTask {
  const name = task.name.trim() || '(untitled)';
  const long = name.length > TITLE_MAX;
  const waitingOn = section ? WAITING_ON.exec(section.name.trim())?.[1]?.trim() : undefined;
  const waiting = section !== null && WAITING.test(section.name.trim());
  const assignee = task.assignee?.trim() || null;
  const ownerName = waiting ? (waitingOn || assignee || 'Someone').slice(0, 120).trim() : null;
  if (waiting && !waitingOn && !assignee) {
    warnings.push(`${projectName}: “${name.slice(0, 60)}” is waiting on nobody named; imported as waiting on “Someone”`);
  }
  return {
    gid: task.gid,
    title: long ? `${name.slice(0, TITLE_MAX - 1)}…` : name,
    notes: withMark(task.notes, task.gid, TASK_NOTES_MAX, long ? `Full title: ${name}` : ''),
    dueDate: task.dueOn,
    status: waiting ? 'waiting' : 'later',
    ownerName,
    milestoneKey,
  };
}

function toProject(project: AsanaProject, area: Area, seen: Set<string>, plan: ImportPlan, reference: string): PlannedProject {
  const sections = new Map(project.sections.map((section) => [section.gid, section]));
  const milestones = new Map<string, PlannedMilestone>();
  for (const section of project.sections) {
    const milestone = milestoneOf(section, reference);
    if (!milestone) continue;
    if (milestone.unread) plan.warnings.push(`${project.name}: no date read from “${section.name}”; the milestone has no due date`);
    milestones.set(section.gid, { key: milestone.key, title: milestone.title, dueDate: milestone.dueDate });
  }
  const tasks: PlannedTask[] = [];
  for (const task of project.tasks) {
    if (task.completed) continue;
    const section = task.sectionGid ? (sections.get(task.sectionGid) ?? null) : null;
    const milestone = section ? milestones.get(section.gid) : undefined;
    if (CHECKPOINT.test(task.name)) {
      // A checkpoint is the milestone's date, not work to do.
      if (milestone && task.dueOn) milestones.set(milestone.key, { ...milestone, dueDate: task.dueOn });
      else plan.skipped.push({ name: `${project.name} › ${task.name.trim()}`, why: milestone ? 'checkpoint with no date' : 'checkpoint outside a milestone section' });
      continue;
    }
    if (section && SOMEDAY.test(section.name) && area === 'personal') {
      plan.skipped.push({ name: `${project.name} › ${task.name.trim()}`, why: 'Personal "Someday" list' });
      continue;
    }
    if (seen.has(task.gid)) continue;
    seen.add(task.gid);
    tasks.push(toTask(task, section, milestone?.key ?? null, plan.warnings, project.name));
  }
  return {
    gid: project.gid,
    name: project.name.trim().slice(0, NAME_MAX),
    area,
    context: area === 'build' ? 'build' : 'work',
    notes: withMark(project.notes, project.gid, PROJECT_NOTES_MAX),
    rag: ragOf(project.rag),
    milestones: [...milestones.values()],
    tasks,
  };
}

/** A Commercial Portfolio card: one `job` project, its notes as the context, its colour as the RAG. */
function cardToProject(card: AsanaTask, section: AsanaSection | null): PlannedProject {
  return {
    gid: card.gid,
    name: (card.name.trim() || '(untitled)').slice(0, NAME_MAX),
    area: 'job',
    context: 'work',
    notes: withMark(card.notes, card.gid, PROJECT_NOTES_MAX),
    rag: ragOf(card.rag ?? section?.name ?? null),
    milestones: [],
    tasks: [],
  };
}

/**
 * The whole plan. Projects keep the export's order; a task that sits in several
 * Asana projects goes to the first of them that is imported.
 */
export function planImport(source: AsanaExport): ImportPlan {
  const plan: ImportPlan = { projects: [], skipped: [], warnings: [] };
  const reference = source.exportedAt.slice(0, 10);
  const seen = new Set<string>();
  const projectGids = new Set<string>();
  const add = (project: PlannedProject) => {
    if (projectGids.has(project.gid)) return;
    projectGids.add(project.gid);
    plan.projects.push(project);
  };
  for (const project of source.projects) {
    if (PORTFOLIO.test(project.name)) {
      const sections = new Map(project.sections.map((section) => [section.gid, section]));
      for (const card of project.tasks) {
        if (!card.completed) add(cardToProject(card, card.sectionGid ? (sections.get(card.sectionGid) ?? null) : null));
      }
      continue;
    }
    if (CADENCE.test(project.name)) {
      plan.skipped.push({ name: project.name, why: 'cadence template' });
      continue;
    }
    const area = areaOf(project.name);
    if (area === null) plan.warnings.push(`${project.name}: no area rule matches this name; imported under Business`);
    add(toProject(project, area ?? 'business', seen, plan, reference));
  }
  return plan;
}

/** What Taskflow already holds from an earlier run, by Asana gid. */
export type Existing = {
  /** Asana gid → Taskflow project id. */
  projects: Map<string, string>;
  /** Tasks that are imported and filed under a project. */
  tasks: Set<string>;
  /** Asana gid → Taskflow task id, for a task an interrupted run captured but did not get to file. */
  unfiled: Map<string, string>;
  /** Projects Ali made by hand before the import: lower-cased name → id. */
  byName: Map<string, string>;
  /** Project id → the lower-cased titles of the tasks it already has. */
  titles: Map<string, Set<string>>;
};

export const EMPTY: Existing = { projects: new Map(), tasks: new Set(), unfiled: new Map(), byName: new Map(), titles: new Map() };

const sameText = (text: string): string => text.trim().toLowerCase();

/**
 * Where a planned project lands and which of its tasks are still to create.
 * A project already imported is found by its gid. One Ali made by hand with
 * the same name is used as it is, never duplicated, and a task whose title it
 * already has is left out.
 */
export function resolve(project: PlannedProject, existing: Existing): { projectId: string | undefined; how: 'new' | 'imported' | 'same name'; tasks: PlannedTask[]; left: number } {
  const imported = existing.projects.get(project.gid);
  const named = imported === undefined ? existing.byName.get(sameText(project.name)) : undefined;
  const projectId = imported ?? named;
  const titles = (projectId !== undefined && existing.titles.get(projectId)) || new Set<string>();
  const tasks = project.tasks.filter((task) => !existing.tasks.has(task.gid) && (existing.unfiled.has(task.gid) || !titles.has(sameText(task.title))));
  return { projectId, how: imported !== undefined ? 'imported' : named !== undefined ? 'same name' : 'new', tasks, left: project.tasks.length - tasks.length };
}

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;
const MARKS = { new: '+ ', imported: '= ', 'same name': '~ ' } as const;

/** The dry-run report: what would be created, what is already there, what is left out and why. */
export function describePlan(plan: ImportPlan, existing: Existing): string {
  const resolved = plan.projects.map((project) => ({ project, ...resolve(project, existing) }));
  const count = (how: 'new' | 'imported' | 'same name') => resolved.filter((entry) => entry.how === how).length;
  const totals = {
    milestones: plan.projects.reduce((sum, project) => sum + project.milestones.length, 0),
    tasks: resolved.reduce((sum, entry) => sum + entry.tasks.length, 0),
    waiting: resolved.reduce((sum, entry) => sum + entry.tasks.filter((task) => task.status === 'waiting').length, 0),
    already: resolved.reduce((sum, entry) => sum + entry.left, 0),
  };
  const lines = [
    'Asana import',
    `Would create ${plural(count('new'), 'project')} and ${plural(totals.tasks, 'task')} (${totals.waiting} waiting on someone); the export names ${plural(totals.milestones, 'milestone')}.`,
    `Already imported and left alone: ${plural(count('imported'), 'project')}, ${plural(totals.already, 'task')}.`,
    ...(count('same name') > 0 ? [`Already in Taskflow under the same name, and used as they are: ${plural(count('same name'), 'project')}.`] : []),
    '',
  ];
  for (const { project, how, tasks } of resolved) {
    const waiting = tasks.filter((task) => task.status === 'waiting').length;
    const dated = tasks.filter((task) => task.dueDate !== null).length;
    lines.push(
      `${MARKS[how]}${project.name}  [${project.area}${project.rag === 'none' ? '' : `, ${project.rag}`}]  ${plural(tasks.length, 'new task')} (${waiting} waiting, ${dated} with a due date)`
    );
    for (const milestone of project.milestones) {
      const count = tasks.filter((task) => task.milestoneKey === milestone.key).length;
      lines.push(`    milestone: ${milestone.title} (${milestone.dueDate ? `due ${milestone.dueDate}` : 'no due date'}, ${plural(count, 'task')})`);
    }
  }
  lines.push('', `Skipped (${plan.skipped.length}):`, ...(plan.skipped.length > 0 ? plan.skipped.map((item) => `  - ${item.name}: ${item.why}`) : ['  (nothing)']));
  lines.push('', `To check by hand (${plan.warnings.length}):`, ...(plan.warnings.length > 0 ? plan.warnings.map((warning) => `  - ${warning}`) : ['  (nothing)']));
  lines.push(
    '',
    '"+" is a new project. "=" was imported before. "~" is a project already in Taskflow with the same name: it is kept as it is',
    '(its area, RAG and notes are not changed); the milestones and tasks it does not already have, by title, are added to it.'
  );
  return `${lines.join('\n')}\n`;
}
