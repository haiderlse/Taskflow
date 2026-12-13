import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { renderWithProviders } from '../test/render';
import Projects from './Projects';
import { stubFetch, json, failure } from '../test/fetch';
import { SETTINGS, makeProjectSummary } from '../test/fixtures';

afterEach(() => vi.unstubAllGlobals());

// Portfolio took this screen's place at /projects; it is no longer routed and is rendered here on its own.
const renderOldList = () => renderWithProviders(<MemoryRouter><Projects /></MemoryRouter>);

describe('the old Projects list (replaced by Portfolio, kept until it is deleted)', () => {
  it('lists work and build projects apart, with counts and links', async () => {
    const supply = makeProjectSummary({ name: 'Supply plan', activeOutcomes: 1, openTasks: 3 });
    const pinkbox = makeProjectSummary({ name: 'Pinkbox', context: 'build', status: 'done' });
    stubFetch((url) => (url.endsWith('/settings') ? json(SETTINGS) : json([supply, pinkbox])));
    renderOldList();
    const work = await screen.findByRole('region', { name: 'Work' });
    expect(within(work).getByRole('link', { name: 'Supply plan' })).toHaveAttribute('href', `/projects/${supply.id}`);
    expect(work).toHaveTextContent('1 outcome · 3 open tasks');
    const build = screen.getByRole('region', { name: 'Build' });
    expect(within(build).getByRole('link', { name: 'Pinkbox' })).toBeInTheDocument();
    expect(build).toHaveTextContent('Done');
  });

  it('creates a project in the chosen context', async () => {
    const calls = stubFetch((url, init) => (url.endsWith('/settings') ? json(SETTINGS) : init?.method === 'POST' ? json(makeProjectSummary(), 201) : json([])));
    renderOldList();
    expect(await screen.findByText('No work projects yet.')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: 'Project name' }), 'Healify launch');
    await userEvent.click(screen.getByRole('button', { name: 'Build' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create project' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')).toMatchObject({ url: '/api/exec/projects', body: { name: 'Healify launch', context: 'build' } }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Project name' })).toHaveValue(''));
  });

  it('counts Must Ship candidates beside a project', async () => {
    stubFetch((url) => (url.endsWith('/settings') ? json(SETTINGS) : json([makeProjectSummary({ name: 'Supply plan', mustShipCandidates: 2 })])));
    renderOldList();
    expect(await screen.findByRole('region', { name: 'Work' })).toHaveTextContent('0 outcomes · 0 open tasks · 2 candidates');
  });

  it('says so when the projects cannot be read', async () => {
    stubFetch((url) => (url.endsWith('/settings') ? json(SETTINGS) : failure(500, 'INTERNAL', 'internal server error')));
    renderOldList();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load projects: internal server error');
  });
});
