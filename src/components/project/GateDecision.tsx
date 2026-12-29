import { useState } from 'react';
import { FIELD, HINT, LABEL, QUIET, SECONDARY } from '../ui';
import { formatDay } from '../../shared/exec/dates';
import { GATE_DECISION_LABELS } from '../../shared/exec/structure';
import { GATE_DECISIONS, type Milestone, type MilestonePatch } from '../../shared/exec/projectSchemas';

type Props = { gate: Milestone; today: string; pending: boolean; onDecide: (patch: MilestonePatch, done: () => void) => void };

/** The decision on a gate: go or stop closes it, hold keeps it open. What was decided can be taken back. */
export function GateDecision({ gate, today, pending, onDecide }: Props) {
  const [note, setNote] = useState('');
  const clear = () => setNote('');
  if (gate.decision !== null && gate.status === 'done') {
    return (
      <p className="text-sm">
        <span className="text-ink-muted">Decided: </span>
        <strong className="font-medium">{GATE_DECISION_LABELS[gate.decision]}</strong>
        {gate.decidedAt && <span className="text-ink-muted"> on {formatDay(gate.decidedAt.slice(0, 10), today)}</span>}
        {gate.decisionNote && <span>. {gate.decisionNote}</span>}
        <button type="button" disabled={pending} aria-label={`Take back the decision on ${gate.title}`} onClick={() => onDecide({ decision: null, status: 'active' }, clear)} className={`${QUIET} ml-1`}>Take back</button>
      </p>
    );
  }
  return (
    <div role="group" aria-label={`Decide ${gate.title}`} className="space-y-2">
      {gate.decision === 'hold' && <p className="text-sm"><strong className="font-medium">On hold</strong>{gate.decisionNote && `. ${gate.decisionNote}`}</p>}
      <label className="block space-y-1">
        <span className={LABEL}>Why (optional)</span>
        <input value={note} onChange={(event) => setNote(event.target.value)} maxLength={2000} className={`${FIELD} w-full text-sm`} />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        {GATE_DECISIONS.map((decision) => (
          <button key={decision} type="button" disabled={pending} onClick={() => onDecide({ decision, decisionNote: note.trim() }, clear)} className={SECONDARY}>{GATE_DECISION_LABELS[decision]}</button>
        ))}
        <span className={HINT}>Go or Stop closes the gate. Hold keeps it open.</span>
      </div>
    </div>
  );
}
