import { useState, type FormEvent } from 'react';
import { ScreenShell } from '../components/ScreenShell';
import { LoadError } from '../components/LoadError';
import { Loading } from '../components/Loading';
import { BuildBlocksField } from '../components/settings/BuildBlocksField';
import { AreaNames } from '../components/settings/AreaNames';
import { ApiKeys } from '../components/settings/ApiKeys';
import { useToast } from '../components/Toast';
import { useSettings, useUpdateSettings } from '../api/settings';
import { useReportError } from '../api/errors';
import { WEEKDAY_NAMES } from '../lib/labels';
import type { Settings } from '../shared/exec/schemas';
import type { SettingsUpdate } from '../shared/exec/todaySchemas';
import { CARD, ERROR_TEXT, HINT, PRIMARY, SECTION_TITLE, SMALL_FIELD, chip } from '../components/ui';

const FIELD = SMALL_FIELD;

const scheduleOf = (settings: Settings): SettingsUpdate => ({
  workDays: settings.workDays,
  deepWorkStart: settings.deepWorkStart,
  deepWorkMinutes: settings.deepWorkMinutes,
  shutdownTime: settings.shutdownTime,
  officeStart: settings.officeStart,
  officeEnd: settings.officeEnd,
  buildBlocks: settings.buildBlocks,
});

function TimeField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 py-2.5 text-sm">
      <span className="font-medium">{label}</span>
      <input type="time" value={value} onChange={(e) => onChange(e.target.value)} className={FIELD} />
    </label>
  );
}

function ScheduleForm({ initial, pending, onSave }: { initial: SettingsUpdate; pending: boolean; onSave: (schedule: SettingsUpdate) => void }) {
  const [schedule, setSchedule] = useState(initial);
  const set = (patch: Partial<SettingsUpdate>) => setSchedule((current) => ({ ...current, ...patch }));
  const toggleDay = (day: number, on: boolean) =>
    set({ workDays: on ? [...schedule.workDays, day].sort((a, b) => a - b) : schedule.workDays.filter((other) => other !== day) });
  const reversed = schedule.officeStart >= schedule.officeEnd;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!reversed && !pending) onSave(schedule);
  };
  return (
    <form aria-label="Schedule" onSubmit={submit} className="space-y-5">
      <fieldset className={`${CARD} space-y-3`}>
        <legend className="sr-only">Work days</legend>
        <p aria-hidden="true" className={SECTION_TITLE}>Work days</p>
        <p className={HINT}>The days you plan one thing to finish, and focus time.</p>
        <div className="flex flex-wrap gap-2">
          {WEEKDAY_NAMES.map((name, day) => (
            <label key={name} className={`${chip(schedule.workDays.includes(day))} cursor-pointer has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand`}>
              <input type="checkbox" checked={schedule.workDays.includes(day)} onChange={(e) => toggleDay(day, e.target.checked)} className="sr-only" />
              {name}
            </label>
          ))}
        </div>
      </fieldset>
      <div className={CARD}>
        <p className={SECTION_TITLE}>Hours</p>
        <p className={`${HINT} mb-1`}>Today uses these to decide what to show at each moment of the day.</p>
        <div className="divide-y divide-line dark:divide-edge">
      <TimeField label="Deep work starts" value={schedule.deepWorkStart} onChange={(deepWorkStart) => set({ deepWorkStart })} />
      <label className="flex items-center justify-between gap-3 py-2.5 text-sm">
        <span className="font-medium">Deep work minutes</span>
        <input type="number" min={15} max={240} value={schedule.deepWorkMinutes} onChange={(e) => set({ deepWorkMinutes: Number(e.target.value) })} className={`${FIELD} w-24`} />
      </label>
      <TimeField label="Close the day at" value={schedule.shutdownTime} onChange={(shutdownTime) => set({ shutdownTime })} />
      <TimeField label="Office opens" value={schedule.officeStart} onChange={(officeStart) => set({ officeStart })} />
      <TimeField label="Office closes" value={schedule.officeEnd} onChange={(officeEnd) => set({ officeEnd })} />
        </div>
        {reversed && <p role="alert" className={`${ERROR_TEXT} pt-2`}>Office hours must start before they end.</p>}
      </div>
      <div className={CARD}>
        <BuildBlocksField value={schedule.buildBlocks} onChange={(buildBlocks) => set({ buildBlocks })} />
      </div>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={reversed || pending} className={PRIMARY}>
          {pending ? 'Saving…' : 'Save settings'}
        </button>
        <span className={HINT}>Nothing above changes until you save.</span>
      </div>
    </form>
  );
}

/** Spec D Phase 4: a minimal panel for the times, the work days and the build blocks. The time zone and week start are fixed. */
export default function SettingsScreen() {
  const settings = useSettings();
  const update = useUpdateSettings();
  const report = useReportError();
  const toast = useToast();
  return (
    <ScreenShell title="Settings">
      {!settings.data && !settings.isError && <Loading what="the settings" lines={5} />}
      {settings.isError && <LoadError what="the schedule" error={settings.error} onRetry={() => void settings.refetch()} />}
      {settings.data && (
        <ScheduleForm
          initial={scheduleOf(settings.data)}
          pending={update.isPending}
          onSave={(schedule) => update.mutate(schedule, { onSuccess: () => toast.show('Settings saved.'), onError: report('save the settings') })}
        />
      )}
      <AreaNames />
      {settings.data && <ApiKeys timeZone={settings.data.timezone} />}
    </ScreenShell>
  );
}
