import { useState, type FormEvent } from 'react';
import { GoalFields, draftReady, type GoalDraft } from './GoalFields';
import { LinkPicker } from '../notes/LinkPicker';
import { useCreateGoal } from '../../api/goals';
import { useReportError } from '../../api/errors';
import { PRIMARY } from '../ui';

type Props = { projects: readonly { id: string; name: string }[] };

const EMPTY: GoalDraft = { title: '', why: '', area: 'business', periodStart: '', periodEnd: '', progressMode: 'projects' };

/** A title and an area, with a period and one project to start from. More projects are linked on the goal itself. */
export function NewGoalForm({ projects }: Props) {
  const create = useCreateGoal();
  const report = useReportError();
  const [draft, setDraft] = useState(EMPTY);
  const [projectId, setProjectId] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!draftReady(draft)) return;
    create.mutate(
      {
        title: draft.title.trim(),
        why: draft.why,
        area: draft.area,
        periodStart: draft.periodStart || null,
        periodEnd: draft.periodEnd || null,
        progressMode: draft.progressMode,
        projectIds: projectId ? [projectId] : [],
      },
      {
        onSuccess: () => {
          setDraft(EMPTY);
          setProjectId('');
        },
        onError: report('add the goal'),
      }
    );
  };
  return (
    <form aria-label="New goal" onSubmit={submit} className="space-y-2">
      <GoalFields draft={draft} onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))} />
      <div className="flex flex-wrap items-center gap-2">
        <LinkPicker label="Link a project" value={projectId} options={projects} onChange={setProjectId} />
        <button type="submit" disabled={!draftReady(draft) || create.isPending} className={PRIMARY}>Add goal</button>
      </div>
    </form>
  );
}
