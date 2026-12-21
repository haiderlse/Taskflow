import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderRoute } from '../test/render';
import { stubFetch, json, failure } from '../test/fetch';
import { SETTINGS, makePerson } from '../test/fixtures';
import type { PersonSummary } from '../shared/exec/peopleSchemas';

afterEach(() => vi.unstubAllGlobals());

const sara = makePerson({ name: 'Sara Example', aliases: ['Sara'], org: 'Example Foods', role: 'Buyer', openAsks: 2, openWaiting: 1 });
const kiran = makePerson({ name: 'Kiran Example', openAsks: 0, openWaiting: 0 });

/** The people API over a list that a POST adds to. */
function api(initial: PersonSummary[] = [kiran, sara], refuse?: Response) {
  let store = [...initial];
  return stubFetch((url, init) => {
    const path = new URL(url, 'http://local').pathname;
    if (path.endsWith('/settings')) return json(SETTINGS);
    if (path.endsWith('/people') && init?.method === 'POST') {
      if (refuse) return refuse;
      const added = makePerson(JSON.parse(String(init.body)) as Partial<PersonSummary>);
      store = [...store, added];
      return json(added, 201);
    }
    if (path.endsWith('/people')) return json(store);
    return json([]);
  });
}

describe('/people', () => {
  it('lists everyone with their organisation, role and the two counts, each linking to their page', async () => {
    const calls = api();
    renderRoute('/people');
    expect(await screen.findByRole('heading', { level: 1, name: 'People' })).toBeInTheDocument();
    const list = await screen.findByRole('list', { name: 'People' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((row) => within(row).getByRole('link').textContent)).toEqual(['Kiran Example', 'Sara Example']);
    expect(within(rows[1]).getByRole('link', { name: 'Sara Example' })).toHaveAttribute('href', `/people/${sara.id}`);
    expect(rows[1]).toHaveTextContent('Buyer · Example Foods');
    expect(rows[1]).toHaveTextContent('2 open asks');
    expect(rows[1]).toHaveTextContent('1 waiting on them');
    expect(rows[0]).toHaveTextContent('0 open asks');
    expect(calls.some((call) => call.url === '/api/exec/people' && call.method === 'GET')).toBe(true);
  });

  it('says so when nobody has been added', async () => {
    api([]);
    renderRoute('/people');
    expect(await screen.findByText(/No people yet/)).toBeInTheDocument();
  });

  it('adds a person from the form, clears it, and shows them in the list', async () => {
    const calls = api();
    renderRoute('/people');
    const form = await screen.findByRole('form', { name: 'New person' });
    const add = within(form).getByRole('button', { name: 'Add person' });
    expect(add).toBeDisabled();
    await userEvent.type(within(form).getByLabelText('Name'), '  Noor Example ');
    await userEvent.type(within(form).getByLabelText('Organisation'), 'Orchard Foods');
    await userEvent.type(within(form).getByLabelText('Role'), 'Planner');
    await userEvent.click(add);
    await waitFor(() => expect(calls.find((call) => call.method === 'POST')?.body).toEqual({ name: 'Noor Example', org: 'Orchard Foods', role: 'Planner' }));
    expect(await screen.findByRole('link', { name: 'Noor Example' })).toBeInTheDocument();
    expect(within(form).getByLabelText('Name')).toHaveValue('');
    expect(within(form).getByLabelText('Role')).toHaveValue('');
  });

  it('says why when the name is already someone’s, and keeps what was typed', async () => {
    api([sara], failure(409, 'CONFLICT', 'Sara Example already goes by that name or alias; change that person, or pick another name'));
    renderRoute('/people');
    const form = await screen.findByRole('form', { name: 'New person' });
    await userEvent.type(within(form).getByLabelText('Name'), 'Sara');
    await userEvent.click(within(form).getByRole('button', { name: 'Add person' }));
    expect(await screen.findByText(/Could not add the person: Sara Example already goes by that name or alias/)).toBeInTheDocument();
    expect(within(form).getByLabelText('Name')).toHaveValue('Sara');
  });

  it('offers to try again when the list cannot be read', async () => {
    stubFetch((url) => (url.endsWith('/settings') ? json(SETTINGS) : failure(500, 'INTERNAL', 'internal server error')));
    renderRoute('/people');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the people');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('is reached from the Portfolio', async () => {
    stubFetch((url) => (url.endsWith('/settings') ? json(SETTINGS) : json({ today: '2026-12-13', areas: [] })));
    renderRoute('/projects');
    expect(await screen.findByRole('link', { name: 'People' })).toHaveAttribute('href', '/people');
  });
});
