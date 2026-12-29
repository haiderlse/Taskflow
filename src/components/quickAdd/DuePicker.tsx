import { useEffect, useState } from 'react';
import { chip, SMALL_FIELD } from '../ui';
import { formatDay } from '../../shared/exec/dates';
import type { Settings } from '../../shared/exec/schemas';
import { dueChoices } from './dueChoices';
import { DateField } from '../DateField';

type Props = {
  value: string | null;
  today: string;
  settings: Settings | undefined;
  disabled?: boolean;
  /** Names the group and the date field, so two pickers on one screen can be told apart. */
  label?: string;
  /** The calendar field reports when focus leaves it, not on every keystroke: for a picker that saves as it changes. */
  commitOnBlur?: boolean;
  onChange: (date: string | null) => void;
};

/** A due date in one press: today, tomorrow, next week, or any day from the calendar. Pressing the chosen one again clears it. */
export function DuePicker({ value, today, settings, disabled = false, label = 'Due', commitOnBlur = false, onChange }: Props) {
  const [draft, setDraft] = useState(value ?? '');
  useEffect(() => setDraft(value ?? ''), [value]);
  const choices = dueChoices(today, settings);
  const custom = value !== null && !choices.some((choice) => choice.date === value);
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-2">
      {choices.map((choice) => (
        <button key={choice.label} type="button" disabled={disabled} aria-pressed={value === choice.date} title={formatDay(choice.date, today)} onClick={() => onChange(value === choice.date ? null : choice.date)} className={chip(value === choice.date)}>
          {choice.label}
        </button>
      ))}
      <DateField
        aria-label={`${label} date`}
        disabled={disabled}
        value={commitOnBlur ? draft : (value ?? '')}
        onChange={(event) => (commitOnBlur ? setDraft(event.target.value) : onChange(event.target.value || null))}
        onBlur={() => commitOnBlur && draft !== (value ?? '') && onChange(draft || null)}
        className={`${SMALL_FIELD} ${custom ? 'border-brand text-brand-strong dark:border-paper dark:text-paper' : 'text-ink-muted'}`}
      />
      {value !== null && (
        <button type="button" disabled={disabled} onClick={() => onChange(null)} className="rounded px-1.5 py-1 text-sm text-ink-muted underline-offset-2 hover:text-ink hover:underline dark:hover:text-paper">
          No date
        </button>
      )}
    </div>
  );
}
