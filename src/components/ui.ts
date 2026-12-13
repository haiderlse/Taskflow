/** The class strings the record screens share, so a field or a button looks the same everywhere. */
export const FIELD = 'rounded border border-line px-3 py-2 dark:border-ink-muted dark:bg-ink';
export const SMALL_FIELD = 'rounded border border-line px-2 py-1 text-sm dark:border-ink-muted dark:bg-ink';
export const PRIMARY = 'rounded bg-ink px-3 py-2 text-paper disabled:opacity-40 dark:bg-paper dark:text-ink';
export const SECONDARY = 'rounded border border-line px-3 py-1.5 text-sm disabled:opacity-40 dark:border-ink-muted';
export const QUIET = 'rounded px-2 py-1 text-sm text-ink-muted underline-offset-2 hover:text-ink hover:underline disabled:opacity-40 dark:hover:text-paper';
export const CARD = 'rounded-lg border border-line bg-paper-raised p-4 dark:border-ink-muted dark:bg-ink';

export const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;
