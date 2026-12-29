import { writtenDay } from './dates';
import { localClock } from './time';
import { isOpen, isOwed, milestoneProgress } from './portfolio';
import type { Project, Task } from './schemas';
import type { Milestone, Update } from './projectSchemas';
import type { Brief } from './recordViews';
import type { NoteRef } from './noteSchemas';
import { GATE_DECISION_LABELS, isGate } from './structure';
import { GOAL_STATUS_LABELS, type GoalRef } from './goalSchemas';

export const BRIEF_UPDATES = 10;

export type BriefInput = {
  project: Project;
  milestones: Milestone[];
  /** Every task of the project, open or closed. */
  tasks: Task[];
  /** Newest first. */
  updates: Update[];
  timeZone: string;
  /** The standalone notes tied to the project, newest first. */
  notes?: NoteRef[];
  /** The goals the project supports. */
  goals?: GoalRef[];
};

const LAST = '9999-12-31';
const byDue = (a: Task, b: Task) => (a.dueDate ?? LAST).localeCompare(b.dueDate ?? LAST) || a.capturedAt.localeCompare(b.capturedAt);
const byFollowUp = (a: Task, b: Task) => (a.followUpDate ?? LAST).localeCompare(b.followUpDate ?? LAST) || byDue(a, b);

/** The one document an agent (or Ali) reads first about a project. */
export function buildBrief(input: BriefInput, today: string): Brief {
  const open = input.tasks.filter(isOpen).sort(byDue);
  const milestones = [...input.milestones]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((milestone) => ({
      ...milestoneProgress(milestone, input.tasks),
      openTasks: open.filter((task) => task.milestoneId === milestone.id),
    }));
  return {
    today,
    project: input.project,
    milestones,
    otherTasks: open.filter((task) => task.milestoneId === null),
    owedToMe: input.tasks.filter(isOwed).sort(byFollowUp),
    updates: input.updates
      .slice(0, BRIEF_UPDATES)
      .map((update) => ({ ...update, date: localClock(new Date(update.occurredAt), input.timeZone).date })),
    context: input.project.notes,
    linkedNotes: input.notes ?? [],
    goals: input.goals ?? [],
  };
}

/** One line stays one line, so a title can never start a heading or a new list item of its own. */
const inline = (text: string): string => text.replace(/\s+/g, ' ').trim();
/** Text of several lines, every line after the first indented, so nothing in it can open a section of its own. */
const block = (text: string): string =>
  text
    .trim()
    .split(/\r?\n|\r/)
    .map((line) => line.trimEnd())
    .join('\n    ');
const orNotSet =(text: string): string => inline(text) || '(not set)';

const taskLine = (task: Task, today: string): string =>
  `- [ ] ${inline(task.title)}${task.dueDate ? ` (${writtenDay(task.dueDate, today)})` : ''}`;

function owedLine(task: Task, today: string): string {
  const dates = [
    task.dueDate ? `due ${writtenDay(task.dueDate, today)}` : '',
    task.followUpDate ? `chase ${writtenDay(task.followUpDate, today)}` : '',
  ].filter(Boolean);
  return `- ${inline(task.ownerName ?? 'Someone')}: ${inline(task.title)}${dates.length > 0 ? ` (${dates.join(', ')})` : ''}`;
}

const noteLine = (note: NoteRef): string => `- ${note.date ? `${note.date} ` : ''}${note.kind}: ${inline(note.title)} (note ${note.id})`;

const goalText = (goal: GoalRef): string => `${inline(goal.title)} (${GOAL_STATUS_LABELS[goal.status].toLowerCase()}, goal ${goal.id})`;

function milestoneLines(entry: Brief['milestones'][number], index: number, today: string): string[] {
  const { milestone, done, total, openTasks } = entry;
  const due = milestone.dueDate ? `due ${writtenDay(milestone.dueDate, today)}` : 'no due date';
  const gate = isGate(milestone);
  const decided = milestone.decision ? `${GATE_DECISION_LABELS[milestone.decision].toUpperCase()}${milestone.decisionNote ? ` (${inline(milestone.decisionNote)})` : ''}` : 'not decided';
  const standing = [
    ...(gate ? [decided] : []),
    ...(gate && total === 0 ? [] : [`${done} of ${total} done`]),
    ...(milestone.ownerName ? [`owner ${inline(milestone.ownerName)}`] : []),
    ...(!gate && milestone.status === 'done' ? ['done'] : []),
  ].join(' · ');
  return [
    `${index + 1}. ${gate ? 'GATE ' : ''}${inline(milestone.title)}: ${due} · ${standing}`,
    ...openTasks.map((task) => `   ${taskLine(task, today)}`),
  ];
}

/** The brief as markdown, in the layout of the design (section 5). */
export function briefToMarkdown(brief: Brief): string {
  const { project, today } = brief;
  const people = project.people.map((person) => (person.role ? `${inline(person.name)} (${inline(person.role)})` : inline(person.name)));
  const links = project.links.map((link) => `${inline(link.label)} ${link.url}`);
  const status = project.status === 'active' ? [] : [`Status: ${project.status}`];
  // A dropped milestone is not part of the plan any more; what is still open under it is listed with the other tasks.
  const planned = brief.milestones.filter((entry) => entry.milestone.status !== 'dropped');
  const dropped = brief.milestones.filter((entry) => entry.milestone.status === 'dropped');
  const otherTasks = [...brief.otherTasks, ...dropped.flatMap((entry) => entry.openTasks)];
  const dates = [
    project.startDate ? `starts ${writtenDay(project.startDate, today)}` : '',
    project.targetDate ? `target ${writtenDay(project.targetDate, today)}` : '',
  ].filter(Boolean).join(', ');
  const lines = [
    `# ${inline(project.name)}  ·  ${project.area}  ·  ${project.rag === 'none' ? 'NO RAG' : project.rag.toUpperCase()}`,
    ...status,
    `Vision: ${orNotSet(project.vision)}`,
    `Goal: ${orNotSet(project.goal)}`,
    `Why: ${orNotSet(project.why)}`,
    `Owner: ${orNotSet(project.ownerName ?? '')}`,
    `Dates: ${dates || '(not set)'}`,
    `Next move: ${orNotSet(project.nextMove)}`,
    // Left out when there are none: `Goal:` above is the project's own.
    ...(brief.goals.length > 0 ? [`Supports: ${brief.goals.map(goalText).join(' · ')}`] : []),
    `People: ${people.join(', ') || '(none)'}`,
    `Links: ${links.join(' · ') || '(none)'}`,
    '',
    '## Success criteria',
    ...(project.successCriteria.length > 0 ? project.successCriteria.map((criterion) => `- [${criterion.met ? 'x' : ' '}] ${inline(criterion.text)}`) : ['None set.']),
    '',
    '## Milestones',
    // Numbered by place among all milestones, dropped ones included: the number is the position the reorder route takes.
    ...(planned.length > 0 ? planned.flatMap((entry) => milestoneLines(entry, brief.milestones.indexOf(entry), today)) : ['No milestones yet.']),
    ...(otherTasks.length > 0 ? ['', '## Other open tasks', ...otherTasks.map((task) => taskLine(task, today))] : []),
    '',
    '## Owed to me',
    ...(brief.owedToMe.length > 0 ? brief.owedToMe.map((task) => owedLine(task, today)) : ['Nothing owed.']),
    '',
    `## Latest updates (last ${BRIEF_UPDATES})`,
    ...(brief.updates.length > 0 ? brief.updates.map((update) => `${update.date} ${update.kind} (${inline(update.actor)}): ${block(update.body)}`) : ['No updates yet.']),
    // Left out when there are none: most projects have no standalone notes.
    ...(brief.linkedNotes.length > 0 ? ['', '## Notes', ...brief.linkedNotes.map(noteLine)] : []),
    '',
    '## Context',
    brief.context.trim() || '(none)',
  ];
  return `${lines.join('\n')}\n`;
}
