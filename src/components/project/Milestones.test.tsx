import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Milestones } from './Milestones';
import { MILESTONE_DRAG_TYPE } from './MilestoneSection';
import { renderWithProviders } from '../../test/render';
import { stubFetch, json, failure } from '../../test/fetch';
import { makeBrief, makeMilestone, makeProject, makeTask } from '../../test/fixtures';

afterEach(() => vi.unstubAllGlobals());

function plan() {
  const project = makeProject({ name: 'Eluvo', context: 'build' });
  const beta = makeMilestone({ projectId: project.id, title: 'Private beta', status: 'done', sortOrder: 1, dueDate: '2026-11-20' });
  const signOff = makeMilestone({ projectId: project.id, title: 'Coach sign-off', status: 'active', sortOrder: 2, startDate: '2026-12-07', dueDate: '2026-12-18', definitionOfDone: 'Kiran has signed' });
  const pilot = makeMilestone({ projectId: project.id, title: 'Pilot', sortOrder: 3 });
  const wording = makeTask({ projectId: project.id, milestoneId: signOff.id, title: 'Sign off the wording', status: 'waiting', ownerName: 'Kiran', dueDate: '2026-12-10' });
  const colours = makeTask({ projectId: project.id, milestoneId: signOff.id, title: 'Brand colours', status: 'later' });
  const domain = makeTask({ projectId: project.id, title: 'Renew the domain', status: 'later', dueDate: '2026-12-20' });
  const brief = makeBrief({
    project,
    milestones: [
      { milestone: beta, done: 2, total: 2, openTasks: [] },
      { milestone: signOff, done: 1, total: 3, openTasks: [wording, colours] },
      { milestone: pilot, done: 0, total: 0, openTasks: [] },
    ],
    otherTasks: [domain],
  });
  return { project, beta, signOff, pilot, wording, colours, domain, brief };
}

const serve = () => stubFetch((_url, init) => json(init?.method === 'POST' ? makeTask() : {}, init?.method === 'POST' ? 201 : 200));
const writes = (calls: ReturnType<typeof serve>) => calls.filter((call) => call.method !== 'GET');

describe('Milestones', () => {
  it('lists milestones in order with dates, progress and open tasks; a closed one starts folded', () => {
    const { brief } = plan();
    serve();
    renderWithProviders(<Milestones brief={brief} />);
    const sections = within(screen.getByRole('region', { name: 'Milestones' })).getAllByRole('region').map((region) => region.getAttribute('aria-label'));
    expect(sections).toEqual(['Private beta', 'Coach sign-off', 'Pilot', 'Other tasks']);

    const signOff = screen.getByRole('region', { name: 'Coach sign-off' });
    expect(signOff).toHaveTextContent('Mon 7 Dec to Fri 18 Dec');
    expect(signOff).toHaveTextContent('Done when: Kiran has signed');
    expect(within(signOff).getByRole('progressbar')).toHaveAttribute('aria-valuetext', '1 of 3 done');
    expect(signOff).toHaveTextContent('Sign off the wording · with Kiran');
    expect(within(signOff).getByText('overdue')).toBeInTheDocument();
    expect(within(signOff).getByRole('button', { name: /Coach sign-off/, expanded: true })).toBeInTheDocument();

    const beta = screen.getByRole('region', { name: 'Private beta' });
    expect(within(beta).getByRole('button', { name: /Private beta/, expanded: false })).toBeInTheDocument();
    expect(within(beta).queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('region', { name: 'Pilot' })).toHaveTextContent('no dates');
    expect(screen.getByRole('region', { name: 'Pilot' })).toHaveTextContent('No open tasks.');
  });

  it('folds and unfolds a milestone', async () => {
    const { brief } = plan();
    serve();
    renderWithProviders(<Milestones brief={brief} />);
    const signOff = screen.getByRole('region', { name: 'Coach sign-off' });
    await userEvent.click(within(signOff).getByRole('button', { name: /Coach sign-off/, expanded: true }));
    expect(within(signOff).queryByText('Brand colours')).toBeNull();
    await userEvent.click(within(signOff).getByRole('button', { name: /Coach sign-off/, expanded: false }));
    expect(within(signOff).getByText('Brand colours')).toBeInTheDocument();
  });

  it('adds a task inline: captured, then filed under the project and milestone as later', async () => {
    const { brief, project, signOff } = plan();
    const created = makeTask();
    const calls = stubFetch((_url, init) => json(created, init?.method === 'POST' ? 201 : 200));
    renderWithProviders(<Milestones brief={brief} />);
    const field = screen.getByRole('textbox', { name: 'New task in Coach sign-off' });
    await userEvent.type(field, 'Print the banner{enter}');
    await waitFor(() => expect(writes(calls)).toHaveLength(2));
    expect(writes(calls)).toEqual([
      { url: '/api/exec/tasks', method: 'POST', body: { title: 'Print the banner', context: 'build' } },
      { url: `/api/exec/tasks/${created.id}`, method: 'PATCH', body: { projectId: project.id, milestoneId: signOff.id, status: 'later' } },
    ]);
    await waitFor(() => expect(field).toHaveValue(''));
  });

  it('adds a task to no milestone, and keeps the text when the save fails', async () => {
    const { brief, project } = plan();
    const created = makeTask();
    const calls = stubFetch((_url, init) => json(created, init?.method === 'POST' ? 201 : 200));
    renderWithProviders(<Milestones brief={brief} />);
    await userEvent.type(screen.getByRole('textbox', { name: 'New task in no milestone' }), 'File the invoice{enter}');
    await waitFor(() => expect(writes(calls).at(-1)?.body).toEqual({ projectId: project.id, milestoneId: null, status: 'later' }));

    vi.unstubAllGlobals();
    stubFetch(() => failure(500, 'INTERNAL', 'internal server error'));
    const field = screen.getByRole('textbox', { name: 'New task in Pilot' });
    await userEvent.type(field, 'Recruit five coaches{enter}');
    expect(await screen.findByRole('status')).toHaveTextContent('Could not add the task: internal server error');
    expect(field).toHaveValue('Recruit five coaches');
  });

  it('takes the capture back when filing it fails, so trying again does not leave two', async () => {
    const { brief } = plan();
    const created = makeTask();
    const calls = stubFetch((_url, init) => {
      if (init?.method === 'POST') return json(created, 201);
      return init?.method === 'PATCH' ? failure(400, 'VALIDATION', 'milestone not found') : json({ id: created.id });
    });
    renderWithProviders(<Milestones brief={brief} />);
    const field = screen.getByRole('textbox', { name: 'New task in Pilot' });
    await userEvent.type(field, 'Recruit five coaches{enter}');
    expect(await screen.findByRole('status')).toHaveTextContent('Could not add the task: milestone not found');
    expect(writes(calls).map((call) => [call.method, call.url])).toEqual([
      ['POST', '/api/exec/tasks'],
      ['PATCH', `/api/exec/tasks/${created.id}`],
      ['DELETE', `/api/exec/tasks/${created.id}`],
    ]);
    expect(field).toHaveValue('Recruit five coaches');
  });

  it('puts the saved due date back when a new one cannot be saved', async () => {
    const { brief } = plan();
    stubFetch((_url, init) => (init?.method === 'PATCH' ? failure(500, 'INTERNAL', 'internal server error') : json({})));
    renderWithProviders(<Milestones brief={brief} />);
    const due = screen.getByLabelText('Due date of Renew the domain');
    fireEvent.change(due, { target: { value: '2026-12-24' } });
    fireEvent.blur(due);
    expect(await screen.findByRole('status')).toHaveTextContent('Could not set the due date: internal server error');
    expect(due).toHaveValue('2026-12-20');
  });

  it('closes a task when it is ticked, and shows the tick at once', async () => {
    const { brief, colours } = plan();
    const calls = serve();
    renderWithProviders(<Milestones brief={brief} />);
    const box = screen.getByRole('checkbox', { name: 'Done: Brand colours' });
    await userEvent.click(box);
    expect(box).toBeChecked();
    await waitFor(() => expect(writes(calls)).toEqual([{ url: `/api/exec/tasks/${colours.id}`, method: 'PATCH', body: { status: 'done' } }]));
  });

  it('offers Undo after a tick, and takes the task back through its history', async () => {
    const { brief, colours } = plan();
    const calls = stubFetch((url, init) => {
      if (url.endsWith(`/tasks/${colours.id}/events`)) return json([{ id: 'event-done', kind: 'status_changed', after: { status: 'done' } }]);
      return json(init?.method === 'POST' ? { task: colours } : {});
    });
    renderWithProviders(<Milestones brief={brief} />);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Done: Brand colours' }));
    expect(await screen.findByText('Done: "Brand colours"')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST' && call.url === '/api/exec/events/event-done/undo')).toBe(true));
    expect(await screen.findByText('Back on the list: "Brand colours"')).toBeInTheDocument();
  });

  it('takes the tick off again and says why when closing fails', async () => {
    const { brief } = plan();
    stubFetch(() => failure(400, 'VALIDATION', 'ownerName is required when a task is delegated or waiting'));
    renderWithProviders(<Milestones brief={brief} />);
    const box = screen.getByRole('checkbox', { name: 'Done: Brand colours' });
    await userEvent.click(box);
    expect(await screen.findByRole('status')).toHaveTextContent('Could not close the task: ownerName is required when a task is delegated or waiting');
    expect(box).not.toBeChecked();
  });

  it('sets, moves and clears a due date when focus leaves the field, and not before', async () => {
    const { brief, colours, domain } = plan();
    const calls = serve();
    renderWithProviders(<Milestones brief={brief} />);
    const due = screen.getByLabelText('Due date of Brand colours');
    fireEvent.change(due, { target: { value: '2026-12-16' } });
    expect(writes(calls)).toEqual([]);
    fireEvent.blur(due);
    await waitFor(() => expect(writes(calls)).toEqual([{ url: `/api/exec/tasks/${colours.id}`, method: 'PATCH', body: { dueDate: '2026-12-16' } }]));

    const other = screen.getByLabelText('Due date of Renew the domain');
    expect(other).toHaveValue('2026-12-20');
    fireEvent.blur(other);
    expect(writes(calls)).toHaveLength(1);
    fireEvent.change(other, { target: { value: '' } });
    fireEvent.blur(other);
    await waitFor(() => expect(writes(calls).at(-1)).toEqual({ url: `/api/exec/tasks/${domain.id}`, method: 'PATCH', body: { dueDate: null } }));
  });

  it('changes a milestone status from its header', async () => {
    const { brief, pilot } = plan();
    const calls = serve();
    renderWithProviders(<Milestones brief={brief} />);
    await userEvent.selectOptions(screen.getByLabelText('Status of Pilot'), 'Active');
    await waitFor(() => expect(writes(calls)).toEqual([{ url: `/api/exec/milestones/${pilot.id}`, method: 'PATCH', body: { status: 'active' } }]));
  });

  it('reorders with Up and Down, which stop at the ends', async () => {
    const { brief, signOff, pilot } = plan();
    const calls = serve();
    renderWithProviders(<Milestones brief={brief} />);
    expect(screen.getByRole('button', { name: 'Move Pilot down' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Move Pilot up' }));
    await waitFor(() => expect(writes(calls)).toEqual([{ url: `/api/exec/milestones/${pilot.id}/reorder`, method: 'POST', body: { position: 2 } }]));
    await userEvent.click(screen.getByRole('button', { name: 'Move Coach sign-off down' }));
    await waitFor(() => expect(writes(calls).at(-1)).toEqual({ url: `/api/exec/milestones/${signOff.id}/reorder`, method: 'POST', body: { position: 3 } }));
    await userEvent.click(screen.getByRole('button', { name: /Private beta/, expanded: false }));
    expect(screen.getByRole('button', { name: 'Move Private beta up' })).toBeDisabled();
  });

  it('reorders by dragging one milestone onto another, and ignores other drags and a drop on itself', async () => {
    const { brief, pilot } = plan();
    const calls = serve();
    renderWithProviders(<Milestones brief={brief} />);
    const drop = (target: HTMLElement, data: Record<string, string>) =>
      fireEvent.drop(target, { dataTransfer: { getData: (type: string) => data[type] ?? '', types: Object.keys(data) } });
    drop(screen.getByRole('region', { name: 'Private beta' }), { [MILESTONE_DRAG_TYPE]: pilot.id });
    await waitFor(() => expect(writes(calls)).toEqual([{ url: `/api/exec/milestones/${pilot.id}/reorder`, method: 'POST', body: { position: 1 } }]));
    drop(screen.getByRole('region', { name: 'Pilot' }), { [MILESTONE_DRAG_TYPE]: pilot.id });
    drop(screen.getByRole('region', { name: 'Coach sign-off' }), { 'text/plain': 'something else' });
    expect(writes(calls)).toHaveLength(1);
  });

  it('takes no second drop while a move is still being saved', async () => {
    const { brief, pilot, beta } = plan();
    const calls = stubFetch(() => new Promise<Response>(() => undefined));
    renderWithProviders(<Milestones brief={brief} />);
    const drop = (target: HTMLElement, id: string) =>
      fireEvent.drop(target, { dataTransfer: { getData: (type: string) => (type === MILESTONE_DRAG_TYPE ? id : ''), types: [MILESTONE_DRAG_TYPE] } });
    drop(screen.getByRole('region', { name: 'Private beta' }), pilot.id);
    await waitFor(() => expect(writes(calls)).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Move Coach sign-off down' })).toBeDisabled());
    drop(screen.getByRole('region', { name: 'Pilot' }), beta.id);
    expect(writes(calls)).toHaveLength(1);
  });

  it('carries the milestone id when a drag starts', () => {
    const { brief, pilot } = plan();
    serve();
    renderWithProviders(<Milestones brief={brief} />);
    const setData = vi.fn();
    const handle = within(screen.getByRole('region', { name: 'Pilot' })).getByRole('heading', { name: /Pilot/ }).parentElement as HTMLElement;
    expect(handle).toHaveAttribute('draggable', 'true');
    fireEvent.dragStart(handle, { dataTransfer: { setData, effectAllowed: '' } });
    expect(setData).toHaveBeenCalledWith(MILESTONE_DRAG_TYPE, pilot.id);
  });

  it('edits a milestone and refuses a start after the due date', async () => {
    const { brief, signOff } = plan();
    const calls = serve();
    renderWithProviders(<Milestones brief={brief} />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit Coach sign-off' }));
    const form = screen.getByRole('form', { name: 'Save milestone' });
    fireEvent.change(within(form).getByLabelText('Starts'), { target: { value: '2026-12-19' } });
    expect(within(form).getByRole('alert')).toHaveTextContent('The start is after the due date.');
    expect(within(form).getByRole('button', { name: 'Save milestone' })).toBeDisabled();
    fireEvent.change(within(form).getByLabelText('Due'), { target: { value: '2026-12-21' } });
    const title = within(form).getByLabelText('Milestone');
    await userEvent.clear(title);
    await userEvent.type(title, 'Coach sign-off and brand');
    await userEvent.click(within(form).getByRole('button', { name: 'Save milestone' }));
    await waitFor(() =>
      expect(writes(calls)).toEqual([
        {
          url: `/api/exec/milestones/${signOff.id}`,
          method: 'PATCH',
          body: { title: 'Coach sign-off and brand', startDate: '2026-12-19', dueDate: '2026-12-21', definitionOfDone: 'Kiran has signed', kind: 'milestone', ownerName: null },
        },
      ])
    );
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Save milestone' })).toBeNull());
  });

  it('asks before deleting a milestone, and can be talked out of it', async () => {
    const { brief, pilot } = plan();
    const calls = serve();
    renderWithProviders(<Milestones brief={brief} />);
    await userEvent.click(screen.getByRole('button', { name: 'Delete Pilot' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Delete Pilot?' });
    expect(dialog).toHaveTextContent('Its tasks stay in the project');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep it' }));
    expect(writes(calls)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Delete Pilot' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete milestone' }));
    await waitFor(() => expect(writes(calls)).toEqual([{ url: `/api/exec/milestones/${pilot.id}`, method: 'DELETE', body: undefined }]));
  });

  it('adds a milestone with a due date', async () => {
    const { project } = plan();
    const calls = serve();
    renderWithProviders(<Milestones brief={makeBrief({ project })} />);
    expect(screen.getByText(/No milestones yet/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add milestone or gate' }));
    const form = screen.getByRole('form', { name: 'Add milestone' });
    expect(within(form).getByRole('button', { name: 'Add milestone' })).toBeDisabled();
    await userEvent.type(within(form).getByLabelText('Milestone'), 'Public launch');
    fireEvent.change(within(form).getByLabelText('Due'), { target: { value: '2027-01-15' } });
    await userEvent.click(within(form).getByRole('button', { name: 'Add milestone' }));
    await waitFor(() =>
      expect(writes(calls)).toEqual([
        { url: `/api/exec/projects/${project.id}/milestones`, method: 'POST', body: { title: 'Public launch', startDate: null, dueDate: '2027-01-15', definitionOfDone: '', kind: 'milestone', ownerName: null } },
      ])
    );
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Add milestone' })).toBeNull());
  });

  it('adds a gate with its owner and what must be true to pass', async () => {
    const { project } = plan();
    const calls = serve();
    renderWithProviders(<Milestones brief={makeBrief({ project })} />);
    await userEvent.click(screen.getByRole('button', { name: 'Add milestone or gate' }));
    await userEvent.selectOptions(screen.getByLabelText('Kind'), 'gate');
    const form = screen.getByRole('form', { name: 'Add gate' });
    await userEvent.type(within(form).getByLabelText('Gate'), 'Sign the lease?');
    fireEvent.change(within(form).getByLabelText('Decide by'), { target: { value: '2027-01-15' } });
    await userEvent.type(within(form).getByLabelText('What must be true to pass'), 'Rent agreed');
    await userEvent.type(within(form).getByLabelText('Owner'), 'Umair');
    await userEvent.click(within(form).getByRole('button', { name: 'Add gate' }));
    await waitFor(() =>
      expect(writes(calls).map((call) => call.body)).toEqual([{ title: 'Sign the lease?', startDate: null, dueDate: '2027-01-15', definitionOfDone: 'Rent agreed', kind: 'gate', ownerName: 'Umair' }])
    );
  });

  it('decides a gate with a note, and offers no Done in its status', async () => {
    const project = makeProject();
    const gate = makeMilestone({ projectId: project.id, title: 'Sign the lease?', kind: 'gate', ownerName: 'Umair', definitionOfDone: 'Rent agreed', decision: 'hold', decisionNote: 'Rent too high' });
    const calls = serve();
    renderWithProviders(<Milestones brief={makeBrief({ project, milestones: [{ milestone: gate, done: 0, total: 0, openTasks: [] }] })} />);
    const section = screen.getByRole('region', { name: 'Sign the lease?' });
    expect(section).toHaveTextContent('Gate: Hold');
    expect(section).toHaveTextContent('Owner: Umair');
    expect(section).toHaveTextContent('To pass: Rent agreed');
    expect(section).toHaveTextContent('On hold. Rent too high');
    expect(within(section).queryByRole('option', { name: 'Done' })).toBeNull();
    expect(within(section).queryByRole('progressbar')).toBeNull();
    await userEvent.type(within(section).getByLabelText('Why (optional)'), 'Rent came down');
    await userEvent.click(within(section).getByRole('button', { name: 'Go' }));
    await waitFor(() => expect(writes(calls)).toEqual([{ url: `/api/exec/milestones/${gate.id}`, method: 'PATCH', body: { decision: 'go', decisionNote: 'Rent came down' } }]));
  });

  it('says how a gate was decided, and takes the decision back', async () => {
    const project = makeProject();
    const gate = makeMilestone({ projectId: project.id, title: 'Sign the lease?', kind: 'gate', status: 'done', decision: 'go', decisionNote: 'Rent agreed', decidedAt: '2026-12-10T05:00:00.000Z' });
    const calls = serve();
    renderWithProviders(<Milestones brief={makeBrief({ project, milestones: [{ milestone: gate, done: 0, total: 0, openTasks: [] }] })} />);
    await userEvent.click(screen.getByRole('button', { name: /Sign the lease/, expanded: false }));
    expect(screen.getByRole('region', { name: 'Sign the lease?' })).toHaveTextContent('Decided: Go on Thu 10 Dec. Rent agreed');
    await userEvent.click(screen.getByRole('button', { name: 'Take back the decision on Sign the lease?' }));
    await waitFor(() => expect(writes(calls)[0].body).toEqual({ decision: null, status: 'active' }));
  });
});
