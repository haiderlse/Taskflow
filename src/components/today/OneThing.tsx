import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useCreateMustShip, useUpdateMustShip } from '../../api/mustShips';
import { useReportError } from '../../api/errors';
import { MUST_SHIP_STATUS_LABELS } from '../../lib/labels';
import { contextOf } from '../../shared/exec/week';
import type { TodayMode } from '../../shared/exec/today';
import type { Context, Outcome, Settings } from '../../shared/exec/schemas';
import { hhmmToMinutes, minutesToHhmm } from '../../shared/exec/time';
import type { DayView, MustShip, MustShipPatch } from '../../shared/exec/todaySchemas';
import { MustShipForm } from '../mustShip/MustShipForm';
import { MustShipPicker } from '../mustShip/MustShipPicker';
import { CARD, FIELD, PRIMARY, QUIET, SECONDARY } from '../ui';

type Props = { mode: TodayMode; settings: Settings; view: DayView; tomorrow: { date: string; mustShip: MustShip | null } | null };

const PROMPT = 'Pick one thing to finish today';

/** When the schedule sets time aside for it today. */
function focusTime(context: Context, settings: Settings, weekday: number): string | null {
  if (context === 'work') return `Focus time ${settings.deepWorkStart} to ${minutesToHhmm(hhmmToMinutes(settings.deepWorkStart) + settings.deepWorkMinutes)}`;
  const block = settings.buildBlocks.find((other) => other.weekday === weekday);
  return block ? `Build block ${block.start}, ${block.minutes} min` : null;
}

/** Nothing picked yet: one line to type it on. A suggestion, what "done" means and the outcome it serves are one press away. */
function Pick({ date, context, outcomes, hint }: { date: string; context: Context; outcomes: Outcome[]; hint: string }) {
  const create = useCreateMustShip();
  const report = useReportError();
  const [title, setTitle] = useState('');
  const [more, setMore] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const words = title.trim();
    if (words && !create.isPending) create.mutate({ title: words, definitionOfDone: '', outcomeId: null, context, date }, { onError: report('save that') });
  };
  if (more) {
    return (
      <div className={`${CARD} space-y-3`}>
        <MustShipPicker date={date} context={context} outcomes={outcomes} onDone={() => setMore(false)} />
        <button type="button" onClick={() => setMore(false)} className={QUIET}>Back to one line</button>
      </div>
    );
  }
  return (
    <form aria-label={PROMPT} onSubmit={submit} className="space-y-1">
      <div className="flex flex-wrap gap-2">
        <input aria-label={PROMPT} value={title} onChange={(event) => setTitle(event.target.value)} placeholder={PROMPT} maxLength={200} autoComplete="off" className={`${FIELD} min-w-0 flex-1`} />
        {title.trim() && <button type="submit" disabled={create.isPending} className={PRIMARY}>Pick</button>}
        <button type="button" onClick={() => setMore(true)} className={QUIET}>More choices</button>
      </div>
      {hint && <p className="text-sm text-ink-muted">{hint}</p>}
    </form>
  );
}

/** What was picked, on one line, with what can be done about it now. */
function Picked({ mustShip, outcomes, serves, when, live, closing }: { mustShip: MustShip; outcomes: Outcome[]; serves: string | null; when: string | null; live: boolean; closing: boolean }) {
  const update = useUpdateMustShip();
  const report = useReportError();
  const [editing, setEditing] = useState(false);
  const planned = mustShip.status === 'planned';
  const save = (patch: MustShipPatch, onSuccess?: () => void) => update.mutate({ id: mustShip.id, patch }, { onSuccess, onError: report('save that') });
  if (editing) {
    return (
      <div className={CARD}>
        <MustShipForm outcomes={outcomes} initial={mustShip} submitLabel="Save" pending={update.isPending} onCancel={() => setEditing(false)} onSubmit={(fields) => save(fields, () => setEditing(false))} />
      </div>
    );
  }
  return (
    <Line label="Finish today" title={mustShip.title} note={planned ? [mustShip.definitionOfDone, serves && `For: ${serves}`, when].filter(Boolean).join(' · ') : MUST_SHIP_STATUS_LABELS[mustShip.status]}>
      {live && <Link to="/focus" className={PRIMARY}>Resume focus</Link>}
      {planned && !live && <Link to="/focus" className={closing ? SECONDARY : PRIMARY}>{closing ? 'Focus again' : 'Focus on it'}</Link>}
      {planned && !live && <button type="button" onClick={() => save({ status: 'shipped' })} className={closing ? PRIMARY : SECONDARY}>Finished</button>}
      {planned && !live && <button type="button" onClick={() => setEditing(true)} className={QUIET}>Edit</button>}
      {planned && !live && <button type="button" onClick={() => save({ date: null })} className={QUIET}>Put back</button>}
    </Line>
  );
}

function Line({ label, title, note, children }: { label: string; title: string; note?: string; children?: ReactNode }) {
  return (
    <div className={`${CARD} flex flex-wrap items-center gap-x-4 gap-y-3 py-3`}>
      <p className="min-w-[12rem] flex-1 [overflow-wrap:anywhere]">
        <span className="text-ink-muted">{label}: </span>
        <span className="font-medium">{title}</span>
        {note && <span className="block text-sm text-ink-muted">{note}</span>}
      </p>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

/**
 * The one thing to finish today, as one line. In office hours it is the work one, outside them the build one;
 * after the day is closed it says what tomorrow holds.
 */
export function OneThing({ mode, settings, view, tomorrow }: Props) {
  const { primary } = mode;
  const context: Context = primary.kind === 'build' ? 'build' : 'work';
  const outcomes = (view.week?.outcomes ?? []).filter((outcome) => outcome.slot !== null && outcome.status === 'active' && contextOf(outcome.category) === context);
  const picked = context === 'build' ? view.buildMustShip : view.mustShip;
  const live = view.blocks.some((block) => block.startedAt !== null && block.endedAt === null);
  const when = focusTime(context, settings, mode.clock.weekday);
  const closed = primary.kind === 'tomorrow' || (primary.kind === 'build' && Boolean(view.day?.shutdownAt));
  return (
    <section aria-label="One thing" className="space-y-3">
      {closed && tomorrow && <Line label="Tomorrow is ready" title={tomorrow.mustShip?.title ?? 'nothing picked yet'} />}
      {primary.kind !== 'tomorrow' &&
        (picked ? (
          <Picked mustShip={picked} outcomes={outcomes} serves={(view.week?.outcomes ?? []).find((outcome) => outcome.id === picked.outcomeId)?.title ?? null} when={when} live={live} closing={primary.kind === 'grade'} />
        ) : (
          <>
            <Pick date={view.date} context={context} outcomes={outcomes} hint={[outcomes[0] && `This week's outcome: ${outcomes[0].title}`, when].filter(Boolean).join(' · ')} />
            {live && <Link to="/focus" className={PRIMARY}>Resume focus</Link>}
          </>
        ))}
    </section>
  );
}
