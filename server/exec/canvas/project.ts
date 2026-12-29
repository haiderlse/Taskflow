import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { insertRow, placeholders, toEntity } from '../rows';
import { getProject } from '../projects/store';
import { listMilestones } from '../milestones/store';
import { listUpdates } from '../updates/store';
import { listNoteRefs } from '../notes/store';
import { getSettings } from '../settings/store';
import { listAreas } from '../areas/store';
import { getCanvas } from './store';
import { CARD_WIDTH } from '../../../src/shared/exec/canvas';
import { localClock } from '../../../src/shared/exec/time';
import { formatDay } from '../../../src/shared/exec/dates';
import { byPlace, isOpen, isOverdue } from '../../../src/shared/exec/portfolio';
import {
  RAG_COLORS,
  areaGroups,
  cardHeight,
  itemsOf,
  layOut,
  linksOf,
  milestoneItem,
  nextItem,
  projectItem,
  taskItem,
  type AreaEntry,
  type MapDrawing,
  type MapGroup,
  type MapInput,
  type MapItem,
} from '../../../src/shared/exec/projectMap';
import { AREAS, type Area, type Project, type Task } from '../../../src/shared/exec/schemas';
import type { Canvas, CanvasGlance, OwnedCanvas, Segment, Thought } from '../../../src/shared/exec/canvasSchemas';

/**
 * The canvases that are made from the record: one for each project, and one for
 * an area that shows its projects side by side. Each is drawn once, then Ali's to
 * change. Drawing and reading only ever write to the canvas's own tables; the
 * projects, their tasks and their history are read and never touched.
 */

/** The areas that have a canvas of their own. */
const AREA_CANVASES: readonly Area[] = ['job'];
export const hasCanvas = (area: string): area is Area => AREA_CANVASES.some((other) => other === area);

const RECENT_UPDATES = 20;
const taskOf = (row: unknown): Task => toEntity<Task>(row, 'tasks');
const projectOf = (row: unknown): Project => toEntity<Project>(row, 'projects');
const idIn = (source: string | null, kind: string): string | null => (source?.startsWith(`${kind}:`) ? source.slice(kind.length + 1) : null);

/** A canvas as the record would have it now, whatever has become of it since it was drawn. */
type Subject = {
  id: string;
  owner: Pick<OwnedCanvas, 'project' | 'area'>;
  groups: MapGroup[];
  links: (sources: ReadonlySet<string>) => MapDrawing['links'];
  /** What a card's source says now, for the sources of the cards that are there. Null when it is gone. */
  itemOf: (sources: readonly string[]) => (source: string) => MapItem | null;
  /** What a segment's source gives it. */
  lookOf: (source: string) => { title?: string; color: string } | null;
  /** New things that belong together keep their own groups; otherwise they share one. */
  newsApart: boolean;
  tasks: Task[];
};

const areaOwner = (db: Database.Database, area: Area): OwnedCanvas['area'] => (hasCanvas(area) ? (listAreas(db).find((other) => other.area === area) ?? null) : null);

function projectSubject(db: Database.Database, project: Project, today: string): Subject {
  const { timezone } = getSettings(db);
  const input: MapInput = {
    project,
    milestones: listMilestones(db, project.id),
    tasks: db.prepare('SELECT * FROM tasks WHERE project_id = ?').all(project.id).map(taskOf),
    blocks: db
      .prepare('SELECT d.task_id AS taskId, d.blocked_by_id AS blockedById FROM task_dependencies d JOIN tasks t ON t.id = d.task_id WHERE t.project_id = ? ORDER BY d.created_at, d.task_id, d.blocked_by_id')
      .all(project.id) as MapInput['blocks'],
    // A `status` line is the app's own note that the RAG changed; the canvas wears the colour already.
    updates: listUpdates(db, project.id, RECENT_UPDATES)
      .filter((update) => update.kind !== 'status')
      .map((update) => ({ id: update.id, body: update.body, date: localClock(new Date(update.occurredAt), timezone).date })),
    notes: listNoteRefs(db, 'project', project.id),
    today,
  };
  const groups = itemsOf(input);
  const { id, name, area, rag, status } = project;
  return {
    id,
    owner: { project: { id, name, area, rag, status }, area: areaOwner(db, area) },
    groups,
    links: (sources) => linksOf(input, sources),
    itemOf: (sources) => {
      const now = new Map(groups.flatMap((group) => group.items).map((item) => [item.source, item]));
      // A card stays on its task when the task is closed or moved to another project.
      const ids = sources.flatMap((source) => idIn(source, 'task') ?? []);
      const tasks = new Map((ids.length > 0 ? db.prepare(`SELECT * FROM tasks WHERE id IN (${placeholders(ids.length)})`).all(...ids) : []).map(taskOf).map((task) => [task.id, task]));
      return (source) => {
        const task = tasks.get(idIn(source, 'task') ?? '');
        if (task) {
          const item = taskItem(task, today);
          return isOpen(task) && item.live ? { ...item, live: { ...item.live, to: `/tasks?q=${encodeURIComponent(task.title)}` } } : item;
        }
        const milestone = input.milestones.find((other) => other.id === idIn(source, 'milestone'));
        return milestone ? milestoneItem(milestone, input.tasks, today) : (now.get(source) ?? null);
      };
    },
    lookOf: (source) => (source === 'rag' ? { color: RAG_COLORS[rag] } : null),
    newsApart: false,
    tasks: [...input.tasks],
  };
}

function areaSubject(db: Database.Database, area: Area, today: string): Subject {
  const entryOf = (project: Project): AreaEntry => ({ project, tasks: db.prepare('SELECT * FROM tasks WHERE project_id = ?').all(project.id).map(taskOf) });
  const entries = db.prepare("SELECT * FROM projects WHERE area = ? AND status != 'archived'").all(area).map(projectOf).map(entryOf);
  // A card stays on its project when that is archived or moved to another area.
  const find = (id: string | null): AreaEntry | null => {
    if (!id) return null;
    const known = entries.find((entry) => entry.project.id === id);
    const project = known ? null : getProject(db, id);
    return known ?? (project && entryOf(project));
  };
  return {
    id: area,
    owner: { project: null, area: areaOwner(db, area) },
    groups: areaGroups(entries, today),
    links: () => [],
    itemOf: () => (source) => {
      const whole = find(idIn(source, 'status'));
      if (whole) return projectItem(whole, today);
      const next = find(idIn(source, 'next'));
      return next?.project.nextMove.trim() ? nextItem(next.project) : null;
    },
    lookOf: (source) => {
      const project = find(idIn(source, 'project'))?.project;
      return project ? { title: project.name, color: RAG_COLORS[project.rag] } : null;
    },
    newsApart: true,
    tasks: entries.flatMap((entry) => [...entry.tasks]),
  };
}

/** Puts groups on a canvas, their top left corner at a point, and remembers what they were made from. Answers the card made from each source. */
function put(db: Database.Database, canvasId: string, groups: readonly MapGroup[], corner: { x: number; y: number }, now: string): Map<string, string> {
  const map = layOut(groups, corner);
  const remember = db.prepare('INSERT OR IGNORE INTO canvas_sources (canvas_id, source) VALUES (?, ?)');
  const segmentIds = map.segments.map((segment) => {
    const id = randomUUID();
    insertRow(db, 'segments', { ...segment, follows: segment.source !== null, id, canvasId, createdAt: now });
    return id;
  });
  return new Map(
    map.cards.map(({ source, text, segment, x, y }) => {
      const id = randomUUID();
      insertRow(db, 'thoughts', { id, canvasId, segmentId: segmentIds[segment], content: text, source, follows: true, x, y, createdAt: now, updatedAt: now });
      remember.run(canvasId, source);
      return [source, id];
    })
  );
}

/** Adds the arrows that are not there yet. */
function connect(db: Database.Database, links: MapDrawing['links'], cards: ReadonlyMap<string, string>): void {
  const insert = db.prepare('INSERT OR IGNORE INTO connections (id, source_thought_id, target_thought_id, label) VALUES (?, ?, ?, NULL)');
  links.forEach(({ from, to }) => insert.run(randomUUID(), cards.get(from), cards.get(to)));
}

/** Draws the canvas unless that was done before, however it looks by now. */
function drawOnce(db: Database.Database, subject: Subject, now: string): void {
  const { project, area } = subject.owner;
  const { changes } = db.prepare('INSERT OR IGNORE INTO canvases (id, project_id, area, drawn_at) VALUES (?, ?, ?, ?)').run(subject.id, project?.id ?? null, project ? null : area?.area, now);
  if (changes === 0) return;
  const cards = put(db, subject.id, subject.groups, { x: 0, y: 0 }, now);
  connect(db, subject.links(new Set(cards.keys())), cards);
}

/** What there is now that was never on the canvas, in the groups it would be drawn in. */
function newsOf(db: Database.Database, subject: Subject): MapGroup[] {
  const before = new Set(db.prepare('SELECT source FROM canvas_sources WHERE canvas_id = ?').pluck().all(subject.id) as string[]);
  return subject.groups.map((group) => ({ ...group, items: group.items.filter((item) => !before.has(item.source)) })).filter((group) => group.items.length > 0);
}

const GONE = { label: "No longer in the project's notes", tone: 'gone' } as const;

/** Every card with what its source says now: its state, and its words unless Ali wrote others. */
function brought(thoughts: readonly Thought[], subject: Subject): Thought[] {
  const itemOf = subject.itemOf(thoughts.flatMap((thought) => thought.source ?? []));
  return thoughts.map((thought) => {
    if (thought.source === null) return thought;
    const item = itemOf(thought.source);
    if (item) return { ...thought, content: thought.follows ? item.text : thought.content, state: item.live };
    return { ...thought, state: idIn(thought.source, 'line') === null ? null : GONE };
  });
}

const dressed = (segments: readonly Segment[], subject: Subject): Segment[] => segments.map((segment) => (segment.follows && segment.source ? { ...segment, ...subject.lookOf(segment.source) } : segment));

function read(db: Database.Database, subject: Subject): OwnedCanvas {
  const canvas: Canvas = getCanvas(db, subject.id);
  return { ...canvas, segments: dressed(canvas.segments, subject), thoughts: brought(canvas.thoughts, subject), ...subject.owner, news: newsOf(db, subject).reduce((sum, group) => sum + group.items.length, 0) };
}

/** Whose canvas: a project, by its id, or an area. */
export type CanvasOwner = { projectId: string } | { area: Area };

/** Null when there is no such project, or no canvas for that area. */
function subjectOf(db: Database.Database, owner: CanvasOwner, today: string): Subject | null {
  if ('area' in owner) return hasCanvas(owner.area) ? areaSubject(db, owner.area, today) : null;
  const project = getProject(db, owner.projectId);
  return project && projectSubject(db, project, today);
}

/** The canvas, drawn now if it never was. */
export function openCanvas(db: Database.Database, owner: CanvasOwner, now: string, today: string): OwnedCanvas | null {
  return db
    .transaction(() => {
      const subject = subjectOf(db, owner, today);
      if (!subject) return null;
      drawOnce(db, subject, now);
      return read(db, subject);
    })
    .immediate();
}

const NEWS_APART = 96;
const NEWS_COLOR = '#4573d2';

/** Puts what there is by now that was never on the canvas to the right of everything, and moves nothing. */
export function addNews(db: Database.Database, owner: CanvasOwner, now: string, today: string): OwnedCanvas | null {
  return db
    .transaction(() => {
      const subject = subjectOf(db, owner, today);
      if (!subject) return null;
      drawOnce(db, subject, now);
      const news = newsOf(db, subject);
      if (news.length > 0) {
        const before = getCanvas(db, subject.id);
        const right = [...before.segments.map((segment) => segment.x + segment.width), ...before.thoughts.map((thought) => thought.x + CARD_WIDTH)];
        const top = [...before.segments, ...before.thoughts].map((thing) => thing.y);
        const corner = right.length > 0 ? { x: Math.max(...right) + NEWS_APART, y: Math.min(...top) } : { x: 0, y: 0 };
        const groups = subject.newsApart ? news : [{ title: `New on ${formatDay(today)}`, color: NEWS_COLOR, items: news.flatMap((group) => group.items) }];
        const added = put(db, subject.id, groups, corner, now);
        const cards = new Map([...before.thoughts.flatMap((thought): [string, string][] => (thought.source ? [[thought.source, thought.id]] : [])), ...added]);
        // Only arrows that reach a new card: one Ali took off between two old ones stays off.
        connect(db, subject.links(new Set(cards.keys())).filter((link) => added.has(link.from) || added.has(link.to)), cards);
      }
      return read(db, subject);
    })
    .immediate();
}

/** The canvases of the areas that have one, then of all projects that are not archived, in the portfolio's order, each drawn now if it never was. */
export function listCanvases(db: Database.Database, now: string, today: string): CanvasGlance[] {
  return db
    .transaction(() => {
      const projects = db
        .prepare("SELECT * FROM projects WHERE status != 'archived'")
        .all()
        .map(projectOf)
        .sort((a, b) => AREAS.indexOf(a.area) - AREAS.indexOf(b.area) || byPlace(a, b));
      const areas = AREAS.filter((area) => hasCanvas(area) && projects.some((project) => project.area === area));
      return [...areas.map((area) => areaSubject(db, area, today)), ...projects.map((project) => projectSubject(db, project, today))].map((subject): CanvasGlance => {
        drawOnce(db, subject, now);
        const canvas = read(db, subject);
        return {
          ...subject.owner,
          openTasks: subject.tasks.filter(isOpen).length,
          overdue: subject.tasks.filter((task) => isOverdue(task, today)).length,
          segments: canvas.segments.map(({ id, title, color, x, y, width, height }) => ({ id, title, color, x, y, width, height })),
          thoughts: canvas.thoughts.map(({ id, segmentId, x, y, content, state }) => ({ id, segmentId, x, y, height: cardHeight(content, state) })),
        };
      });
    })
    .immediate();
}
