import type { Task } from '../shared/exec/schemas';
import { Overlay } from './Overlay';
import { QuickAddForm } from './quickAdd/QuickAddForm';
import { useToast } from './Toast';

type Props = { open: boolean; projectId?: string | null; onClose: () => void };

/** The one Add box, from any page: the menu's button, the one in a phone's bottom bar, or the `c` key. */
export function CaptureDialog({ open, projectId = null, onClose }: Props) {
  const toast = useToast();
  if (!open) return null;
  const added = (task: Task, projectName: string | null) => toast.show(`Added to ${projectName ?? 'the Inbox'}: "${task.title}"`);
  return (
    <Overlay label="Add task" onClose={onClose}>
      <div className="px-4 pb-4"><QuickAddForm projectId={projectId} onAdded={added} onDone={onClose} /></div>
    </Overlay>
  );
}
