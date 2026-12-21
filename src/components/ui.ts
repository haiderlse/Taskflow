/** The class strings the record screens share, so a field or a button looks the same everywhere. */
export const FIELD = 'rounded-lg border border-line bg-paper-raised px-3 py-2 outline-none placeholder:text-ink-muted focus:border-brand focus:ring-2 focus:ring-brand-soft dark:border-ink-muted dark:bg-ink';
export const SMALL_FIELD = 'rounded-lg border border-line bg-paper-raised px-2 py-1 text-sm outline-none focus:border-brand dark:border-ink-muted dark:bg-ink';
export const PRIMARY = 'rounded-lg bg-brand px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-strong disabled:opacity-40';
export const SECONDARY = 'rounded-lg border border-line bg-paper-raised px-3 py-1.5 text-sm hover:bg-paper disabled:opacity-40 dark:border-ink-muted dark:bg-ink';
export const QUIET = 'rounded px-2 py-1 text-sm text-ink-muted underline-offset-2 hover:text-ink hover:underline disabled:opacity-40 dark:hover:text-paper';
export const CARD = 'rounded-xl border border-line bg-paper-raised p-4 dark:border-ink-muted dark:bg-ink';
/** A soft grey label: a status, a type, a tag. */
export const PILL = 'inline-flex items-center rounded-md bg-paper px-2 py-0.5 text-xs text-ink dark:bg-ink-muted/30 dark:text-paper';
/** The columns of a task table from the tablet up: name, status, type, asked by, due. The header and every row share it. */
export const TASK_COLUMNS = '@4xl:grid-cols-[minmax(0,1fr)_7.5rem_7.5rem_10rem_8.5rem]';

export const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;
