import { Router } from 'express';
import type Database from 'better-sqlite3';
import { ok, ApiError } from '../http';
import { nowIso } from '../clock';
import { contextOf } from '../actor';
import { noteCreateSchema, noteLinkSchema, noteListQuerySchema, notePatchSchema } from '../../../src/shared/exec/noteSchemas';
import { addNoteLink, createNote, getNote, listNotes, patchNote, removeNoteLink } from '../notes/store';

/** Notes that belong to no project, and what each is tied to. */
export function notesRouter(db: Database.Database, clock: () => string = nowIso): Router {
  const router = Router();
  const notFound = () => new ApiError(404, 'NOT_FOUND', 'no such note');

  router.get('/', (req, res) => ok(res, listNotes(db, noteListQuerySchema.parse(req.query))));

  router.post('/', (req, res) => {
    const ctx = contextOf(req, clock());
    ok(res, createNote(db, noteCreateSchema.parse(req.body), ctx), 201);
  });

  router.get('/:id', (req, res) => {
    const note = getNote(db, req.params.id);
    if (!note) throw notFound();
    ok(res, note);
  });

  router.patch('/:id', (req, res) => {
    const ctx = contextOf(req, clock());
    const note = patchNote(db, req.params.id, notePatchSchema.parse(req.body), ctx);
    if (!note) throw notFound();
    ok(res, note);
  });

  /** Tie the note to a task, a person or a project. A link that already exists changes nothing. */
  router.post('/:id/links', (req, res) => {
    const ctx = contextOf(req, clock());
    const note = addNoteLink(db, req.params.id, noteLinkSchema.parse(req.body), ctx);
    if (!note) throw notFound();
    ok(res, note);
  });

  router.delete('/:id/links/:entityType/:entityId', (req, res) => {
    const ctx = contextOf(req, clock());
    const link = noteLinkSchema.parse({ entityType: req.params.entityType, entityId: req.params.entityId });
    const note = removeNoteLink(db, req.params.id, link, ctx);
    if (!note) throw notFound();
    if (note === 'not_linked') throw new ApiError(404, 'NOT_FOUND', 'the note is not linked to that');
    ok(res, note);
  });

  return router;
}
