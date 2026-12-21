import { Link } from 'react-router-dom';
import type { Banner } from '../../shared/exec/today';

type Props = { banners: Banner[]; firstWeek: boolean };

const BANNER = 'flex items-center justify-between gap-3 rounded-xl border border-brand/30 bg-brand-soft px-4 py-3 font-medium text-brand-strong transition-colors hover:border-brand dark:border-brand/50 dark:bg-brand/20 dark:text-paper';
const GO = <span aria-hidden="true">→</span>;

/** Spec C "Today is time-aware": banners sit above the primary card whenever their condition holds. */
export function Banners({ banners, firstWeek }: Props) {
  return (
    <>
      {banners.includes('plan') && (
        <Link to="/plan" className={BANNER}>
          {firstWeek ? 'Plan your first week' : 'Plan this week'}
          {GO}
        </Link>
      )}
      {banners.includes('close') && (
        <Link to="/shutdown" className={BANNER}>
          Close the day
          {GO}
        </Link>
      )}
    </>
  );
}
