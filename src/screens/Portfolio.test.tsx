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

describe('/projects (Portfolio)', () => {
  it('groups cards by area, each linking to its project', async () => {
    const calls = serve(BOTH);
    renderRoute('/projects');
    expect(await screen.findByRole('heading', { level: 1, name: 'Portfolio' })).toBeInTheDocument();
    const partner = await screen.findByRole('region', { name: 'Partner' });
    expect(within(partner).getByRole('link', { name: 'Eluvo' })).toHaveAttribute('href', `/projects/${eluvo.project.id}`);
    const build = screen.getByRole('region', { name: 'Build' });
    expect(within(build).getAllByRole('article').map((article) => article.getAttribute('aria-label'))).toEqual(['Taskflow', 'Scout']);
    expect(calls.some((call) => call.url === '/api/exec/portfolio')).toBe(true);
  });

  it('shows the RAG as a word beside its colour, the goal, the next move and the counts', async () => {
    serve(BOTH);
    renderRoute('/projects');
    const article = await screen.findByRole('article', { name: 'Eluvo' });
    expect(within(article).getByText('Amber')).toHaveAttribute('data-rag', 'amber');
    expect(article).toHaveTextContent('Open to the public');
    expect(article).toHaveTextContent('Next: Kiran signs off the wording');
    expect(article).toHaveTextContent('4 open tasks · 2 overdue · 1 owed to me');
    expect(article).toHaveTextContent('Updated 3 days ago');
  });

  it('shows the current milestone with its due date and a progress bar that says its numbers', async () => {
    serve(BOTH);
    renderRoute('/projects');
    const article = await screen.findByRole('article', { name: 'Eluvo' });
    expect(article).toHaveTextContent('Coach sign-off · due Fri 18 Dec');
    const bar = within(article).getByRole('progressbar', { name: 'Coach sign-off progress' });
    expect(bar).toHaveAttribute('aria-valuenow', '1');
    expect(bar).toHaveAttribute('aria-valuemax', '3');
    expect(bar).toHaveAttribute('aria-valuetext', '1 of 3 done');
  });

  it('greys the days since the last update after 14 days, in words as well as colour', async () => {
    serve(BOTH);
    renderRoute('/projects');
    const stale = within(await screen.findByRole('article', { name: 'Taskflow' })).getByText('No update for 20 days');
    expect(stale).toHaveClass('text-ink-muted');
    expect(within(screen.getByRole('article', { name: 'Eluvo' })).getByText('Updated 3 days ago')).not.toHaveClass('text-ink-muted');
    const scoutCard = screen.getByRole('article', { name: 'Scout' });
    expect(within(scoutCard).getByText('No updates yet')).toHaveClass('text-ink-muted');
    expect(scoutCard).toHaveTextContent('No goal yet');
    expect(scoutCard).toHaveTextContent('No milestone');
    expect(scoutCard).toHaveTextContent('Done');
    expect(scoutCard).toHaveTextContent('0 open tasks');
    expect(scoutCard).not.toHaveTextContent('overdue');
  });

  it('filters by area and comes back to everything', async () => {
    serve(BOTH);
    renderRoute('/projects');
    const filter = await screen.findByRole('group', { name: 'Filter by area' });
    expect(within(filter).getAllByRole('button').map((button) => button.textContent)).toEqual(['All (3)', 'Partner (1)', 'Build (2)']);
    await userEvent.click(within(filter).getByRole('button', { name: 'Build (2)' }));
    expect(screen.queryByRole('region', { name: 'Partner' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Build' })).toBeInTheDocument();
    expect(within(filter).getByRole('button', { name: 'Build (2)' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(within(filter).getByRole('button', { name: 'All (3)' }));
    expect(screen.getByRole('region', { name: 'Partner' })).toBeInTheDocument();
  });

  it('creates a project in the chosen area; a build project gets the build context', async () => {
    const calls = serve(portfolio([]));
    renderRoute('/projects');
    expect(await screen.findByText('No projects yet. Name one above to start.')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: 'Project name' }), 'Healify launch');
    await userEvent.click(screen.getByRole('button', { name: 'Create project' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')).toMatchObject({ url: '/api/exec/projects', body: { name: 'Healify launch', area: 'business', context: 'work' } }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Project name' })).toHaveValue(''));

    await userEvent.type(screen.getByRole('textbox', { name: 'Project name' }), 'Scout');
    await userEvent.selectOptions(screen.getByLabelText('Area'), 'Build');
    await userEvent.click(screen.getByRole('button', { name: 'Create project' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST').at(-1)?.body).toEqual({ name: 'Scout', area: 'build', context: 'build' }));
  });

  it('does not create a project with a blank name', async () => {
    const calls = serve(BOTH);
    renderRoute('/projects');
    await userEvent.type(await screen.findByRole('textbox', { name: 'Project name' }), '   ');
    expect(screen.getByRole('button', { name: 'Create project' })).toBeDisabled();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('links to the timeline', async () => {
    serve(BOTH);
    renderRoute('/projects');
    expect(await screen.findByRole('link', { name: 'Timeline' })).toHaveAttribute('href', '/projects/timeline');
  });

  it('says so when the portfolio cannot be read, and tries again', async () => {
    let fail = true;
    stubFetch((url) => (url.endsWith('/settings') ? json(SETTINGS) : fail ? failure(500, 'INTERNAL', 'internal server error') : json(BOTH)));
    renderRoute('/projects');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the portfolio: internal server error');
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('article', { name: 'Eluvo' })).toBeInTheDocument();
  });
});
