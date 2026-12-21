import type { ApiError } from '../api/client';
import { errorMessage } from '../api/errors';
import { SECONDARY } from './ui';

type Props = { what: string; error: ApiError; onRetry: () => void };

/** A read failed: say what, in plain words, and offer to try again instead of showing an empty screen. */
export function LoadError({ what, error, onRetry }: Props) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100">
      <p className="min-w-0 flex-1">Could not load {what}: {errorMessage(error)}</p>
      <button type="button" onClick={onRetry} className={SECONDARY}>Try again</button>
    </div>
  );
}
