import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderRoute } from '../test/render';
import { stubFetch, json, failure } from '../test/fetch';
import { SETTINGS, makePerson, makeTask } from '../test/fixtures';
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
    expect(await screen.findByText(/Nobody added yet/)).toBeInTheDocument();
  });

  it('adds a person from the form, clears it, and shows them in the list', async () => {
    const calls = api();
    renderRoute('/people');
    await userEvent.click(screen.getByRole('button', { name: 'New person' }));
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
    await userEvent.click(screen.getByRole('button', { name: 'New person' }));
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

  it('names whoever is in "asked by" without a page of their own, with what they asked for, and adds one in a press', async () => {
    const asks = [
      makeTask({ title: 'Raise the payment request', askedBy: 'Bilal Example' }),
      makeTask({ title: 'Send the forecast', askedBy: ' bilal  example ', status: 'later' }),
      makeTask({ title: 'Confirm the slab', askedBy: 'Sara Example' }),
      makeTask({ title: 'Review the order', askedBy: 'Nadia Example' }),
    ];
    const calls = stubFetch((url, init) => {
      if (url.endsWith('/settings')) return json(SETTINGS);
      if (init?.method === 'POST') return json({ ...sara, id: 'p-new', name: 'Bilal Example' }, 201);
      if (url.endsWith('/people')) return json([sara]);
      return json(url.includes('/tasks?') ? asks : []);
    });
    renderRoute('/people');
    const named = await screen.findByRole('region', { name: 'Named in Asked by' });
    expect(within(named).getAllByRole('button', { name: /^Add / }).map((button) => button.getAttribute('aria-label'))).toEqual(['Add Bilal Example', 'Add Nadia Example']);
    expect(within(named).getByText('2 open asks')).toBeInTheDocument();
    expect(within(named).getByText('Raise the payment request')).toBeInTheDocument();
    await userEvent.click(within(named).getByRole('button', { name: 'Add Bilal Example' }));
    await waitFor(() => expect(calls.find((call) => call.method === 'POST')).toMatchObject({ url: '/api/exec/people', body: { name: 'Bilal Example' } }));
  });
});
