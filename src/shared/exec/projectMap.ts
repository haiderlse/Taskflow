import { GATE_DECISION_LABELS, isGate } from './structure';
import { CARD_WIDTH, TITLE_BAR, type Box, type Point } from './canvas';
import { SEGMENT_TITLE_MAX, THOUGHT_MAX, type CardState } from './canvasSchemas';
import { formatDay } from './dates';
import { byPlace, isOpen, isOverdue, isOwed, milestoneProgress } from './portfolio';
import type { Project, Rag, Task } from './schemas';
import type { Milestone } from './projectSchemas';

/**
 * The first drawing of a project's canvas, out of what Taskflow already holds on
 * the project. Nothing is made up: every card is a field, a line of the notes, a
 * milestone or a task, and every arrow is an order or a wait that is recorded.
 */

export type MapInput = {
  project: Project;
  milestones: readonly Milestone[];
  /** Every task of the project, open or closed. */
  tasks: readonly Task[];
  /** Which task waits on which. */
  blocks: readonly { taskId: string; blockedById: string }[];
  /** Newest first. */
  updates: readonly { id: string; body: string; date: string }[];
  /** The standalone notes tied to the project. */
  notes: readonly { id: string; title: string }[];
  today: string;
};

/** `source` names where a card came from, the same way every time it is read. */
export type MapItem = { source: string; text: string; live: CardState | null };
/** `source`: what a group takes its colour from, and its title where that has one, while it is not changed by hand. */
export type MapGroup = { title: string; color: string; source?: string; items: MapItem[]; /** Its cards follow one another, so their arrows need room. */ row?: boolean };
export type MapDrawing = {
  segments: (Box & { title: string; color: string; source: string | null })[];
  /** `segment` is the place in `segments` of the one the card is in. */
  cards: (MapItem & Point & { segment: number })[];
  links: { from: string; to: string }[];
};

// ---- reading the notes --------------------------------------------------------------

export type Standing = { date: string | null; lead: string; sections: { title: string; items: string[] }[] };

const BULLET = /^[-*•]\s+/;
const ALONE = 'Also noted';

/** The "Where it stands" part of a project's notes: its opening lines, then its lists by heading. Null when there is none. */
export function readStanding(notes: string): Standing | null {
  const lines = notes.split(/\r?\n/);
  const start = lines.findIndex((line) => /^##\s+where it stands/i.test(line));
  if (start === -1) return null;
  const after = lines.slice(start + 1);
  const end = after.findIndex((line) => /^#{1,3}\s/.test(line));
  const body = (end === -1 ? after : after.slice(0, end)).filter((line) => !/^asana:\d+\s*$/.test(line));
  const date = lines[start].replace(/^##\s+where it stands[\s,:]*/i, '').trim() || null;

  const lead: string[] = [];
  const sections: Standing['sections'] = [];
  const alone: string[] = [];
  let open: { title: string; items: string[] } | null = null;
  let begun = false;
  body.forEach((line, index) => {
    const text = line.trim();
    if (!text) return;
    const next = body.slice(index + 1).find((other) => other.trim());
    if (BULLET.test(line)) {
      begun = true;
      if (!open) sections.push((open = { title: ALONE, items: [] }));
      open.items.push(text.replace(BULLET, ''));
    } else if (/^\s/.test(line) && open && open.items.length > 0) {
      // Further in than the list: it belongs to the line above it.
      open.items[open.items.length - 1] += `\n${text}`;
    } else if (next && BULLET.test(next) && body[index + 1]?.trim()) {
      begun = true;
      sections.push((open = { title: text.replace(/:$/, ''), items: [] }));
    } else if (begun) {
      open = null;
      alone.push(text);
    } else lead.push(text);
  });
  if (alone.length > 0) {
    const there = sections.find((section) => section.title === ALONE);
    if (there) there.items.push(...alone);
    else sections.push({ title: ALONE, items: alone });
  }
  return { date, lead: lead.join('\n'), sections };
}

// ---- what each card says ------------------------------------------------------------

const cut = (text: string, most: number): string => (text.length <= most ? text : `${text.slice(0, most - 1).trimEnd()}…`);
const LAST = '9999-12-31';
const dueOf = (task: Task): string => task.dueDate ?? LAST;
const soonest = (a: Task, b: Task) => dueOf(a).localeCompare(dueOf(b)) || a.capturedAt.localeCompare(b.capturedAt) || a.id.localeCompare(b.id);

/** Where a task is right now, in a few words. */
export function taskState(task: Task, today: string): CardState {
  if (task.status === 'done') return { label: 'Done', tone: 'done' };
  if (task.status === 'killed') return { label: 'Dropped', tone: 'done' };
  if (isOwed(task)) return { label: `Waiting on ${task.ownerName ?? 'someone'}${task.followUpDate ? `, chase ${formatDay(task.followUpDate, today)}` : ''}`, tone: 'waiting' };
  if (task.dueDate === null) return { label: 'No date', tone: 'plain' };
  const day = formatDay(task.dueDate, today);
  if (isOverdue(task, today)) return { label: `Late, was due ${day}`, tone: 'late' };
  return { label: task.dueDate === today ? 'Due today' : `Due ${day}`, tone: 'plain' };
}

export function milestoneState(milestone: Milestone, tasks: readonly Task[], today: string): CardState {
  if (milestone.status === 'done' && milestone.decision) return { label: GATE_DECISION_LABELS[milestone.decision], tone: 'done' };
  if (milestone.status === 'done') return { label: 'Done', tone: 'done' };
  if (milestone.status === 'dropped') return { label: 'Dropped', tone: 'done' };
  const { done, total } = milestoneProgress(milestone, [...tasks]);
  const late = milestone.dueDate !== null && milestone.dueDate < today;
  const due = milestone.dueDate ? `${late ? 'Late, was due' : 'Due'} ${formatDay(milestone.dueDate, today)}` : '';
  const parts = [milestone.decision ? GATE_DECISION_LABELS[milestone.decision] : '', due, total > 0 ? `${done} of ${total} done` : ''].filter(Boolean);
  return { label: parts.join(', ') || 'No date', tone: late ? 'late' : 'plain' };
}

export const taskItem = (task: Task, today: string): MapItem => ({ source: `task:${task.id}`, text: task.title, live: taskState(task, today) });
export const milestoneItem = (milestone: Milestone, tasks: readonly Task[], today: string): MapItem => ({ source: `milestone:${milestone.id}`, text: isGate(milestone) ? `Gate: ${milestone.title}` : milestone.title, live: milestoneState(milestone, tasks, today) });

const BLUE = '#4573d2';
const YELLOW = '#f1bd6c';
const GREEN = '#5da283';
const RED = '#f06a6a';
const PURPLE = '#8d84e8';
const TEAL = '#4ecbc4';
export const RAG_COLORS: Record<Rag, string> = { red: RED, amber: YELLOW, green: GREEN, none: BLUE };

const isDone = (title: string) => /^(done|finished|shipped)\b/i.test(title);
const colorOf = (title: string): string => {
  if (isDone(title)) return GREEN;
  if (/^(waits|waiting|blocked|first|urgent|owed)\b/i.test(title)) return RED;
  if (/^open\b/i.test(title)) return YELLOW;
  return title === ALONE ? BLUE : TEAL;
};

const byOrder = (a: Milestone, b: Milestone) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt);
export const planOf = (milestones: readonly Milestone[]): Milestone[] => milestones.filter((milestone) => milestone.status !== 'dropped').sort(byOrder);

/** Everything worth a card just now, in the groups it is drawn in. What is finished comes last. */
export function itemsOf({ project, milestones, tasks, updates, notes, today }: MapInput): MapGroup[] {
  const standing = readStanding(project.notes);
  const steps = planOf(milestones);
  const open = tasks.filter(isOpen).sort(soonest);
  const inStep = (task: Task) => steps.some((step) => step.id === task.milestoneId);
  const field = (source: string, text: string, label: string): MapItem[] => (text.trim() ? [{ source, text: cut(text.trim(), THOUGHT_MAX), live: { label, tone: 'plain' } }] : []);
  const line = (text: string): MapItem => ({ source: `line:${cut(text, THOUGHT_MAX)}`, text: cut(text, THOUGHT_MAX), live: null });
  const lists = (standing?.sections ?? []).map((section): MapGroup => ({ title: cut(section.title, SEGMENT_TITLE_MAX), color: colorOf(section.title), items: section.items.map(line) }));

  const groups: MapGroup[] = [
    {
      title: 'Where it stands',
      color: RAG_COLORS[project.rag],
      source: 'rag',
      row: true,
      items: [
        ...field('standing', standing?.lead ?? '', standing?.date ? `Status on ${standing.date}` : 'Status'),
        ...field('next_move', project.nextMove, 'Next move'),
        ...field('goal', project.goal, 'Goal'),
      ],
    },
    // A single step with tasks is drawn as its own group already.
    { title: 'Steps to the goal', color: TEAL, row: true, items: (steps.length === 1 && open.some(inStep) ? [] : steps).map((step) => milestoneItem(step, tasks, today)) },
    ...lists.filter((group) => !isDone(group.title)),
    ...(standing ? [] : [{ title: 'Latest updates', color: BLUE, items: updates.slice(0, 3).map((update): MapItem => ({ source: `update:${update.id}`, text: cut(update.body.trim(), THOUGHT_MAX), live: { label: formatDay(update.date, today), tone: 'plain' } })) }]),
    ...steps.map((step): MapGroup => ({ title: cut(step.title, SEGMENT_TITLE_MAX), color: PURPLE, items: open.filter((task) => task.milestoneId === step.id).map((task) => taskItem(task, today)) })),
    { title: 'Open tasks', color: PURPLE, items: open.filter((task) => !inStep(task) && !isOwed(task)).map((task) => taskItem(task, today)) },
    { title: 'Owed to you', color: RED, items: open.filter((task) => !inStep(task) && isOwed(task)).map((task) => taskItem(task, today)) },
    { title: 'People', color: BLUE, items: project.people.map((person) => line(person.role ? `${person.name}, ${person.role}` : person.name)) },
    { title: 'Notes', color: BLUE, items: notes.map((note): MapItem => ({ source: `note:${note.id}`, text: note.title, live: null })) },
    ...lists.filter((group) => isDone(group.title)),
  ];
  const seen = new Set<string>();
  const once = (item: MapItem) => !seen.has(item.source) && Boolean(seen.add(item.source));
  return groups.map((group) => ({ ...group, items: group.items.filter(once) })).filter((group) => group.items.length > 0);
}

/** The arrows Taskflow can vouch for, between cards that are there. */
export function linksOf({ milestones, blocks }: Pick<MapInput, 'milestones' | 'blocks'>, sources: ReadonlySet<string>): { from: string; to: string }[] {
  const steps = planOf(milestones);
  return [
    { from: 'next_move', to: 'goal' },
    ...steps.slice(1).map((step, index) => ({ from: `milestone:${steps[index].id}`, to: `milestone:${step.id}` })),
    ...blocks.map((block) => ({ from: `task:${block.blockedById}`, to: `task:${block.taskId}` })),
  ].filter((link) => sources.has(link.from) && sources.has(link.to));
}

// ---- an area: one group for each of its projects -------------------------------------

export type AreaEntry = { project: Project; tasks: readonly Task[] };

const RAG_STATES: Record<Rag, { word: string; tone: CardState['tone'] }> = {
  red: { word: 'Red', tone: 'late' },
  amber: { word: 'Amber', tone: 'waiting' },
  green: { word: 'Green', tone: 'good' },
  none: { word: '', tone: 'plain' },
};
const WORST_FIRST: Rag[] = ['red', 'amber', 'none', 'green'];

/** Where a whole project stands, and the way into its own canvas. */
export function projectItem({ project, tasks }: AreaEntry, today: string): MapItem {
  const to = `/projects/${project.id}/canvas`;
  const text = cut(readStanding(project.notes)?.lead || project.goal.trim() || 'Nothing written on where it stands yet.', THOUGHT_MAX);
  const source = `status:${project.id}`;
  if (project.status === 'archived') return { source, text, live: { label: 'Archived', tone: 'gone', to } };
  const open = tasks.filter(isOpen).length;
  const late = tasks.filter((task) => isOverdue(task, today)).length;
  const { word, tone } = RAG_STATES[project.rag];
  const label = [word, open === 0 ? 'no open tasks' : `${open} open task${open === 1 ? '' : 's'}`, late > 0 ? `${late} late` : ''].filter(Boolean).join(', ');
  return { source, text, live: { label: label.charAt(0).toUpperCase() + label.slice(1), tone, to } };
}
export const nextItem = (project: Project): MapItem => ({ source: `next:${project.id}`, text: cut(project.nextMove.trim(), THOUGHT_MAX), live: { label: 'Next move', tone: 'plain' } });

/** The projects of an area side by side, each kept to itself: where it stands and its next move. The ones in trouble come first. */
export function areaGroups(entries: readonly AreaEntry[], today: string): MapGroup[] {
  return entries
    .filter(({ project }) => project.status !== 'archived')
    .sort((a, b) => WORST_FIRST.indexOf(a.project.rag) - WORST_FIRST.indexOf(b.project.rag) || byPlace(a.project, b.project))
    .map((entry) => ({
      title: cut(entry.project.name, SEGMENT_TITLE_MAX),
      color: RAG_COLORS[entry.project.rag],
      source: `project:${entry.project.id}`,
      items: [projectItem(entry, today), ...(entry.project.nextMove.trim() ? [nextItem(entry.project)] : [])],
    }));
}

// ---- where it all goes --------------------------------------------------------------

const EDGE = 20;
const BETWEEN = 16;
/** Room for an arrow between two cards side by side. */
const ARROW = 72;
const APART = 48;
/** About how wide a letter of a title is, and how far a segment goes to show all of a long one. */
const TITLE_LETTER = 9;
const WIDEST_FOR_TITLE = 520;
const LETTERS = 27;
const LINE = 20;
const STATE_LETTERS = 33;
/** Screens are about this much wider than high. */
const SHAPE = 1.8;

/** A card that stands for a whole project has a line to press that opens the project's canvas. */
export const opensCanvas = (state: CardState | null): boolean => /^\/projects\/[^/]+\/canvas$/.test(state?.to ?? '');

/** How high a card will come out, a little on the high side: the page has not drawn it yet. */
export function cardHeight(text: string, state: CardState | null): number {
  const rows = text.split('\n').reduce((sum, part) => {
    let count = 1;
    let used = 0;
    for (const word of part.split(/\s+/)) {
      if (used > 0 && used + 1 + word.length > LETTERS) {
        count += 1;
        used = 0;
      }
      used += (used > 0 ? 1 : 0) + word.length;
      while (used > LETTERS) {
        count += 1;
        used -= LETTERS;
      }
    }
    return sum + count;
  }, 0);
  return 26 + rows * LINE + (state ? 8 + Math.ceil(state.label.length / STATE_LETTERS) * 16 : 0) + (opensCanvas(state) ? LINE + 4 : 0);
}

type Placed = { width: number; height: number; at: Point[] };

/** The cards of one group in columns, each card under the shortest one, so they read across and then down. */
function arrange({ title, items, row }: MapGroup): Placed {
  const heights = items.map((item) => cardHeight(item.text, item.live));
  const columns = Math.min(items.length, row ? 4 : items.length <= 3 ? 1 : items.length <= 8 ? 2 : items.length <= 18 ? 3 : 4);
  const gap = row ? ARROW : BETWEEN;
  const bottoms = Array.from({ length: columns }, () => TITLE_BAR + 4);
  const at = heights.map((height, index) => {
    const column = row ? index % columns : bottoms.indexOf(Math.min(...bottoms));
    const y = bottoms[column];
    bottoms[column] = y + height + (row ? ARROW / 2 : BETWEEN);
    return { x: EDGE + column * (CARD_WIDTH + gap), y };
  });
  const foot = Math.max(...at.map((point, index) => point.y + heights[index]));
  const width = EDGE * 2 + columns * CARD_WIDTH + (columns - 1) * gap;
  return { width: Math.max(width, Math.min(EDGE * 2 + title.length * TITLE_LETTER, WIDEST_FOR_TITLE)), height: foot + EDGE, at };
}

/** Groups one under the other in lanes of at most this height, lanes side by side. Answers where each goes and how much they take. */
function inLanes(sizes: readonly Placed[], most: number): { at: Point[]; width: number; height: number } {
  let [x, y, lane, height] = [0, 0, 0, 0];
  const at = sizes.map((size) => {
    if (y > 0 && y + size.height > most) {
      x += lane + APART;
      [y, lane] = [0, 0];
    }
    const point = { x, y };
    y += size.height + APART;
    lane = Math.max(lane, size.width);
    height = Math.max(height, y - APART);
    return point;
  });
  return { at, width: x + lane, height };
}

/** Draws groups with their top left corner at a point: the rows first, across the top, the rest under them in the shape of a screen. */
export function layOut(groups: readonly MapGroup[], origin: Point = { x: 0, y: 0 }): Pick<MapDrawing, 'segments' | 'cards'> {
  const sizes = groups.map(arrange);
  const corners: Point[] = [];
  let top = 0;
  let across = 0;
  groups.forEach((group, index) => {
    if (!group.row) return;
    corners[index] = { x: 0, y: top };
    top += sizes[index].height + APART;
    across = Math.max(across, sizes[index].width);
  });
  const rest = groups.flatMap((group, index) => (group.row ? [] : [index]));
  const under = rest.map((index) => sizes[index]);
  const stacked = under.map((_, index) => under.slice(0, index + 1).reduce((sum, size) => sum + size.height + APART, 0));
  const tries = [...under.map((size) => size.height), ...stacked].map((most) => inLanes(under, most));
  const off = (lanes: { width: number; height: number }) => Math.abs(Math.log(Math.max(across, lanes.width) / (top + lanes.height) / SHAPE));
  const best = tries.reduce<ReturnType<typeof inLanes> | null>((found, lanes) => (found && off(found) <= off(lanes) ? found : lanes), null);
  rest.forEach((index, place) => {
    if (best) corners[index] = { x: best.at[place].x, y: top + best.at[place].y };
  });
  const place = (index: number): Point => ({ x: origin.x + corners[index].x, y: origin.y + corners[index].y });
  return {
    segments: groups.map((group, index) => ({ title: group.title, color: group.color, source: group.source ?? null, ...place(index), width: sizes[index].width, height: sizes[index].height })),
    cards: groups.flatMap((group, index) => group.items.map((item, card) => ({ ...item, segment: index, x: place(index).x + sizes[index].at[card].x, y: place(index).y + sizes[index].at[card].y }))),
  };
}

export function drawMap(input: MapInput): MapDrawing {
  const map = layOut(itemsOf(input));
  return { ...map, links: linksOf(input, new Set(map.cards.map((card) => card.source))) };
}
