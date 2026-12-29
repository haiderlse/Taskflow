import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderRoute } from '../test/render';
import { stubFetch, json, failure } from '../test/fetch';
import { SETTINGS, makeMilestone, makeProject } from '../test/fixtures';
import type { Portfolio, PortfolioCard } from '../shared/exec/recordViews';

afterEach(() => vi.unstubAllGlobals());

const TODAY = '2026-12-13';

const card = (overrides: Partial<PortfolioCard> = {}): PortfolioCard => ({
  project: makeProject(),
  nextGate: null,
  milestones: { done: 0, total: 0 },
  gaps: [],
  currentMilestone: null,
  openTasks: 0,
  overdue: 0,
  owedToMe: 0,
  lastUpdateDate: null,
  daysSinceUpdate: null,
  stale: true,
  goals: [],
  ...overrides,
});

const eluvo = card({
  project: makeProject({ name: 'Eluvo', area: 'partner', rag: 'amber', goal: 'Open to the public', nextMove: 'Kiran signs off the wording' }),
  currentMilestone: { milestone: makeMilestone({ title: 'Coach sign-off', dueDate: '2026-12-18', status: 'active' }), done: 1, total: 3 },
  openTasks: 4,
  overdue: 2,
  owedToMe: 1,
  lastUpdateDate: '2026-12-10',
  daysSinceUpdate: 3,
  stale: false,
});
const taskflow = card({ project: makeProject({ name: 'Taskflow', area: 'build', rag: 'green' }), lastUpdateDate: '2026-11-23', daysSinceUpdate: 20, openTasks: 1 });
const scout = card({ project: makeProject({ name: 'Scout', area: 'build', status: 'done' }) });

const portfolio = (areas: Portfolio['areas']): Portfolio => ({ today: TODAY, areas });
const BOTH = portfolio([
  { area: 'partner', cards: [eluvo] },
  { area: 'build', cards: [taskflow, scout] },
]);

const serve = (data: Portfolio) =>
  stubFetch((url, init) => (url.endsWith('/settings') ? json(SETTINGS) : init?.method === 'POST' ? json(makeProject(), 201) : json(data)));

describe('/projects', () => {
  it('is one list, red first and then by how much is late, each row linking to its project', async () => {
    const red = card({ project: makeProject({ name: 'Shalimar', area: 'business', rag: 'red' }) });
    const amberLater = card({ project: makeProject({ name: 'Absolute', area: 'business', rag: 'amber' }), overdue: 1 });
    const calls = serve(portfolio([{ area: 'business', cards: [amberLater, red] }, { area: 'partner', cards: [eluvo] }, { area: 'build', cards: [scout, taskflow] }]));
    renderRoute('/projects');
    expect(await screen.findByRole('heading', { level: 1, name: 'Projects' })).toBeInTheDocument();
    const list = await screen.findByRole('list', { name: 'Projects' });
    expect(within(list).getAllByRole('article').map((article) => article.getAttribute('aria-label'))).toEqual(['Shalimar', 'Eluvo', 'Absolute', 'Taskflow', 'Scout']);
    expect(within(within(list).getByRole('article', { name: 'Eluvo' })).getByRole('link')).toHaveAttribute('href', `/projects/${eluvo.project.id}`);
    expect(calls.some((call) => call.url === '/api/exec/portfolio')).toBe(true);
  });

  it('says on a row where the project stands, what is next, how much is open and how far the milestone is', async () => {
    serve(BOTH);
    renderRoute('/projects');
    const article = await screen.findByRole('article', { name: 'Eluvo' });
    expect(within(article).getByText('Amber')).toHaveAttribute('data-rag', 'amber');
    expect(article).toHaveTextContent('Next: Kiran signs off the wording');
    expect(article).toHaveTextContent('4 open tasks, 2 late');
    for (const fact of ['Partner', 'Coach sign-off: 1 of 3 done', '1 owed to me', 'Updated 3 days ago']) expect(article).toHaveTextContent(fact);
  });

  it('leaves out what is not set, and says when nothing has been heard for a while', async () => {
    serve(BOTH);
    renderRoute('/projects');
    expect(await screen.findByRole('article', { name: 'Taskflow' })).toHaveTextContent('No update for 20 days');
    const row = screen.getByRole('article', { name: 'Scout' });
    expect(row).toHaveTextContent('Done');
    expect(row).toHaveTextContent('0 open tasks');
    for (const absent of ['Next:', 'Owner', 'Target', 'late', 'No goal', 'No milestone']) expect(row).not.toHaveTextContent(absent);
  });

  it('shows the goal when there is no next step, and the owner, target and next gate when they are set', async () => {
    const gate = makeMilestone({ title: 'Sign the lease?', kind: 'gate', dueDate: '2026-12-20' });
    serve(portfolio([{ area: 'business', cards: [card({ project: makeProject({ name: 'Shop', goal: 'Open the shop', ownerName: 'Sara', targetDate: '2027-01-31', successCriteria: [{ text: 'Licence held', met: true }, { text: 'Rent agreed', met: false }] }), nextGate: gate })] }]));
    renderRoute('/projects');
    const row = await screen.findByRole('article', { name: 'Shop' });
    for (const fact of ['Open the shop', 'Owner Sara', 'Target Sun 31 Jan', 'Next gate: Sign the lease?, Sun 20 Dec', '1 of 2 success criteria met']) expect(row).toHaveTextContent(fact);
  });

  it('filters by area and comes back to everything', async () => {
    serve(BOTH);
    renderRoute('/projects');
    const filter = await screen.findByRole('combobox', { name: 'Show' });
    expect(within(filter).getAllByRole('option').map((option) => option.textContent)).toEqual(['All areas (3)', 'Partner (1)', 'Build (2)']);
    await userEvent.selectOptions(filter, 'build');
    expect(screen.queryByRole('article', { name: 'Eluvo' })).toBeNull();
    expect(screen.getAllByRole('article')).toHaveLength(2);
    await userEvent.selectOptions(filter, '');
    expect(screen.getByRole('article', { name: 'Eluvo' })).toBeInTheDocument();
  });

  it('starts a project from a button; a build project gets the build context', async () => {
    const calls = serve(portfolio([]));
    renderRoute('/projects');
    expect(await screen.findByText('No projects yet.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Project name' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'New project' }));
    expect(screen.getByRole('textbox', { name: 'Project name' })).toHaveFocus();
    await userEvent.type(screen.getByRole('textbox', { name: 'Project name' }), 'Healify launch');
    await userEvent.click(screen.getByRole('button', { name: 'Create project' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')).toMatchObject({ url: '/api/exec/projects', body: { name: 'Healify launch', area: 'business', context: 'work' } }));
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Project name' })).toBeNull());

    await userEvent.click(screen.getByRole('button', { name: 'New project' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Project name' }), 'Scout');
    await userEvent.selectOptions(screen.getByLabelText('Area'), 'Build');
    await userEvent.click(screen.getByRole('button', { name: 'Create project' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST').at(-1)?.body).toEqual({ name: 'Scout', area: 'build', context: 'build' }));
  });

  it('does not create a project with a blank name, and Cancel puts the form away', async () => {
    const calls = serve(BOTH);
    renderRoute('/projects');
    await userEvent.click(await screen.findByRole('button', { name: 'New project' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Project name' }), '   ');
    expect(screen.getByRole('button', { name: 'Create project' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('textbox', { name: 'Project name' })).toBeNull();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('links to the timeline and the dashboard', async () => {
    serve(BOTH);
    renderRoute('/projects');
    expect(await screen.findByRole('link', { name: 'Timeline' })).toHaveAttribute('href', '/projects/timeline');
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/dashboard');
  });

  it('says so when the projects cannot be read, and tries again', async () => {
    let fail = true;
    stubFetch((url) => (url.endsWith('/settings') ? json(SETTINGS) : fail ? failure(500, 'INTERNAL', 'internal server error') : json(BOTH)));
    renderRoute('/projects');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the projects: internal server error');
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('article', { name: 'Eluvo' })).toBeInTheDocument();
  });
});
