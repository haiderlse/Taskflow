import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderRoute } from '../test/render';
import { stubFetch, json, failure } from '../test/fetch';
import { SETTINGS, makeNote, makePerson, makeProjectSummary } from '../test/fixtures';
import type { Note, NoteLink } from '../shared/exec/noteSchemas';

afterEach(() => vi.unstubAllGlobals());

const sara = makePerson({ name: 'Sara Example' });
const kiran = makePerson({ name: 'Kiran Example' });
const eluvo = makeProjectSummary({ name: 'Eluvo' });
const TASK_ID = '00000000-0000-4000-8000-00000000aaaa';
const TITLES: Record<string, string> = { [sara.id]: 'Sara Example', [kiran.id]: 'Kiran Example', [eluvo.id]: 'Eluvo', [TASK_ID]: 'Confirm the slab' };

const terms = makeNote({
  kind: 'meeting',
  title: 'Terms call with Sara',
  body: '# Agreed\n\nNet 45 from January.',
  date: '2026-12-10',
  links: [
    { entityType: 'task', entityId: TASK_ID, title: 'Confirm the slab' },
    { entityType: 'person', entityId: sara.id, title: 'Sara Example' },
    { entityType: 'project', entityId: eluvo.id, title: 'Eluvo' },
  ],
});
const orchard = makeNote({ kind: 'decision', title: 'Go with Orchard' });

/** The notes API over a list that writes change. */
function api(initial: Note[] = [terms, orchard], refuse?: Response) {
  let store = [...initial];
  const named = (link: NoteLink) => ({ ...link, title: TITLES[link.entityId] ?? '' });
  return stubFetch((url, init) => {
    const { pathname: path, searchParams } = new URL(url, 'http://local');
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    if (path.endsWith('/settings')) return json(SETTINGS);
    if (path.endsWith('/people')) return json([kiran, sara]);
    if (path.endsWith('/projects')) return json([eluvo]);
    if (path.endsWith('/notes') && method === 'POST') {
      if (refuse) return refuse;
      const added = makeNote({ ...(body as Partial<Note>), links: ((body.links as NoteLink[] | undefined) ?? []).map(named) });
      store = [added, ...store];
      return json(added, 201);
    }
    if (path.endsWith('/notes')) return json(store.filter((note) => !searchParams.get('kind') || note.kind === searchParams.get('kind')));
    const [, id, ...rest] = path.split('/notes/')[1]?.match(/^([^/]+)(?:\/(.*))?$/) ?? [];
    const current = store.find((note) => note.id === id);
    if (!current) return failure(404, 'NOT_FOUND', 'no such note');
    let next = current;
    if (method === 'PATCH') next = { ...current, ...(body as Partial<Note>) };
    if (method === 'POST' && rest[0] === 'links') next = { ...current, links: [...current.links, named(body as NoteLink)] };
    if (method === 'DELETE') next = { ...current, links: current.links.filter((link) => `links/${link.entityType}/${link.entityId}` !== rest[0]) };
    store = store.map((note) => (note.id === id ? next : note));
    return json(next);
  });
}

const row = (title: string) => screen.findByRole('button', { name: new RegExp(title) });
const open = async (title: string) => {
  await userEvent.click(await row(title));
  return screen.findByRole('region', { name: title });
};

describe('/notes', () => {
  it('lists the notes with their kind and day, closed', async () => {
    const calls = api();
    renderRoute('/notes');
    expect(await screen.findByRole('heading', { level: 1, name: 'Notes' })).toBeInTheDocument();
    const list = await screen.findByRole('list', { name: 'Notes' });
    const rows = within(list).getAllByRole('button', { expanded: false });
    expect(rows.map((button) => within(button).getByTestId('note-title').textContent)).toEqual(['Terms call with Sara', 'Go with Orchard']);
    expect(rows[0]).toHaveTextContent('Meeting');
    expect(rows[0]).toHaveTextContent('10 Dec');
    expect(rows[1]).toHaveTextContent('Decision');
    expect(calls.some((call) => call.url === '/api/exec/notes')).toBe(true);
  });

  it('filters by kind, asking the server, and keeps the choice in the address', async () => {
    const calls = api();
    renderRoute('/notes');
    await row('Go with Orchard');
    await userEvent.selectOptions(screen.getByLabelText('Show'), 'meeting');
    await waitFor(() => expect(calls.some((call) => call.url === '/api/exec/notes?kind=meeting')).toBe(true));
    await waitFor(() => expect(screen.queryByRole('button', { name: /Go with Orchard/ })).toBeNull());
    expect(await row('Terms call with Sara')).toBeInTheDocument();
  });

  it('opens straight on the kind the address names', async () => {
    const calls = api();
    renderRoute('/notes?kind=decision');
    expect(await row('Go with Orchard')).toBeInTheDocument();
    expect(screen.getByLabelText('Show')).toHaveValue('decision');
    expect(calls.some((call) => call.url === '/api/exec/notes')).toBe(false);
  });

  it('opens a note in place: its text, and what it is tied to as links to those pages', async () => {
    api();
    renderRoute('/notes');
    const note = await open('Terms call with Sara');
    expect(within(note).getByText(/Net 45 from January\./)).toBeInTheDocument();
    expect(within(note).getByRole('link', { name: 'Sara Example' })).toHaveAttribute('href', `/people/${sara.id}`);
    expect(within(note).getByRole('link', { name: 'Eluvo' })).toHaveAttribute('href', `/projects/${eluvo.id}`);
    expect(note).toHaveTextContent('Task: Confirm the slab');
    await userEvent.click(await row('Terms call with Sara'));
    expect(screen.queryByRole('region', { name: 'Terms call with Sara' })).toBeNull();
  });

  it('opens the note the address names', async () => {
    api();
    renderRoute(`/notes?note=${orchard.id}`);
    expect(await screen.findByRole('region', { name: 'Go with Orchard' })).toHaveTextContent('Nothing written yet.');
    expect(screen.queryByRole('region', { name: 'Terms call with Sara' })).toBeNull();
  });

  it('says so when there are no notes, and when none is of the chosen kind', async () => {
    api([]);
    renderRoute('/notes');
    expect(await screen.findByText(/No notes yet/)).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Show'), 'reference');
    expect(await screen.findByText('No reference notes.')).toBeInTheDocument();
  });

  it('adds a note with its kind, text, day and links, then clears the form', async () => {
    const calls = api();
    renderRoute('/notes');
    const form = await screen.findByRole('form', { name: 'New note' });
    const add = within(form).getByRole('button', { name: 'Add note' });
    expect(add).toBeDisabled();
    await userEvent.selectOptions(within(form).getByLabelText('Kind'), 'person');
    await userEvent.type(within(form).getByLabelText('Title'), ' About Kiran ');
    await userEvent.type(within(form).getByLabelText('Note'), 'Prefers mornings.');
    await userEvent.type(within(form).getByLabelText('Date'), '2026-12-12');
    await userEvent.selectOptions(await within(form).findByLabelText('Link a person'), kiran.id);
    await userEvent.selectOptions(within(form).getByLabelText('Link a project'), eluvo.id);
    await userEvent.click(add);
    await waitFor(() =>
      expect(calls.find((call) => call.method === 'POST')?.body).toEqual({
        kind: 'person',
        title: 'About Kiran',
        body: 'Prefers mornings.',
        date: '2026-12-12',
        links: [{ entityType: 'person', entityId: kiran.id }, { entityType: 'project', entityId: eluvo.id }],
      })
    );
    expect(await row('About Kiran')).toBeInTheDocument();
    expect(within(form).getByLabelText('Title')).toHaveValue('');
    expect(within(form).getByLabelText('Link a person')).toHaveValue('');
  });

  it('adds a note with only a title, as a decision tied to nothing', async () => {
    const calls = api();
    renderRoute('/notes');
    const form = await screen.findByRole('form', { name: 'New note' });
    await userEvent.type(within(form).getByLabelText('Title'), 'Skip the fair');
    await userEvent.click(within(form).getByRole('button', { name: 'Add note' }));
    await waitFor(() => expect(calls.find((call) => call.method === 'POST')?.body).toEqual({ kind: 'decision', title: 'Skip the fair', body: '', date: null, links: [] }));
  });

  it('says why when a note cannot be added, and keeps what was typed', async () => {
    api([], failure(400, 'VALIDATION', 'no such person to link the note to'));
    renderRoute('/notes');
    const form = await screen.findByRole('form', { name: 'New note' });
    await userEvent.type(within(form).getByLabelText('Title'), 'About Kiran');
    await userEvent.click(within(form).getByRole('button', { name: 'Add note' }));
    expect(await screen.findByText('Could not add the note: no such person to link the note to')).toBeInTheDocument();
    expect(within(form).getByLabelText('Title')).toHaveValue('About Kiran');
  });

  it('edits a note in place and sends only what changed', async () => {
    const calls = api();
    renderRoute('/notes');
    const note = await open('Terms call with Sara');
    await userEvent.click(within(note).getByRole('button', { name: 'Edit' }));
    const form = within(note).getByRole('form', { name: 'Edit note' });
    expect(within(form).getByLabelText('Title')).toHaveValue('Terms call with Sara');
    expect(within(form).getByLabelText('Date')).toHaveValue('2026-12-10');
    await userEvent.selectOptions(within(form).getByLabelText('Kind'), 'decision');
    await userEvent.clear(within(form).getByLabelText('Note'));
    await userEvent.type(within(form).getByLabelText('Note'), 'Net 60.');
    await userEvent.clear(within(form).getByLabelText('Date'));
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.find((call) => call.method === 'PATCH')).toMatchObject({ url: `/api/exec/notes/${terms.id}`, body: { kind: 'decision', body: 'Net 60.', date: null } }));
    expect(await within(await screen.findByRole('region', { name: 'Terms call with Sara' })).findByText('Net 60.')).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Edit note' })).toBeNull();
  });

  it('closes the edit form without a call when nothing changed, or on Cancel', async () => {
    const calls = api();
    renderRoute('/notes');
    const note = await open('Terms call with Sara');
    await userEvent.click(within(note).getByRole('button', { name: 'Edit' }));
    await userEvent.click(within(note).getByRole('button', { name: 'Save' }));
    expect(screen.queryByRole('form', { name: 'Edit note' })).toBeNull();
    await userEvent.click(within(note).getByRole('button', { name: 'Edit' }));
    await userEvent.click(within(note).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('form', { name: 'Edit note' })).toBeNull();
    expect(calls.some((call) => call.method === 'PATCH')).toBe(false);
  });

  it('unties a note from something, and ties it to a person or a project not already linked', async () => {
    const calls = api();
    renderRoute('/notes');
    const note = await open('Terms call with Sara');
    await userEvent.click(within(note).getByRole('button', { name: 'Unlink Eluvo' }));
    await waitFor(() => expect(calls.find((call) => call.method === 'DELETE')?.url).toBe(`/api/exec/notes/${terms.id}/links/project/${eluvo.id}`));
    await waitFor(() => expect(within(note).queryByRole('link', { name: 'Eluvo' })).toBeNull());

    const people = within(note).getByLabelText('Link a person');
    expect(within(people).getAllByRole('option').map((option) => option.textContent)).toEqual(['Link a person…', 'Kiran Example']);
    await userEvent.selectOptions(people, kiran.id);
    await waitFor(() => expect(calls.find((call) => call.method === 'POST')).toMatchObject({ url: `/api/exec/notes/${terms.id}/links`, body: { entityType: 'person', entityId: kiran.id } }));
    expect(await within(note).findByRole('link', { name: 'Kiran Example' })).toHaveAttribute('href', `/people/${kiran.id}`);
    await userEvent.selectOptions(within(note).getByLabelText('Link a project'), eluvo.id);
    expect(await within(note).findByRole('link', { name: 'Eluvo' })).toBeInTheDocument();
  });

  it('offers to try again when the notes cannot be read', async () => {
    stubFetch((url) => (url.endsWith('/settings') ? json(SETTINGS) : url.includes('/notes') ? failure(500, 'INTERNAL', 'internal server error') : json([])));
    renderRoute('/notes');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the notes');
  });

  it('is reached from the Portfolio', async () => {
    stubFetch((url) => (url.endsWith('/settings') ? json(SETTINGS) : json({ today: '2026-12-13', areas: [] })));
    renderRoute('/projects');
    expect(await screen.findByRole('link', { name: 'Notes' })).toHaveAttribute('href', '/notes');
  });
});
