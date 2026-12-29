import { useState } from 'react';
import { LoadError } from '../LoadError';
import { MustShipForm } from '../mustShip/MustShipForm';
import { useCreateMustShip, useMustShips } from '../../api/mustShips';
import { useReportError } from '../../api/errors';
import type { Outcome, Project } from '../../shared/exec/schemas';
import { SECTION_TITLE } from '../ui';

/** Spec C "Projects" (§17): planned outputs with no date yet, waiting to become a day's Must Ship. */
export function Candidates({ project, outcomes }: { project: Project; outcomes: Outcome[] }) {
  const candidates = useMustShips({ date: 'none', project: project.id, status: ['planned'] });
  const create = useCreateMustShip();
  const report = useReportError();
  const [formKey, setFormKey] = useState(0);
  const list = candidates.data ?? [];
  return (
    <section aria-label="Things to finish next" className="space-y-2">
      <h2 className={SECTION_TITLE}>Things to finish next</h2>
      {candidates.isError ? (
        <LoadError what="candidates" error={candidates.error} onRetry={() => void candidates.refetch()} />
      ) : !candidates.isSuccess ? (
        <p className="text-ink-muted">Loading candidates…</p>
      ) : (
        <>
          {list.length === 0 && <p className="text-ink-muted">Nothing waiting. What you add here is offered when you pick one thing to finish.</p>}
          <ul>{list.map((candidate) => <li key={candidate.id}>{candidate.title}</li>)}</ul>
        </>
      )}
      <MustShipForm
        key={formKey}
        outcomes={outcomes}
        submitLabel="Add it"
        pending={create.isPending}
        onSubmit={(fields) =>
          create.mutate({ ...fields, context: project.context, date: null, projectId: project.id }, { onSuccess: () => setFormKey((key) => key + 1), onError: report('add the candidate') })
        }
      />
    </section>
  );
}
