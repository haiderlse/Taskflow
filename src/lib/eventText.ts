import type { Event } from '../shared/exec/eventSchemas';
import { formatDay, isCalendarDate } from '../shared/exec/dates';

/** One history row in plain words: what changed, on what, from what to what. */

const ENTITY_WORDS: Record<Event['entityType'], string> = { project: 'Project', milestone: 'Milestone', task: 'Task', update: 'Update', person: 'Person', note: 'Note', goal: 'Goal' };

/** Stamps the server sets alongside a status change; they add nothing a reader wants. */
const QUIET_FIELDS = new Set(['processedAt', 'delegatedAt', 'closedAt', 'rolledAt', 'rollCount', 'updatedAt']);

const FIELD_WORDS: Record<string, string> = {
  rag: 'RAG',
  projectId: 'project',
  milestoneId: 'milestone',
  taskId: 'task',
  sortOrder: 'position',
  notes: 'notes',
  ownerName: 'owner',
};

const fieldWord = (field: string): string => FIELD_WORDS[field] ?? field.replace(/([A-Z])/g, ' $1').toLowerCase();

const MAX = 60;

function valueText(field: string, value: unknown, names: ReadonlyMap<string, string>, today?: string): string {
  if (value === null || value === undefined || value === '') return 'none';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value !== 'string') return 'changed';
  if (field.endsWith('Id')) return names.get(value) ?? 'another one';
  if (field === 'area') return names.get(value) ?? value;
  if (isCalendarDate(value)) return formatDay(value, today);
  const text = value.replace(/\s+/g, ' ').replaceAll('_', ' ');
  return text.length > MAX ? `${text.slice(0, MAX - 1)}…` : text;
}

function changes(event: Event, names: ReadonlyMap<string, string>, today?: string): string {
  const before = event.before ?? {};
  const after = event.after ?? {};
  const all = Object.keys({ ...before, ...after });
  const shown = all.filter((field) => !QUIET_FIELDS.has(field));
  return (shown.length > 0 ? shown : all)
    .map((field) => {
      const long = typeof before[field] === 'object' || typeof after[field] === 'object' || field === 'notes' || field === 'body';
      return long && before[field] !== null && after[field] !== null
        ? `${fieldWord(field)} edited`
        : `${fieldWord(field)} ${valueText(field, before[field], names, today)} → ${valueText(field, after[field], names, today)}`;
    })
    .join(', ');
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The thing the event is about: its current name when known, else the name the event itself recorded. */
function subject(event: Event, names: ReadonlyMap<string, string>): string {
  const recorded = text(event.after?.title) || text(event.after?.name) || text(event.before?.title) || text(event.before?.name);
  const name = names.get(event.entityId) ?? recorded;
  const word = ENTITY_WORDS[event.entityType];
  return name ? `${word} “${name}”` : word;
}

/** `names` maps the ids on the page (project, milestones, tasks) to their titles; a date in another year than `today` shows its year. */
export function describeEvent(event: Event, names: ReadonlyMap<string, string>, today?: string): string {
  const what = subject(event, names);
  switch (event.kind) {
    case 'created':
      // An update has no title; its kind (decision, risk, status…) says what was added.
      return event.entityType === 'update' && text(event.after?.kind) ? `Update added (${text(event.after?.kind)})` : `${what} added`;
    case 'deleted':
      return `${what} deleted`;
    case 'received':
      return `${what} received`;
    case 'chased':
      return `${what} chased; chase again ${valueText('followUpDate', event.after?.followUpDate, names, today)}`;
    case 'undone':
      return `Undid a change to ${what.charAt(0).toLowerCase()}${what.slice(1)}: ${changes(event, names, today)}`;
    default:
      return `${what}: ${changes(event, names, today)}`;
  }
}

/** A change can be put back unless it is a creation or is itself an undo. */
export const canUndo = (event: Event): boolean => event.kind !== 'created' && event.kind !== 'undone';
