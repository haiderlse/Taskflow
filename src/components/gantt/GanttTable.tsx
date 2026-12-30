import { Fragment } from 'react';
import { formatDay } from '../../shared/exec/dates';
import { MILESTONE_STATUS_LABELS } from '../../lib/labels';
import { GATE_DECISION_LABELS, isGate } from '../../shared/exec/structure';
import type { GanttModel } from '../../shared/exec/gantt';
import { STATE_WORDS } from './words';

const day = (date: string | null, today: string): string => (date === null ? '' : formatDay(date, today));

/** The chart as a table, for a screen reader: the same rows in the same order, with their dates in words. */
export function GanttTable({ name, model, today }: { name: string; model: GanttModel; today: string }) {
  return (
    <div className="sr-only">
      {/* The wrapper is what hides it: a table ignores the one-pixel box and would widen the page. */}
      <table aria-label={`${name}: milestones and tasks by date`}>
      <thead>
        <tr>
          <th scope="col">Item</th>
          <th scope="col">Start</th>
          <th scope="col">Due</th>
          <th scope="col">State</th>
          <th scope="col">Waits on</th>
        </tr>
      </thead>
      <tbody>
        {model.groups.map((group) => (
          <Fragment key={group.key}>
            <tr>
              <th scope="row">{group.milestone ? `${isGate(group.milestone) ? 'Gate' : 'Milestone'}: ${group.title}` : group.title}</th>
              <td>{day(group.milestone?.startDate ?? null, today)}</td>
              <td>{day(group.milestone?.dueDate ?? null, today)}</td>
              <td>{group.milestone ? (group.milestone.decision ? GATE_DECISION_LABELS[group.milestone.decision] : MILESTONE_STATUS_LABELS[group.milestone.status]) : ''}</td>
              <td />
            </tr>
            {group.rows.map((row) => (
              <tr key={row.task.id}>
                <th scope="row">{row.task.title}</th>
                <td>{day(row.task.startDate, today)}</td>
                <td>{day(row.task.dueDate, today)}</td>
                <td>{STATE_WORDS[row.state]}</td>
                <td>{row.waitsOn.map((other) => `${other.title}${other.conflict ? ' (starts before it is due)' : ''}`).join('; ')}</td>
              </tr>
            ))}
          </Fragment>
        ))}
      </tbody>
      </table>
    </div>
  );
}
