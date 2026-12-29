import { useTasks } from '../api/tasks';
import { Link } from 'react-router-dom';
import { LoadError } from '../components/LoadError';
import { ScreenShell } from '../components/ScreenShell';
import { QuickAddForm } from '../components/quickAdd/QuickAddForm';
import { useToast } from '../components/Toast';
import { LINK, SECTION_TITLE } from '../components/ui';

/** What the phone's home-screen icon opens: the Add box, ready to type into, and the last five that went in. */
export default function Capture() {
  const toast = useToast();
  const inbox = useTasks({ status: ['inbox'] });
  const count = inbox.data?.length ?? 0;
  const recent = (inbox.data ?? []).slice(0, 5);
  return (
    <ScreenShell title="Add a task">
      <QuickAddForm onAdded={(task, projectName) => toast.show(`Added to ${projectName ?? 'the Inbox'}: "${task.title}"`)} />
      {inbox.isError && <LoadError what="the inbox" error={inbox.error} onRetry={() => void inbox.refetch()} />}
      <div className="space-y-2">
        <h2 className={SECTION_TITLE}>Last added</h2>
        {recent.length > 0 && (
          <ul aria-label="Last added" className="divide-y divide-line text-sm dark:divide-edge">
            {recent.map((task) => <li key={task.id} className="py-2.5 [overflow-wrap:anywhere]">{task.title}</li>)}
          </ul>
        )}
        <p className="text-sm text-ink-muted" aria-live="polite">
          {`${count} in the Inbox. `}
          <Link to="/inbox" className={LINK}>Open the Inbox</Link>
        </p>
      </div>
    </ScreenShell>
  );
}
