/** The class strings the record screens share, so a field or a button looks the same everywhere. */
export const FIELD = 'rounded-lg border border-line bg-paper-raised px-3 py-2 outline-none placeholder:text-ink-muted focus:border-brand focus:ring-2 focus:ring-brand-soft dark:border-ink-muted dark:bg-ink';
export const SMALL_FIELD = 'rounded-lg border border-line bg-paper-raised px-2 py-1 text-sm outline-none focus:border-brand dark:border-ink-muted dark:bg-ink';
export const PRIMARY = 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-strong active:bg-brand-strong active:brightness-95 disabled:opacity-40';
export const SECONDARY = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-line bg-paper-raised px-3 py-1.5 text-sm transition-colors hover:bg-paper active:bg-line/60 disabled:opacity-40 dark:border-ink-muted dark:bg-ink dark:hover:bg-ink-muted/25';
export const QUIET = 'inline-flex items-center rounded px-2 py-1 text-sm max-md:min-h-10 text-ink-muted underline-offset-2 hover:text-ink hover:underline disabled:opacity-40 dark:hover:text-paper';
/** For the one action on a view that cannot be taken back. */
export const DANGER = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-paper-raised px-3 py-1.5 text-sm text-red-700 transition-colors hover:bg-red-50 disabled:opacity-40 dark:border-red-900 dark:bg-ink dark:text-red-300 dark:hover:bg-red-950';
/** A small button beside a row: an action that is there when wanted and quiet until then. */
export const SMALL_BUTTON = 'inline-flex items-center justify-center gap-1 rounded-md border border-line bg-paper-raised px-2 py-1 text-xs text-ink-muted transition-colors hover:bg-paper hover:text-ink disabled:opacity-40 dark:border-ink-muted dark:bg-ink dark:hover:bg-ink-muted/25 dark:hover:text-paper';
/** The confirming press of something that cannot be taken back. */
export const DANGER_SOLID = 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-red-700 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-red-800 disabled:opacity-40';
/** A link in running text. */
export const LINK = 'rounded-sm text-brand-strong underline decoration-brand/40 underline-offset-2 hover:decoration-brand dark:text-[#a9c1f5] dark:decoration-[#a9c1f5]/40';
/** A state named on a card: shipped, blocked, done. */
export const BADGE = 'inline-flex items-center rounded-md bg-ink px-1.5 py-0.5 text-[11px] font-medium normal-case tracking-normal text-paper dark:bg-paper dark:text-ink';
/** The title of the one thing a screen is about. */
export const HERO_TITLE = 'text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]';
/** A square button that holds one icon; it always carries an aria-label. */
export const ICON_BUTTON = 'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-paper hover:text-ink disabled:opacity-40 dark:hover:bg-ink-muted/30 dark:hover:text-paper';
/** The name above a field. */
export const LABEL = 'block text-sm font-medium text-ink dark:text-paper';
/** A line of help under a field or a heading. */
export const HINT = 'text-sm text-ink-muted';
/** What went wrong, beside the field it is about. */
export const ERROR_TEXT = 'text-sm text-red-700 dark:text-red-300';
/** The heading of a section inside a screen. */
export const SECTION_TITLE = 'text-base font-semibold tracking-tight';
/** A small heading above a list: quieter than a section title. */
export const OVERLINE = 'text-xs font-medium uppercase tracking-wide text-ink-muted';
/** A choice among a few: pressed when it is the one in force. */
export const chip = (on: boolean): string =>
  `inline-flex items-center gap-1 rounded-full border px-3 py-1 text-sm transition-colors ${on ? 'border-brand bg-brand-soft font-medium text-brand-strong dark:border-paper dark:bg-paper dark:text-ink' : 'border-line bg-paper-raised text-ink-muted hover:bg-paper hover:text-ink dark:border-ink-muted dark:bg-ink dark:hover:text-paper'}`;
/** A key named in a hint. */
export const KBD = 'rounded border border-line bg-paper px-1.5 py-0.5 font-mono text-[11px] text-ink-muted dark:border-ink-muted dark:bg-ink-muted/20';
export const CARD = 'rounded-xl border border-line bg-paper-raised p-4 shadow-[0_1px_2px_rgba(30,31,33,0.04)] dark:border-ink-muted dark:bg-ink';
/** A soft grey label: a status, a type, a tag. */
export const PILL = 'inline-flex items-center rounded-md bg-paper px-2 py-0.5 text-xs text-ink dark:bg-ink-muted/30 dark:text-paper';
/** A status pill wears its status: this week stands out, waiting and delegated are someone else's move, the rest stay quiet. */
export const STATUS_PILLS: Record<string, string> = {
  this_week: 'bg-brand-soft text-brand-strong dark:bg-brand/30 dark:text-paper',
  waiting: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100',
  delegated: 'bg-violet-100 text-violet-900 dark:bg-violet-900/40 dark:text-violet-100',
};
const PILL_SHAPE = 'inline-flex items-center rounded-md px-2 py-0.5 text-xs';
export const statusPill = (status: string): string => (STATUS_PILLS[status] ? `${PILL_SHAPE} ${STATUS_PILLS[status]}` : PILL);

/** A colour for a person's initials, the same one every time for the same name. */
const FACES = ['bg-[#f06a6a]', 'bg-[#4573d2]', 'bg-[#5da283]', 'bg-[#8d84e8]', 'bg-[#d97706]', 'bg-[#0e9aa7]'];
export const faceOf = (name: string): string => FACES[[...name].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % FACES.length];
export const initialsOf = (name: string): string =>
  name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word.charAt(0).toUpperCase()).join('');
/** The columns of a task table from the tablet up: name, status, type, asked by, due. The header and every row share it. */
export const TASK_COLUMNS = '@4xl:grid-cols-[minmax(0,1fr)_7.5rem_7.5rem_10rem_8.5rem]';

export const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;
