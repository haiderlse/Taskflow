import express, { Router, type RequestHandler } from 'express';
import type Database from 'better-sqlite3';
import { ok, ApiError } from '../http';
import { nowIso } from '../clock';
import { contextOf } from '../actor';
import { captureSchema, type CaptureResult } from '../../../src/shared/exec/captureSchemas';
import { SHARED_BODY_LIMIT_BYTES, sharedTextSchema, type SharedTextResult } from '../../../src/shared/exec/sharedTextSchemas';
import { capture } from '../sources/store';
import { captureOfSharedText, type SharedTextInput } from '../sources/sharedText';

/** Where a phone posts shared text, under /api/exec. */
export const SHARED_TEXT_PATH = '/capture/text';

/**
 * Reads the body of a share, as text or as JSON, and refuses one over 64 KB
 * before parsing it. The router puts these in front of its general parser,
 * after the caller is known.
 */
export const sharedTextBody: RequestHandler[] = [
  express.text({ type: 'text/plain', limit: SHARED_BODY_LIMIT_BYTES }),
  express.json({ limit: SHARED_BODY_LIMIT_BYTES }),
];

const NOT_TEXT = 'send the shared text as text/plain, or as JSON { "text": "…" } with Content-Type: application/json';

function sharedTextOf(body: unknown): SharedTextInput {
  if (typeof body === 'string') return { text: body };
  if (body === null || typeof body !== 'object') throw new ApiError(400, 'VALIDATION', NOT_TEXT);
  return sharedTextSchema.parse(body);
}

/** The line a phone shows after sharing. */
function messageOf(result: CaptureResult, title: string): string {
  if (!result.duplicate) return `Captured: ${result.task?.title ?? title}`;
  return result.task ? `Already captured: ${result.task.title}` : `Already captured and deleted, so not filed again: ${title}`;
}

/** The one door in: 201 for a new inbox task, 200 when the source was captured before. */
export function captureRouter(db: Database.Database, clock: () => string = nowIso): Router {
  const router = Router();

  router.post('/', (req, res) => {
    const ctx = contextOf(req, clock());
    const result = capture(db, captureSchema.parse(req.body), ctx);
    ok(res, result, result.duplicate ? 200 : 201);
  });

  /** The same door for a phone's share sheet: one piece of text in, one line to show out. */
  router.post('/text', (req, res) => {
    const ctx = contextOf(req, clock());
    const input = captureOfSharedText(sharedTextOf(req.body));
    const result = capture(db, input, ctx);
    const data: SharedTextResult = { ...result, message: messageOf(result, input.title) };
    // `message` is repeated beside `data` so a Shortcut can read it with one "Get Dictionary Value".
    res.status(result.duplicate ? 200 : 201).json({ success: true, data, message: data.message });
  });

  return router;
}
