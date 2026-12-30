import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { TimelineChart } from './TimelineChart';
import { GanttChart } from '../gantt/GanttChart';
import { GanttTable } from '../gantt/GanttTable';
import { buildGantt } from '../../shared/exec/gantt';
import { buildTimeline } from '../../shared/exec/timeline';
import { makeMilestone, makeProject } from '../../test/fixtures';

const FROM = '2026-12-13';
const TO = '2027-01-23';
const project = makeProject({ name: 'Shop', targetDate: '2027-01-20' });
const milestones = [
  makeMilestone({ projectId: project.id, title: 'Sign the lease?', kind: 'gate', dueDate: '2026-12-22', sortOrder: 1 }),
  makeMilestone({ projectId: project.id, title: 'Open?', kind: 'gate', dueDate: '2027-01-15', status: 'done', decision: 'stop', sortOrder: 2 }),
];

describe('gates on the charts', () => {
  it('are flags on the timeline, with their decision in words', () => {
    render(<MemoryRouter><TimelineChart timeline={buildTimeline({ projects: [project], milestones, tasks: [] }, FROM, TO, '2026-12-18')} zoom="month" /></MemoryRouter>);
    expect(screen.getByRole('img', { name: 'Shop: gate Sign the lease?, Tue 22 Dec, not decided' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Shop: gate Open\?, .*stop/ })).toBeInTheDocument();
  });

  it('are flags on the Gantt chart, which also shows the target date', () => {
    const gantt = { projectId: project.id, name: 'Shop', today: '2026-12-18', startDate: null, targetDate: project.targetDate, milestones, tasks: [], links: [] };
    const model = buildGantt(gantt, FROM, TO);
    render(<><GanttChart gantt={gantt} model={model} from={FROM} to={TO} zoom="month" selectedId={null} pending={null} onSelect={() => undefined} onReschedule={() => undefined} /><GanttTable name="Shop" model={model} today={gantt.today} /></>);
    expect(screen.getByRole('img', { name: 'Gate Sign the lease?, Tue 22 Dec, not decided' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /^Target date, Wed 20 Jan/ })).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /Gate: Open\?/ })).toHaveTextContent('Stop');
  });
});
