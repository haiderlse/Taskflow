import type { Source } from '../../shared/exec/captureSchemas';

type Kind = Source['kind'];

export const SOURCE_NAMES: Record<Kind, string> = {
  gmail: 'Mail',
  asana: 'Asana',
  calendar: 'Calendar',
  meeting: 'Meeting',
  whatsapp: 'WhatsApp',
  chat: 'Chat',
  'claude-duet': 'Claude Duet',
  other: 'Source',
};

const ENVELOPE = 'M2.5 4.5h11v7h-11z M2.5 5l5.5 4 5.5-4';
const CHECK = 'M8 2.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 0 0 0-11z M5.5 8.2l1.8 1.8 3.4-3.8';
const CALENDAR = 'M2.5 4h11v9.5h-11z M2.5 7h11 M5.5 2.5v3 M10.5 2.5v3';
const PEOPLE = 'M6 7.5a2 2 0 1 0 0-4a2 2 0 0 0 0 4z M2.5 13c0-2 1.6-3.5 3.5-3.5s3.5 1.5 3.5 3.5 M11 7.5a1.7 1.7 0 1 0 0-3.4 M11.5 9.6c1.3.3 2.2 1.6 2.2 3.4';
const BUBBLE = 'M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z';
const SPARK = 'M8 2.5l1.3 4.2 4.2 1.3-4.2 1.3L8 13.5l-1.3-4.2L2.5 8l4.2-1.3z';
const LINK = 'M6.5 9.5l3-3 M7 5l1.2-1.2a2.3 2.3 0 0 1 3.2 3.2L10.2 8.2 M9 11l-1.2 1.2a2.3 2.3 0 0 1-3.2-3.2L5.8 7.8';

const SHAPES: Record<Kind, string> = { gmail: ENVELOPE, asana: CHECK, calendar: CALENDAR, meeting: PEOPLE, whatsapp: BUBBLE, chat: BUBBLE, 'claude-duet': SPARK, other: LINK };

/** A small mark saying where a task came from: an envelope for mail, a tick for Asana. Never a link, so it can sit inside a row that is a button. */
export function SourceMark({ kind }: { kind: Kind }) {
  return (
    <svg role="img" aria-label={`From ${SOURCE_NAMES[kind]}`} viewBox="0 0 16 16" className="h-4 w-4 shrink-0 text-ink-muted" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
      <title>{`From ${SOURCE_NAMES[kind]}`}</title>
      <path d={SHAPES[kind]} />
    </svg>
  );
}
