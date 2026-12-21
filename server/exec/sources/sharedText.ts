import { createHash } from 'node:crypto';
import { ApiError } from '../http';
import { captureSchema, sourceInputSchema, type Capture, type SourceKind } from '../../../src/shared/exec/captureSchemas';
import { CUT_MARKER, SHARED_NOTES_MAX, SHARED_TITLE_MAX } from '../../../src/shared/exec/sharedTextSchemas';

export type SharedTextInput = { text: string; url?: string | null; app?: string };

export const EMPTY_TEXT = 'text is empty: send the shared text as text/plain, or as JSON { "text": "…" }';

/** Apps whose shares are filed under their own kind. Every other share is `other`. */
const KIND_BY_APP: Readonly<Record<string, SourceKind>> = { whatsapp: 'whatsapp', gmail: 'gmail' };

const LINK = /https?:\/\/[^\s<>"']+/i;
/** What a sentence puts after a link: "(see https://example.com/a)." */
const TRAILING = /[.,;:!?)\]}]+$/;

const sha256 = (value: string): string => createHash('sha256').update(value, 'utf8').digest('hex');

/** `text` cut to `max` characters without splitting a character that takes two. */
function cut(text: string, max: number): string {
  const head = text.slice(0, max);
  const last = head.charCodeAt(head.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? head.slice(0, -1) : head;
}

/** The line as a title: whole when it fits, otherwise cut after the last whole word, with "…". */
function titleOf(line: string): string {
  if (line.length <= SHARED_TITLE_MAX) return line;
  const room = SHARED_TITLE_MAX - 1;
  const head = cut(line, room);
  const wholeWords = /\s/.test(line.charAt(room)) ? head : head.slice(0, Math.max(head.search(/\s\S*$/), 0));
  // One long word (a link, say) has no boundary worth cutting at: keep what fits.
  const kept = wholeWords.trimEnd().length >= room / 2 ? wholeWords.trimEnd() : head;
  return `${kept}…`;
}

/** The whole text as notes, or as much as fits with a line saying it was cut. */
function notesOf(text: string): string {
  if (text.length <= SHARED_NOTES_MAX) return text;
  return `${cut(text, SHARED_NOTES_MAX - CUT_MARKER.length).trimEnd()}${CUT_MARKER}`;
}

/** The first http(s) link in the text, when it is one a source can keep. */
function linkIn(text: string): string | null {
  const found = LINK.exec(text)?.[0].replace(TRAILING, '');
  const checked = found === undefined ? null : sourceInputSchema.shape.url.safeParse(found);
  return checked?.success && checked.data !== null && URL.canParse(checked.data) ? checked.data : null;
}

/**
 * A share from a phone as a capture. The title is the first line that is not
 * empty; the notes are the whole text when it says more than the title does.
 * The source is named by the link, or by the text when there is none, so the
 * same share sent twice is recognised as one.
 */
export function captureOfSharedText(input: SharedTextInput): Capture {
  const sentUrl = input.url ?? null;
  const body = input.text.replace(/\r\n?/g, '\n').trim();
  const text = body === '' ? (sentUrl ?? '') : body;
  if (text === '') throw new ApiError(400, 'VALIDATION', EMPTY_TEXT);

  const firstLine = text.split('\n', 1)[0].trim();
  const title = titleOf(firstLine);
  const link = sentUrl ?? linkIn(text);
  const kind = KIND_BY_APP[(input.app ?? '').trim().toLowerCase()] ?? 'other';

  return captureSchema.parse({
    title,
    notes: text === title ? '' : notesOf(text),
    source: {
      kind,
      externalId: link === null ? `shared:text:${sha256(text)}` : `shared:link:${sha256(link)}`,
      url: link,
      title,
    },
  });
}
