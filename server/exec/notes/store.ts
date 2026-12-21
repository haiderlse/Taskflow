import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { insertRow, toEntity, updateRow, type Bindable } from '../rows';
import { ApiError } from '../http';
import { writeContext, type Stamp, type Write } from '../actor';
import { recordChanges, recordEvent } from '../events/store';
import { linkKey, NOTE_LINK_TYPES, type Note, type NoteCreate, type NoteLink, type NoteLinkType, type NoteLinkView, type NoteListQuery, type NotePatch, type NoteRef } from '../../../src/shared/exec/noteSchemas';

type NoteRow = Omit<Note, 'links'>;

/** Where each kind of linked item lives. A literal map, so a table name never comes from a request. */
const LINKED: Record<NoteLinkType, 'tasks' | 'people' | 'projects'> = { task: 'tasks', person: 'people', project: 'projects' };

/** Tasks first, then people, then projects. */
const TYPE_ORDER = `CASE l.entity_type WHEN 'task' THEN 0 WHEN 'person' THEN 1 ELSE 2 END`;

/** A note's links with the current name of each item; a link whose item is gone is left out. */
function linksOf(db: Database.Database, noteId: string): NoteLinkView[] {
  return db
    .prepare(
      `SELECT l.entity_type AS entityType, l.entity_id AS entityId, COALESCE(t.title, pe.name, pr.name) AS title
       FROM note_links l
       LEFT JOIN tasks t ON l.entity_type = 'task' AND t.id = l.entity_id
       LEFT JOIN people pe ON l.entity_type = 'person' AND pe.id = l.entity_id
       LEFT JOIN projects pr ON l.entity_type = 'project' AND pr.id = l.entity_id
       WHERE l.note_id = ? AND COALESCE(t.id, pe.id, pr.id) IS NOT NULL
       ORDER BY ${TYPE_ORDER}, title COLLATE NOCASE, l.entity_id`
    )
    .all(noteId) as NoteLinkView[];
}

/** Every link as the history writes it (`person:<id>`), in a fixed order. */
function linkKeys(db: Database.Database, noteId: string): string[] {
  const rows = db.prepare(`SELECT l.entity_type AS entityType, l.entity_id AS entityId FROM note_links l WHERE l.note_id = ? ORDER BY ${TYPE_ORDER}, l.entity_id`).all(noteId) as NoteLink[];
  return rows.map(linkKey);
}

const withLinks = (db: Database.Database, row: unknown): Note => {
  const note = toEntity<NoteRow>(row);
  return { ...note, links: linksOf(db, note.id) };
};

export function getNote(db: Database.Database, id: string): Note | null {
  const row = db.prepare('SELECT * FROM notes WHERE id = ?').get(id);
  return row ? withLinks(db, row) : null;
}

/** A note with no date sorts by the day it was written. */
const NEWEST_FIRST = `COALESCE(n.date, substr(n.created_at, 1, 10)) DESC, n.created_at DESC, n.id`;

/** Newest first by the day each note is about. Filters combine. */
export function listNotes(db: Database.Database, query: NoteListQuery = {}): Note[] {
  const clauses: string[] = [];
  const params: Bindable[] = [];
  if (query.kind) {
    clauses.push('n.kind = ?');
    params.push(query.kind);
  }
  if (query.entityType && query.entityId) {
    clauses.push('EXISTS (SELECT 1 FROM note_links l WHERE l.note_id = n.id AND l.entity_type = ? AND l.entity_id = ?)');
    params.push(query.entityType, query.entityId);
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  return db.prepare(`SELECT n.* FROM notes n ${where} ORDER BY ${NEWEST_FIRST}`).all(...params).map((row) => withLinks(db, row));
}

/** The notes tied to one task, person or project, newest first: what that item's own view lists. */
export function listNoteRefs(db: Database.Database, entityType: NoteLinkType, entityId: string): NoteRef[] {
  return db
    .prepare(
      `SELECT n.id, n.kind, n.title, n.date FROM notes n JOIN note_links l ON l.note_id = n.id
       WHERE l.entity_type = ? AND l.entity_id = ? ORDER BY ${NEWEST_FIRST}`
    )
    .all(entityType, entityId) as NoteRef[];
}

const target = (id: string) => ({ entityType: 'note' as const, entityId: id, projectId: null });

/** A note is tied only to what exists. The refusal names the link, so a caller with several knows which. */
function assertExists(db: Database.Database, link: NoteLink): void {
  if (db.prepare(`SELECT 1 FROM ${LINKED[link.entityType]} WHERE id = ?`).get(link.entityId) === undefined) {
    throw new ApiError(400, 'VALIDATION', `no such ${link.entityType} to link the note to`, { entityType: link.entityType, entityId: link.entityId });
  }
}

const insertLink = (db: Database.Database, noteId: string, link: NoteLink, now: string) =>
  db.prepare('INSERT OR IGNORE INTO note_links (note_id, entity_type, entity_id, created_at) VALUES (?, ?, ?, ?)').run(noteId, link.entityType, link.entityId, now);

export function createNote(db: Database.Database, input: NoteCreate, stamp: Stamp): Note {
  const ctx = writeContext(stamp);
  const id = randomUUID();
  const { links, ...fields } = input;
  return db
    .transaction((): Note => {
      links.forEach((link) => assertExists(db, link));
      insertRow(db, 'notes', { ...fields, id, createdAt: ctx.now, updatedAt: ctx.now });
      links.forEach((link) => insertLink(db, id, link, ctx.now));
      const note = getNote(db, id) as Note;
      const keys = linkKeys(db, id);
      recordEvent(db, { ...target(id), kind: 'created', after: { title: note.title, kind: note.kind, ...(keys.length > 0 ? { links: keys } : {}) } }, ctx);
      return note;
    })
    .immediate();
}

/** Null when there is no such note. */
export function patchNote(db: Database.Database, id: string, patch: NotePatch, stamp: Stamp): Note | null {
  const ctx = writeContext(stamp);
  return db.transaction((): Note | null => {
    const current = db.prepare('SELECT * FROM notes WHERE id = ?').get(id);
    if (!current) return null;
    updateRow(db, 'notes', id, { ...patch, updatedAt: ctx.now });
    const note = getNote(db, id) as Note;
    const { links: _links, ...after } = note;
    recordChanges(db, target(id), toEntity<NoteRow>(current), after, {}, ctx);
    return note;
  })();
}

/** Changes the links inside one transaction and logs the list before and after; logs nothing when it did not change. */
function changeLinks(db: Database.Database, id: string, ctx: Write, change: () => void): Note {
  const before = linkKeys(db, id);
  change();
  const after = linkKeys(db, id);
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    db.prepare('UPDATE notes SET updated_at = ? WHERE id = ?').run(ctx.now, id);
    recordEvent(db, { ...target(id), kind: 'changed', before: { links: before }, after: { links: after } }, ctx);
  }
  return getNote(db, id) as Note;
}

const exists = (db: Database.Database, id: string): boolean => db.prepare('SELECT 1 FROM notes WHERE id = ?').get(id) !== undefined;

/** Ties the note to one more item. A link that is already there changes nothing. Null when there is no such note. */
export function addNoteLink(db: Database.Database, id: string, link: NoteLink, stamp: Stamp): Note | null {
  const ctx = writeContext(stamp);
  return db
    .transaction((): Note | null => {
      if (!exists(db, id)) return null;
      assertExists(db, link);
      return changeLinks(db, id, ctx, () => insertLink(db, id, link, ctx.now));
    })
    .immediate();
}

/** Null when there is no such note; `not_linked` when the note is not tied to that item. */
export function removeNoteLink(db: Database.Database, id: string, link: NoteLink, stamp: Stamp): Note | 'not_linked' | null {
  const ctx = writeContext(stamp);
  return db
    .transaction((): Note | 'not_linked' | null => {
      if (!exists(db, id)) return null;
      const remove = db.prepare('DELETE FROM note_links WHERE note_id = ? AND entity_type = ? AND entity_id = ?');
      let removed = 0;
      const note = changeLinks(db, id, ctx, () => {
        removed = remove.run(id, link.entityType, link.entityId).changes;
      });
      return removed === 0 ? 'not_linked' : note;
    })
    .immediate();
}

const isType = (value: string): value is NoteLinkType => (NOTE_LINK_TYPES as readonly string[]).includes(value);

/** Puts a note's links back to a list the history recorded (`person:<id>`, …): what undoing a link change does. */
export function restoreNoteLinks(db: Database.Database, id: string, keys: unknown, now: string): void {
  db.prepare('DELETE FROM note_links WHERE note_id = ?').run(id);
  for (const key of Array.isArray(keys) ? keys : []) {
    const [entityType, ...rest] = String(key).split(':');
    if (isType(entityType) && rest.length > 0) insertLink(db, id, { entityType, entityId: rest.join(':') }, now);
  }
  db.prepare('UPDATE notes SET updated_at = ? WHERE id = ?').run(now, id);
}
