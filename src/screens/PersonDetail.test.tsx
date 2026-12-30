import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderRoute } from '../test/render';
import { stubFetch, json, failure } from '../test/fetch';
import { SETTINGS, makePerson, makeProjectSummary, makeTask } from '../test/fixtures';
import type { PersonDetail, PersonRecord, PersonSummary } from '../shared/exec/peopleSchemas';

afterEach(() => vi.unstubAllGlobals());

const { openAsks: _a, openWaiting: _w, ...sara }: PersonSummary = makePerson({ name: 'Sara Example', aliases: ['Sara', 'S. Example'], org: 'Example Foods', role: 'Buyer', notes: 'Prefers a call' });
const supply = makeProjectSummary({ name: 'Supply Chain' });
const slab = makeTask({ title: 'Confirm the slab', status: 'later', askedBy: 'sara', projectId: supply.id, dueDate: '2026-12-20', notes: 'Q1 rebate.' });
const form = makeTask({ title: 'Send the signed form', status: 'waiting', ownerName: 'Sara Example' });

/** One person's page over a record that a PATCH changes. */
function api(detail: PersonDetail = { person: sara, asked: [slab], waitingOn: [form], linkedNotes: [] }, refuse?: Response) {
  let person: PersonRecord = detail.person;
  return stubFetch((url, init) => {
    const path = new URL(url, 'http://local').pathname;
    if (path.endsWith('/settings')) return json(SETTINGS);
    if (path.endsWith('/projects')) return json([supply]);
    if (path.endsWith('/people')) return json([{ ...person, openAsks: detail.asked.length, openWaiting: detail.waitingOn.length }]);
    if (path.endsWith(`/people/${sara.id}`) && init?.method === 'PATCH') {
      if (refuse) return refuse;
      person = { ...person, ...(JSON.parse(String(init.body)) as Partial<PersonRecord>) };
      return json(person);
    }
    if (path.endsWith(`/people/${sara.id}`)) return json({ ...detail, person });
    if (path.includes('/people/')) return failure(404, 'NOT_FOUND', 'no such person');
    if (path.includes('/tasks/') && !path.endsWith('/sources')) return json({ task: path.endsWith(form.id) ? form : slab, sources: [], blockedBy: [], blocks: [] });
    return json([]);
  });
}

describe('/people/:id', () => {
  it('shows who the person is and a way back to everyone', async () => {
    api();
    renderRoute(`/people/${sara.id}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Sara Example' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All people' })).toHaveAttribute('href', '/people');
    const details = screen.getByRole('form', { name: 'Details' });
    expect(within(details).getByLabelText('Name')).toHaveValue('Sara Example');
    expect(within(details).getByLabelText('Other names (separated by commas)')).toHaveValue('Sara, S. Example');
    expect(within(details).getByLabelText('Organisation')).toHaveValue('Example Foods');
    expect(within(details).getByLabelText('Role')).toHaveValue('Buyer');
    expect(within(details).getByLabelText('Notes')).toHaveValue('Prefers a call');
  });

  it('lists the open tasks they asked for and the tasks waiting on them, as task rows', async () => {
    api();
    renderRoute(`/people/${sara.id}`);
    const asked = await screen.findByRole('region', { name: 'Asked by them' });
    expect(within(asked).getAllByTestId('task-title').map((title) => title.textContent)).toEqual(['Confirm the slab']);
    expect(asked).toHaveTextContent('Supply Chain');
    const waiting = screen.getByRole('region', { name: 'Waiting on them' });
    expect(within(waiting).getAllByTestId('task-title').map((title) => title.textContent)).toEqual(['Send the signed form']);
  });

  it('says so when nothing is open either way', async () => {
    api({ person: sara, asked: [], waitingOn: [], linkedNotes: [] });
    renderRoute(`/people/${sara.id}`);
    expect(await screen.findByText('No open task was asked for by them.')).toBeInTheDocument();
    expect(screen.getByText('Nothing is waiting on them.')).toBeInTheDocument();
  });

  it('opens a task in the side panel, where the name that matched is a link to the person', async () => {
    api();
    renderRoute(`/people/${sara.id}`);
    const asked = await screen.findByRole('region', { name: 'Asked by them' });
    await userEvent.click(within(asked).getByRole('button', { name: /Confirm the slab/ }));
    const peek = await screen.findByRole('dialog', { name: 'Confirm the slab' });
    expect(within(peek).getByText('Q1 rebate.')).toBeInTheDocument();
    expect(await within(peek).findByRole('link', { name: 'Sara Example' })).toHaveAttribute('href', `/people/${sara.id}`);
    expect(peek).toHaveTextContent('Asked by Sara Example');

    await userEvent.keyboard('{Escape}');
    const waiting = screen.getByRole('region', { name: 'Waiting on them' });
    await userEvent.click(within(waiting).getByRole('button', { name: /Send the signed form/ }));
    const owed = await screen.findByRole('dialog');
    expect(owed).toHaveTextContent('Waiting on Sara Example');
    expect(within(owed).getByRole('link', { name: 'Sara Example' })).toHaveAttribute('href', `/people/${sara.id}`);
  });

  it('saves only what was changed, with the other names as a list', async () => {
    const calls = api();
    renderRoute(`/people/${sara.id}`);
    const details = await screen.findByRole('form', { name: 'Details' });
    const save = within(details).getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    await userEvent.clear(within(details).getByLabelText('Role'));
    await userEvent.type(within(details).getByLabelText('Role'), 'Head of buying');
    await userEvent.clear(within(details).getByLabelText('Other names (separated by commas)'));
    await userEvent.type(within(details).getByLabelText('Other names (separated by commas)'), 'Sara,  Saru ,');
    await userEvent.click(save);
    await waitFor(() => expect(calls.find((call) => call.method === 'PATCH')).toMatchObject({ url: `/api/exec/people/${sara.id}`, body: { role: 'Head of buying', aliases: ['Sara', 'Saru'] } }));
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
  });

  it('says why when a change is refused', async () => {
    api(undefined, failure(409, 'CONFLICT', 'Kiran Example already goes by that name or alias; change that person, or pick another name'));
    renderRoute(`/people/${sara.id}`);
    const details = await screen.findByRole('form', { name: 'Details' });
    await userEvent.type(within(details).getByLabelText('Name'), 'x');
    await userEvent.click(within(details).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Could not save the person: Kiran Example already goes by that name or alias/)).toBeInTheDocument();
  });

  it('lists the notes tied to them, each opening on the Notes screen', async () => {
    const note = { id: 'b0000000-0000-4000-8000-0000000000aa', kind: 'meeting' as const, title: 'Terms call with Sara', date: '2026-12-10' };
    api({ person: sara, asked: [], waitingOn: [], linkedNotes: [note, { id: 'b0000000-0000-4000-8000-0000000000ab', kind: 'person', title: 'About Sara', date: null }] });
    renderRoute(`/people/${sara.id}`);
    const notes = await screen.findByRole('region', { name: 'Linked notes' });
    expect(within(notes).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Terms call with Sara · Meeting · Thu 10 Dec', 'About Sara · Person']);
    expect(within(notes).getByRole('link', { name: 'Terms call with Sara' })).toHaveAttribute('href', `/notes?note=${note.id}`);
  });

  it('says so when no note is tied to them, with the way to add one', async () => {
    api();
    renderRoute(`/people/${sara.id}`);
    const notes = await screen.findByRole('region', { name: 'Linked notes' });
    expect(notes).toHaveTextContent('No notes linked.');
    expect(within(notes).getByRole('link', { name: 'Add one under Notes' })).toHaveAttribute('href', '/notes');
  });

  it('says so for an id that is nobody’s', async () => {
    api();
    renderRoute('/people/nobody');
    expect(await screen.findByText('That person does not exist.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All people' })).toHaveAttribute('href', '/people');
  });
});
