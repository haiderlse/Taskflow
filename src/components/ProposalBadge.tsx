import { Link } from 'react-router-dom';
import { usePendingCount } from '../api/access';
import { plural } from './ui';

/** In the header: how many changes from other apps are waiting for a yes or no. Nothing when none are, or when the count cannot be read. */
export function ProposalBadge() {
  const pending = usePendingCount().data?.pending;
  if (typeof pending !== 'number' || pending <= 0) return null;
  const text = plural(pending, 'proposal');
  return (
    <Link
      to="/proposals"
      aria-label={`${text} waiting`}
      className="inline-flex items-center whitespace-nowrap rounded-full bg-amber-100 px-2.5 py-1 max-md:min-h-10 max-md:px-3.5 text-sm font-medium text-amber-900 dark:bg-amber-900 dark:text-amber-100"
    >
      {text}
    </Link>
  );
}
