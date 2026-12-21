import { describe, it, expect, vi, afterEach } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderRoute } from '../test/render';
import { stubFetch, json, failure } from '../test/fetch';
import { SETTINGS, makeGoal, makeGoalProject, makeProjectSummary } from '../test/fixtures';
import type { Goal } from '../shared/exec/goalSchemas';

afterEach(() => vi.unstubAllGlobals());

const eluvo = makeProjectSummary({ name: 'Eluvo' });
const taskflow = makeProjectSummary({ name: 'Taskflow' });
const old = makeProjectSummary({ name: 'Old idea', status: 'archived' });
const linkedEluvo = makeGoalProject({ id: eluvo.id, name: 'Eluvo', rag: 'amber', progress: { percent: 33, basis: 'milestones', done: 1, total: 3 } });
const linkedTaskflow = makeGoalProject({ id: taskflow.id, name: 'Taskflow', progress: { percent: 50, basis: 'tasks', done: 1, total: 2 } });

const ship = makeGoal({ title: 'Ship the app', why: 'Proof it works.', area: 'build', status: 'on_track', periodStart: '2027-01-01', periodEnd: '2027-03-31', percent: 33, projects: [linkedEluvo] });
const range = makeGoal({ title: 'Launch the Harbour range', area: 'business', status: 'at_risk', progressMode: 'manual', manualPercent: 35, percent: 35, periodEnd: '2027-06-30' });
const read = makeGoal({ title: 'Read more', area: 'personal', status: 'achieved', progressMode: 'manual', manualPercent: 100, percent: 100 });

/** The goals API over a list that writes change. */
function api(initial: Goal[] = [ship, range, read], refuse?: Response) {
  let store = [...initial];
  return stubFetch((url, init) => {
    const { pathname: path } = new URL(url, 'http://local');
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    if (path.endsWith('/settings')) return json(SETTINGS);
    if (path.endsWith('/projects') && !path.includes('/goals/')) return json([eluvo, taskflow, old]);
    if (path.endsWith('/goals') && method === 'POST') {
      if (refuse) return refuse;
      const { projectIds, ...fields } = body as Partial<Goal> & { projectIds?: string[] };
      const added = makeGoal({ ...fields, projects: (projectIds ?? []).map((id) => (id === taskflow.id ? linkedTaskflow : linkedEluvo)) });
      store = [...store, added];
      return json(added, 201);
    }
    if (path.endsWith('/goals')) return json(store);
    const [, id, rest] = path.split('/goals/')[1]?.match(/^([^/]+)(?:\/(.*))?$/) ?? [];
    const current = store.find((goal) => goal.id === id);
    if (!current) return failure(404, 'NOT_FOUND', 'no such goal');
    if (refuse) return refuse;
    let next = current;
    if (method === 'PATCH') {
      const merged = { ...current, ...(body as Partial<Goal>) };
      next = { ...merged, percent: merged.progressMode === 'manual' ? merged.manualPercent : 33 };
    }
    if (method === 'POST' && rest === 'projects') next = { ...current, projects: [...current.projects, linkedTaskflow] };
    if (method === 'DELETE') next = { ...current, projects: current.projects.filter((project) => `projects/${project.id}` !== rest) };
    store = store.map((goal) => (goal.id === id ? next : goal));
    return json(next);
  });
}

const card = (title: string) => screen.findByRole('article', { name: title });

describe('/goals', () => {
  it('lists the goals grouped by status, each with its area, period, progress and linked projects', async () => {
    const calls = api();
    renderRoute('/goals');
    expect(await screen.findByRole('heading', { level: 1, name: 'Goals' })).toBeInTheDocument();
    const onTrack = await screen.findByRole('region', { name: 'On track' });
    const shipCard = within(onTrack).getByRole('article', { name: 'Ship the app' });
    expect(shipCard).toHaveTextContent('Build');
    expect(shipCard).toHaveTextContent('Fri 1 Jan 2027 – Wed 31 Mar 2027');
    expect(shipCard).toHaveTextContent('Proof it works.');
    const bar = within(shipCard).getByRole('progressbar', { name: 'Ship the app progress' });
    expect(bar).toHaveAttribute('aria-valuenow', '33');
    expect(bar).toHaveAttribute('aria-valuetext', '33%');
    expect(shipCard).toHaveTextContent('33% · from 1 project');
    expect(within(shipCard).getByRole('link', { name: 'Eluvo' })).toHaveAttribute('href', `/projects/${eluvo.id}`);
    expect(shipCard).toHaveTextContent('33% · 1 of 3 milestones done');
    const atRisk = screen.getByRole('region', { name: 'At risk' });
    const rangeCard = within(atRisk).getByRole('article', { name: 'Launch the Harbour range' });
    expect(rangeCard).toHaveTextContent('until Wed 30 Jun 2027');
    expect(rangeCard).toHaveTextContent('35% · set by hand');
    expect(rangeCard).toHaveTextContent('No projects linked.');
    expect(within(screen.getByRole('region', { name: 'Achieved' })).getByRole('article', { name: 'Read more' })).toBeInTheDocument();
    // Open goals come before ended ones, and a status nobody has is not a heading.
    expect(screen.getAllByRole('region').map((region) => region.getAttribute('aria-label')).filter((name) => ['On track', 'At risk', 'Off track', 'No status', 'Achieved', 'Dropped'].includes(name ?? ''))).toEqual(['On track', 'At risk', 'Achieved']);
    expect(calls.some((call) => call.url === '/api/exec/goals')).toBe(true);
  });

  it('says so when there are no goals, and when they cannot be read', async () => {
    api([]);
    const first = renderRoute('/goals');
    expect(await screen.findByText('No goals yet.')).toBeInTheDocument();
    first.unmount();
    vi.unstubAllGlobals();
    stubFetch((url) => (url.endsWith('/settings') ? json(SETTINGS) : failure(500, 'INTERNAL', 'the disk is full')));
    renderRoute('/goals');
    expect(await screen.findByRole('alert')).toHaveTextContent(/the goals/);
  });

  it('shows a loading state before the goals arrive', async () => {
    stubFetch(() => new Promise<Response>(() => undefined));
    renderRoute('/goals');
    expect(await screen.findByText('Loading the goals…')).toBeInTheDocument();
  });

  it('adds a goal with a title, an area, a period and one project', async () => {
    const calls = api([]);
    renderRoute('/goals');
    const form = await screen.findByRole('form', { name: 'New goal' });
    const addButton = within(form).getByRole('button', { name: 'Add goal' });
    expect(addButton).toBeDisabled();
    await userEvent.type(within(form).getByLabelText('Title'), 'Ten paying customers');
    await userEvent.selectOptions(within(form).getByLabelText('Area'), 'business');
    fireEvent.change(within(form).getByLabelText('Period start'), { target: { value: '2027-01-01' } });
    fireEvent.change(within(form).getByLabelText('Period end'), { target: { value: '2027-03-31' } });
    // Archived projects are not offered.
    expect(within(within(form).getByLabelText('Link a project')).queryByRole('option', { name: 'Old idea' })).toBeNull();
    await userEvent.selectOptions(within(form).getByLabelText('Link a project'), taskflow.id);
    await userEvent.click(addButton);
    await waitFor(() =>
      expect(calls.find((call) => call.method === 'POST')?.body).toEqual({ title: 'Ten paying customers', why: '', area: 'business', periodStart: '2027-01-01', periodEnd: '2027-03-31', progressMode: 'projects', projectIds: [taskflow.id] })
    );
    expect(await card('Ten paying customers')).toBeInTheDocument();
    expect(within(form).getByLabelText('Title')).toHaveValue('');
  });

  it('does not send a period that ends before it starts, and says why', async () => {
    const calls = api([]);
    renderRoute('/goals');
    const form = await screen.findByRole('form', { name: 'New goal' });
    await userEvent.type(within(form).getByLabelText('Title'), 'Ten paying customers');
    fireEvent.change(within(form).getByLabelText('Period start'), { target: { value: '2027-04-01' } });
    fireEvent.change(within(form).getByLabelText('Period end'), { target: { value: '2027-03-31' } });
    expect(within(form).getByText('The period ends before it starts.')).toBeInTheDocument();
    expect(within(form).getByRole('button', { name: 'Add goal' })).toBeDisabled();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('keeps what was typed and says what went wrong when the goal is refused', async () => {
    api([], failure(400, 'VALIDATION', 'title is too long'));
    renderRoute('/goals');
    const form = await screen.findByRole('form', { name: 'New goal' });
    await userEvent.type(within(form).getByLabelText('Title'), 'Ten paying customers');
    await userEvent.click(within(form).getByRole('button', { name: 'Add goal' }));
    expect(await screen.findByText('Could not add the goal: title is too long')).toBeInTheDocument();
    expect(within(form).getByLabelText('Title')).toHaveValue('Ten paying customers');
  });

  it('changes the status in place, and the goal moves to its new group', async () => {
    const calls = api();
    renderRoute('/goals');
    const shipCard = await card('Ship the app');
    await userEvent.selectOptions(within(shipCard).getByLabelText('Status of Ship the app'), 'off_track');
    await waitFor(() => expect(calls.find((call) => call.method === 'PATCH')).toMatchObject({ url: `/api/exec/goals/${ship.id}`, body: { status: 'off_track' } }));
    expect(await within(await screen.findByRole('region', { name: 'Off track' })).findByRole('article', { name: 'Ship the app' })).toBeInTheDocument();
  });

  it('sets the percent by hand on a manual goal, saved on leaving the field, and offers none on a counted one', async () => {
    const calls = api();
    renderRoute('/goals');
    const rangeCard = await card('Launch the Harbour range');
    const percent = within(rangeCard).getByLabelText('Percent done of Launch the Harbour range');
    expect(percent).toHaveValue(35);
    await userEvent.clear(percent);
    await userEvent.type(percent, '60');
    await userEvent.tab();
    await waitFor(() => expect(calls.find((call) => call.method === 'PATCH')).toMatchObject({ url: `/api/exec/goals/${range.id}`, body: { manualPercent: 60 } }));
    await waitFor(() => expect(within(rangeCard).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '60'));
    expect(within(await card('Ship the app')).queryByLabelText('Percent done of Ship the app')).toBeNull();
  });

  it('does not send a percent that is not 0 to 100, or one that did not change', async () => {
    const calls = api();
    renderRoute('/goals');
    const rangeCard = await card('Launch the Harbour range');
    const percent = within(rangeCard).getByLabelText('Percent done of Launch the Harbour range');
    await userEvent.clear(percent);
    await userEvent.type(percent, '140');
    await userEvent.tab();
    expect(percent).toHaveValue(35);
    await userEvent.click(percent);
    await userEvent.tab();
    expect(calls.some((call) => call.method === 'PATCH')).toBe(false);
  });

  it('switches how progress is counted', async () => {
    const calls = api();
    renderRoute('/goals');
    const shipCard = await card('Ship the app');
    await userEvent.selectOptions(within(shipCard).getByLabelText('Progress of Ship the app'), 'manual');
    await waitFor(() => expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({ progressMode: 'manual' }));
    expect(await within(shipCard).findByLabelText('Percent done of Ship the app')).toBeInTheDocument();
  });

  it('links a project that is not yet linked and unlinks one', async () => {
    const calls = api();
    renderRoute('/goals');
    const shipCard = await card('Ship the app');
    const picker = within(shipCard).getByLabelText('Link a project to Ship the app');
    // Eluvo is linked already and Old idea is archived: neither is offered.
    expect(within(picker).getAllByRole('option').map((option) => option.textContent)).toEqual(['Link a project…', 'Taskflow']);
    await userEvent.selectOptions(picker, taskflow.id);
    await waitFor(() => expect(calls.find((call) => call.method === 'POST')).toMatchObject({ url: `/api/exec/goals/${ship.id}/projects`, body: { projectId: taskflow.id } }));
    expect(await within(shipCard).findByRole('link', { name: 'Taskflow' })).toBeInTheDocument();
    await userEvent.click(within(shipCard).getByRole('button', { name: 'Unlink Eluvo' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'DELETE' && call.url === `/api/exec/goals/${ship.id}/projects/${eluvo.id}`)).toBe(true));
    await waitFor(() => expect(within(shipCard).queryByRole('link', { name: 'Eluvo' })).toBeNull());
  });

  it('edits the title, why and period in place, sending only what changed', async () => {
    const calls = api();
    renderRoute('/goals');
    const shipCard = await card('Ship the app');
    await userEvent.click(within(shipCard).getByRole('button', { name: 'Edit Ship the app' }));
    const form = within(shipCard).getByRole('form', { name: 'Edit goal' });
    const title = within(form).getByLabelText('Title');
    await userEvent.clear(title);
    await userEvent.type(title, 'Ship the app to ten users');
    fireEvent.change(within(form).getByLabelText('Period start'), { target: { value: '' } });
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({ title: 'Ship the app to ten users', periodStart: null }));
    expect(await card('Ship the app to ten users')).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Edit goal' })).toBeNull();
  });

  it('puts the saved percent back when the new one is refused', async () => {
    api(undefined, failure(409, 'CONFLICT', 'that conflicts'));
    renderRoute('/goals');
    const percent = within(await card('Launch the Harbour range')).getByLabelText('Percent done of Launch the Harbour range');
    await userEvent.clear(percent);
    await userEvent.type(percent, '60');
    await userEvent.tab();
    expect(await screen.findByText('Could not update the goal: that conflicts')).toBeInTheDocument();
    await waitFor(() => expect(percent).toHaveValue(35));
  });

  it('says what went wrong when a change is refused, and leaves the goal as it was', async () => {
    api(undefined, failure(409, 'CONFLICT', 'that conflicts'));
    renderRoute('/goals');
    const shipCard = await card('Ship the app');
    await userEvent.selectOptions(within(shipCard).getByLabelText('Status of Ship the app'), 'dropped');
    expect(await screen.findByText('Could not update the goal: that conflicts')).toBeInTheDocument();
    expect(within(shipCard).getByLabelText('Status of Ship the app')).toHaveValue('on_track');
  });
});

describe('where Goals is linked from', () => {
  it('is on the Portfolio beside People and Notes, and not in the main menu', async () => {
    stubFetch((url) => (url.endsWith('/settings') ? json(SETTINGS) : json({ today: '2026-12-21', areas: [] })));
    renderRoute('/projects');
    expect(await screen.findByRole('heading', { level: 1, name: 'Portfolio' })).toBeInTheDocument();
    const goals = screen.getByRole('link', { name: 'Goals' });
    expect(goals).toHaveAttribute('href', '/goals');
    expect(goals.parentElement).toContainElement(screen.getByRole('link', { name: 'People' }));
    expect(goals.parentElement).toContainElement(screen.getByRole('link', { name: 'Notes' }));
    // The one link on the page: the main menu has no Goals entry.
    expect(screen.getAllByRole('link', { name: 'Goals' })).toHaveLength(1);
  });
});
