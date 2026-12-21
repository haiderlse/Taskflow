import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { insertRow, placeholders, toEntity, updateRow } from '../rows';
import { ApiError } from '../http';
import { writeContext, type Stamp, type Write } from '../actor';
import { recordChanges, recordEvent } from '../events/store';
import { listNoteRefs } from '../notes/store';
import { countsByPerson, createPersonFinder, keysOf, personKey, tasksOfPerson, upsertPatch } from '../../../src/shared/exec/people';
import { OPEN_STATUSES, type Task } from '../../../src/shared/exec/schemas';
import type { PersonCreate, PersonDetail, PersonPatch, PersonRecord, PersonSummary, PersonUpsert, PersonUpsertResult } from '../../../src/shared/exec/peopleSchemas';

const toPerson = (row: unknown): PersonRecord => toEntity<PersonRecord>(row, 'people');

export function getPerson(db: Database.Database, id: string): PersonRecord | null {
  const row = db.prepare('SELECT * FROM people WHERE id = ?').get(id);
  return row ? toPerson(row) : null;
}

/** Everyone, by name. */
export function listPeople(db: Database.Database): PersonRecord[] {
  return db.prepare('SELECT * FROM people ORDER BY name COLLATE NOCASE, id').all().map(toPerson);
}

/** The person who goes by this name, as a name or an alias, whatever its case. */
export function findPersonByName(db: Database.Database, name: string): PersonRecord | null {
  return createPersonFinder(listPeople(db))(name);
}

/** The first other person who already goes by one of these names. */
export function takenBy(db: Database.Database, names: Pick<PersonRecord, 'name' | 'aliases'>, exceptId?: string): PersonRecord | null {
  const wanted = new Set(keysOf(names));
  return listPeople(db).find((other) => other.id !== exceptId && keysOf(other).some((key) => wanted.has(key))) ?? null;
}

/** Open tasks that name anyone at all: the only ones a person's lists and counts can hold. */
function openTasksWithNames(db: Database.Database): Task[] {
  return db
    .prepare(`SELECT * FROM tasks WHERE status IN (${placeholders(OPEN_STATUSES.length)}) AND (asked_by IS NOT NULL OR owner_name IS NOT NULL)`)
    .all(...OPEN_STATUSES)
    .map((row) => toEntity<Task>(row, 'tasks'));
}

/** Everyone, each with how many open asks came from them and how many tasks wait on them. */
export function listPersonSummaries(db: Database.Database): PersonSummary[] {
  const people = listPeople(db);
  const counts = countsByPerson(people, openTasksWithNames(db));
  return people.map((person) => ({ ...person, openAsks: counts.get(person.id)?.openAsks ?? 0, openWaiting: counts.get(person.id)?.openWaiting ?? 0 }));
}

/** The person with the open tasks they asked for, the tasks waiting on them and the notes tied to them. Null for nobody. */
export function getPersonDetail(db: Database.Database, id: string): PersonDetail | null {
  const person = getPerson(db, id);
  return person ? { person, ...tasksOfPerson(person, openTasksWithNames(db)), linkedNotes: listNoteRefs(db, 'person', id) } : null;
}

const target = (person: PersonRecord) => ({ entityType: 'person' as const, entityId: person.id, projectId: null });

/** A person's own name is never also their alias. */
const withoutName = (name: string, aliases: readonly string[]): string[] => aliases.filter((alias) => personKey(alias) !== personKey(name));

/** Two people never share a name or an alias: a task that says "Sara" must mean one of them. */
function assertFree(db: Database.Database, names: Pick<PersonRecord, 'name' | 'aliases'>, exceptId?: string): void {
  const other = takenBy(db, names, exceptId);
  if (other) {
    throw new ApiError(409, 'CONFLICT', `${other.name} already goes by that name or alias; change that person, or pick another name`, { personId: other.id });
  }
}

function insertPerson(db: Database.Database, input: PersonCreate, ctx: Write): PersonRecord {
  const fields = { ...input, aliases: withoutName(input.name, input.aliases) };
  assertFree(db, fields);
  const id = randomUUID();
  insertRow(db, 'people', { ...fields, id, createdAt: ctx.now, updatedAt: ctx.now });
  const person = getPerson(db, id) as PersonRecord;
  recordEvent(db, { ...target(person), kind: 'created', after: { name: person.name } }, ctx);
  return person;
}

/** Writes the fields that differ and logs them; a patch that changes nothing writes and logs nothing. */
function changePerson(db: Database.Database, current: PersonRecord, patch: PersonPatch, ctx: Write): PersonRecord {
  const name = patch.name ?? current.name;
  const next = { ...patch, aliases: withoutName(name, patch.aliases ?? current.aliases) };
  const changed = Object.entries(next).filter(([field, value]) => JSON.stringify(value) !== JSON.stringify(current[field as keyof PersonRecord]));
  if (changed.length === 0) return current;
  assertFree(db, { name, aliases: next.aliases }, current.id);
  updateRow(db, 'people', current.id, { ...Object.fromEntries(changed), updatedAt: ctx.now });
  const person = getPerson(db, current.id) as PersonRecord;
  recordChanges(db, target(person), current, person, {}, ctx);
  return person;
}

export function createPerson(db: Database.Database, input: PersonCreate, stamp: Stamp): PersonRecord {
  const ctx = writeContext(stamp);
  // IMMEDIATE: the look for a namesake and the insert see one state.
  return db.transaction(() => insertPerson(db, input, ctx)).immediate();
}

/** Null when there is no such person. */
export function patchPerson(db: Database.Database, id: string, patch: PersonPatch, stamp: Stamp): PersonRecord | null {
  const ctx = writeContext(stamp);
  return db
    .transaction((): PersonRecord | null => {
      const current = getPerson(db, id);
      return current ? changePerson(db, current, patch, ctx) : null;
    })
    .immediate();
}

/**
 * Creates the person, or updates the one who already goes by the name (see
 * `upsertPatch` for what an update changes). Sending the same thing twice
 * changes nothing the second time.
 */
export function upsertPerson(db: Database.Database, input: PersonUpsert, stamp: Stamp): PersonUpsertResult {
  const ctx = writeContext(stamp);
  return db
    .transaction((): PersonUpsertResult => {
      const known = findPersonByName(db, input.name);
      if (known) return { person: changePerson(db, known, upsertPatch(known, input), ctx), created: false };
      const fresh = { name: input.name, aliases: input.aliases ?? [], org: input.org ?? '', role: input.role ?? '', notes: input.notes ?? '' };
      return { person: insertPerson(db, fresh, ctx), created: true };
    })
    .immediate();
}
