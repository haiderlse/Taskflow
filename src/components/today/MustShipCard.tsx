import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useUpdateMustShip } from '../../api/mustShips';
import { useReportError } from '../../api/errors';
import { MUST_SHIP_STATUS_LABELS } from '../../lib/labels';
import { hhmmToMinutes } from '../../shared/exec/time';
import type { Outcome, Settings } from '../../shared/exec/schemas';
import type { MustShip, MustShipPatch } from '../../shared/exec/todaySchemas';
import { MustShipForm } from '../mustShip/MustShipForm';
import { BADGE, CARD, HERO_TITLE, OVERLINE, PRIMARY, SECONDARY, SMALL_BUTTON } from '../ui';

type Props = { mustShip: MustShip; outcome: Outcome | null; outcomes: Outcome[]; settings: Settings; mode: 'start' | 'grade' };

const BUTTON = SMALL_BUTTON;

/** "08:35–10:05" from the settings' start and length. */
function windowLabel(start: string, minutes: number): string {
  const end = hhmmToMinutes(start) + minutes;
  return `${start}–${String(Math.floor(end / 60) % 24).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
}

/** Spec C "Today" item 2: title large, definition in one line, the outcome it serves, the window, the primary action. */
export function MustShipCard({ mustShip, outcome, outcomes, settings, mode }: Props) {
  const update = useUpdateMustShip();
  const report = useReportError();
  const [editing, setEditing] = useState(false);
  const planned = mustShip.status === 'planned';
  const save = (patch: MustShipPatch, onSuccess?: () => void) => update.mutate({ id: mustShip.id, patch }, { onSuccess, onError: report('update the Must Ship') });

  if (editing) {
    return (
      <div className={CARD}>
        <MustShipForm outcomes={outcomes} initial={mustShip} submitLabel="Save Must Ship" pending={update.isPending} onCancel={() => setEditing(false)} onSubmit={(fields) => save(fields, () => setEditing(false))} />
      </div>
    );
  }
  return (
    <section aria-label="Must Ship" className={`${CARD} space-y-2 md:p-6`}>
      <p className={OVERLINE}>
        Must Ship{!planned && <span className={`${BADGE} ml-2`}>{MUST_SHIP_STATUS_LABELS[mustShip.status]}</span>}
      </p>
      <h2 className={HERO_TITLE}>{mustShip.title}</h2>
      {mustShip.definitionOfDone && <p className="truncate text-ink-muted">{mustShip.definitionOfDone}</p>}
      {outcome && <p className="text-sm">For: {outcome.title}</p>}
      <p className="text-sm text-ink-muted">Deep work {windowLabel(settings.deepWorkStart, settings.deepWorkMinutes)}</p>
      <div className="flex flex-wrap items-center gap-2 pt-2">
        {planned && mode === 'start' && (
          <Link to="/focus" className={PRIMARY}>Start deep work</Link>
        )}
        {planned && mode === 'grade' && (
          <>
            <button type="button" className={PRIMARY} onClick={() => save({ status: 'shipped' })}>Mark shipped</button>
            <Link to="/focus" className={SECONDARY}>Start another session</Link>
          </>
        )}
        {planned && <button type="button" className={BUTTON} onClick={() => setEditing(true)}>Edit</button>}
        {planned && <button type="button" className={BUTTON} onClick={() => save({ date: null })}>Put back</button>}
      </div>
    </section>
  );
}
