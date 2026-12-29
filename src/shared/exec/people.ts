import { isOpen, isOwed } from './portfolio';
import { personKey, type PersonPatch, type PersonRecord, type PersonUpsert } from './peopleSchemas';
import type { Task } from './schemas';

/**
 * How tasks and people meet. A task names people in free text (`askedBy`, and
 * `ownerName` for who it waits on); a person is whoever goes by that text, as
 * a name or an alias, whatever its case. Nothing is stored on the task.
 */

export { personKey };

type Named = Pick<PersonRecord, 'id' | 'name' | 'aliases'>;

/** Every name a person goes by, as it is compared. */
export const keysOf = (person: Pick<PersonRecord, 'name' | 'aliases'>): string[] => [person.name, ...person.aliases].map(personKey);

/** For a name as written on a task, the person who goes by it; null for nobody, and for no name at all. */
export function createPersonFinder<P extends Named>(people: readonly P[]): (name: string | null | undefined) => P | null {
  const byKey = new Map<string, P>();
  // A name wins over another person's alias, should the two ever collide.
  for (const person of people) for (const alias of person.aliases) byKey.set(personKey(alias), person);
  for (const person of people) byKey.set(personKey(person.name), person);
  return (name) => (typeof name === 'string' && personKey(name) !== '' ? (byKey.get(personKey(name)) ?? null) : null);
}

const LAST = '9999-12-31';
const byDue = (a: Task, b: Task) => (a.dueDate ?? LAST).localeCompare(b.dueDate ?? LAST) || a.capturedAt.localeCompare(b.capturedAt);

export type PersonTasks = { asked: Task[]; waitingOn: Task[] };

/** The open tasks a person asked for, and the delegated or waiting tasks that wait on them; soonest due first. */
export function tasksOfPerson(person: Pick<PersonRecord, 'name' | 'aliases'>, tasks: readonly Task[]): PersonTasks {
  const keys = new Set(keysOf(person));
  const goesBy = (name: string | null): boolean => name !== null && keys.has(personKey(name));
  return {
    asked: tasks.filter((task) => isOpen(task) && goesBy(task.askedBy)).sort(byDue),
    waitingOn: tasks.filter((task) => isOwed(task) && goesBy(task.ownerName)).sort(byDue),
  };
}

export type Asker = { name: string; tasks: Task[] };

/** Whoever is named in "asked by" on an open task and goes by no person's name yet, most asks first. */
export function unlistedAskers(people: readonly Named[], tasks: readonly Task[]): Asker[] {
  const find = createPersonFinder(people);
  const byKey = new Map<string, Asker>();
  for (const task of tasks) {
    const name = task.askedBy?.trim();
    if (!name || !isOpen(task) || find(name)) continue;
    const known = byKey.get(personKey(name));
    byKey.set(personKey(name), { name: known?.name ?? name, tasks: [...(known?.tasks ?? []), task] });
  }
  return [...byKey.values()].map((asker) => ({ ...asker, tasks: [...asker.tasks].sort(byDue) })).sort((a, b) => b.tasks.length - a.tasks.length || a.name.localeCompare(b.name));
}

export type PersonCounts = { openAsks: number; openWaiting: number };

/** The same two lists as counts, for every person in one pass over the tasks. */
export function countsByPerson(people: readonly Named[], tasks: readonly Task[]): Map<string, PersonCounts> {
  const find = createPersonFinder(people);
  const counts = new Map<string, PersonCounts>(people.map((person) => [person.id, { openAsks: 0, openWaiting: 0 }]));
  const add = (person: Named | null, field: keyof PersonCounts) => {
    const current = person && counts.get(person.id);
    if (person && current) counts.set(person.id, { ...current, [field]: current[field] + 1 });
  };
  for (const task of tasks) {
    if (isOpen(task)) add(find(task.askedBy), 'openAsks');
    if (isOwed(task)) add(find(task.ownerName), 'openWaiting');
  }
  return counts;
}

/**
 * What an upsert changes on a person who is already known: the fields that
 * were sent and differ. The stored name stays; aliases are added to the ones
 * already there, never the name itself and never one known in another case.
 */
export function upsertPatch(person: PersonRecord, input: PersonUpsert): PersonPatch {
  const known = new Set(keysOf(person));
  const added = (input.aliases ?? []).filter((alias) => !known.has(personKey(alias)));
  return {
    ...(added.length > 0 ? { aliases: [...person.aliases, ...added] } : {}),
    ...(input.org !== undefined && input.org !== person.org ? { org: input.org } : {}),
    ...(input.role !== undefined && input.role !== person.role ? { role: input.role } : {}),
    ...(input.notes !== undefined && input.notes !== person.notes ? { notes: input.notes } : {}),
  };
}
