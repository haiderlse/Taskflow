import { Link } from 'react-router-dom';
import { ScreenShell } from '../components/ScreenShell';
import { EmptyState } from '../components/EmptyState';
import { LINK } from '../components/ui';

export default function NotFound() {
  return (
    <ScreenShell title="Nothing here">
      <EmptyState title="This address does not lead to a screen.">
        <p>It may be an old link. Everything is reachable from the menu.</p>
        <p className="mt-3 flex flex-wrap justify-center gap-4">
          <Link to="/" className={LINK}>
            Back to Today
          </Link>
          <Link to="/tasks" className={LINK}>
            All tasks
          </Link>
        </p>
      </EmptyState>
    </ScreenShell>
  );
}
