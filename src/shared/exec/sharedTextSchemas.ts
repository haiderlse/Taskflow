import { z } from 'zod';
import { captureResultSchema, sourceInputSchema } from './captureSchemas';

/** The most a share may weigh on the wire, as text or as JSON. Far above what the task keeps, far below the API's general limit. */
export const SHARED_BODY_LIMIT_BYTES = 64 * 1024;

/** The task's own limits (see `fields.title` and `captureSchema.notes`); a share is cut to them instead of refused. */
export const SHARED_TITLE_MAX = 200;
export const SHARED_NOTES_MAX = 4000;

/** Ends notes that were cut, so nobody takes them for the whole text. */
export const CUT_MARKER = '\n\n[cut here: the shared text was longer]';

/** A field a phone Shortcut leaves empty arrives as "": that is the same as not sending it. */
const blankAsNull = (value: string): string | null => (value === '' ? null : value);

/**
 * What a share sheet has to give: one piece of text, and sometimes the page it
 * came from and the app it was shared out of. `text/plain` bodies are the same
 * thing with only `text`.
 */
export const sharedTextSchema = z.strictObject({
  /** The shared text. Its first line that is not empty becomes the title. May be left out when `url` is sent. */
  text: z.string().default(''),
  /** The page the text came from. Without it, the first http(s) link in the text is used. */
  url: z.string().trim().transform(blankAsNull).pipe(sourceInputSchema.shape.url.unwrap()).optional(),
  /** The app it was shared from. `whatsapp` and `gmail` are filed under their own source kind; anything else under `other`. */
  app: z.string().trim().max(60, 'app is too long').optional(),
});
export type SharedText = z.infer<typeof sharedTextSchema>;

export const sharedTextResultSchema = captureResultSchema.extend({
  /** One line to show on the phone: "Captured: …" or "Already captured: …". The answer repeats it beside `data`. */
  message: z.string(),
});
export type SharedTextResult = z.infer<typeof sharedTextResultSchema>;
